// =============================================================================
// 资源站抓取（默认麻豆区 madouqu4.shop）：走它的 WordPress REST API（比爬 HTML 页面稳、快）
//   - 角色（标签）列表：/wp-json/wp/v2/tags?orderby=count&order=desc
//   - 某个角色的全部视频：/wp-json/wp/v2/posts?tags=<tagId>（一次 100 条，各页并行拉）
//     posts.content.rendered 里直接带 <a href="magnet:?xt=urn:btih:...">，封面/女优也都在内容里
// 源站地址可在运行时设置里改（站点换域名/镜像时不用改代码），角色/结果缓存都按源站分开存。
// 抓到的结果与封面都落盘缓存，命中缓存后“一键获取”是瞬时的。
//
// 网络层要点（源站经 Cloudflare，跨境链路经常丢包、TLS 握手动辄几秒甚至超时）：
//   - 必须用 Node 自带 fetch（undici）：curl / https.request 会被 Cloudflare 固定回 520
//   - API 走单条 HTTP/2 连接多路复用 + 长 keep-alive：一次握手后所有请求复用，
//     并配合前端定时“保温”请求，避免每次操作都重新握手（实测抓取从十几秒降到 2~4 秒）
//   - 封面走独立的 HTTP/1.1 连接池（多连接并发更稳），且分高/低优先级：页面可见的优先，
//     后台批量预缓存的让路
// =============================================================================

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import net from 'node:net'
import tls from 'node:tls'
import { execFileSync } from 'node:child_process'
import config from '../config.js'
import { getSettings } from './settings.js'

const DEFAULT_SITE = 'https://madouqu4.shop'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

// 站点直链封面图可能出现防盗链，统一走后端代理；这些是默认站点的已知图片域名（防 SSRF）。
// 换源站/图片 CDN 换域名时：抓取时会自动发现并登记新域名；兜底还可以在设置里手填「额外封面域名」
const BUILTIN_COVER_HOSTS = new Set(['img.madouqu4.shop', 'md.hm1225.cyou'])
// 老资源封面在 md.hm1225.cyou 上会返回 HTML（域名失效/防盗链），同一路径在 img.madouqu4.shop 通常还在
const COVER_HOST_MIRROR = { 'md.hm1225.cyou': 'img.madouqu4.shop' }

// 角色列表缓存有效期（过期后先返回旧数据、后台刷新）
const META_TTL = 12 * 60 * 60 * 1000
// 角色下拉只加载「热门角色」：站点有 2000+ 个标签，全量拉 24 页要一分多钟，
// 按内容数倒序取前 3 页（300 个，基本覆盖热门女优）；其余角色可在输入框直接输入名字抓取
const ROLE_PAGE_LIMIT = 3
const ROLE_PER_PAGE = 100

// 缓存放 data/<DB 同目录>/crawl-cache，与数据库同目录，便于测试时用临时 DB_PATH 隔离
const cacheDir = path.join(path.dirname(config.dbPath), 'crawl-cache')
if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true })

// =============================================================================
// 模块内专用：HTTP 层（连接池 + 重试）
// =============================================================================

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Node 的 fetch 基于 undici，但 undici 没有作为公开模块导出。
// 它的全局 dispatcher 挂在 Symbol.for('undici.globalDispatcher.1') 上（首次 fetch 时懒创建），
// 拿到它的构造器就能新建自定义 Agent；拿不到就退回默认 fetch（只是慢一点，功能不变）。
const DISPATCHER_SYMBOL = Symbol.for('undici.globalDispatcher.1')
// API 用两条互相独立的 HTTP/2 连接：跨境链路丢包时，一条连接上的重传不会拖住另一条
const API_CONNECTION_COUNT = 2
let apiAgents = []
let imgAgent
let agentsUnavailable = false
let dispatcherReady
let agentProxyKey = ''

// ---------------------------------------------------------------------------
// 代理：auto = 环境变量 HTTPS_PROXY → Windows 系统代理；direct = 直连；其他 = 指定 HTTP 代理
// （源站经境外线路丢包严重，走本机代理通常快得多；也能避免源站封家里的 IP）
// ---------------------------------------------------------------------------

let proxyCache = { at: 0, value: null }

function normalizeProxyUrl(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`
}

// 读 Windows 系统代理（Internet 设置里的「使用代理服务器」）
function readWindowsSystemProxy() {
  if (process.platform !== 'win32') return ''
  try {
    const output = execFileSync(
      'reg',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
      { encoding: 'utf8', timeout: 4000, windowsHide: true },
    )
    if (!/ProxyEnable\s+REG_DWORD\s+0x1/i.test(output)) return ''
    const matched = /ProxyServer\s+REG_SZ\s+([^\r\n]+)/i.exec(output)
    if (!matched) return ''
    const raw = matched[1].trim()
    if (!raw) return ''
    // 可能是 "127.0.0.1:7890" 或 "http=host:port;https=host:port"
    if (!raw.includes('=')) return normalizeProxyUrl(raw)
    const parts = {}
    for (const segment of raw.split(';')) {
      const [scheme, address] = segment.split('=')
      if (scheme && address) parts[scheme.trim().toLowerCase()] = address.trim()
    }
    const picked = parts.https || parts.http || Object.values(parts)[0]
    return picked ? normalizeProxyUrl(picked) : ''
  } catch {
    return ''
  }
}

/** 解析当前生效的代理（结果缓存 60 秒，改了设置/代理客户端后最多 1 分钟生效） */
export function resolveProxy() {
  if (proxyCache.value && Date.now() - proxyCache.at < 60_000) return proxyCache.value
  const setting = String(getSettings().crawlProxyUrl || 'auto').trim()
  let result
  if (setting === 'direct') {
    result = { mode: 'direct', url: '', source: 'direct' }
  } else if (setting && setting !== 'auto') {
    result = { mode: 'custom', url: normalizeProxyUrl(setting), source: 'setting' }
  } else {
    const envUrl =
      process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy || ''
    if (envUrl) {
      result = { mode: 'auto', url: normalizeProxyUrl(envUrl), source: 'env' }
    } else {
      const system = readWindowsSystemProxy()
      result = system
        ? { mode: 'auto', url: system, source: 'system' }
        : { mode: 'auto', url: '', source: 'direct' }
    }
  }
  proxyCache = { at: Date.now(), value: result }
  return result
}

/** 给前端/设置页展示的代理状态 */
export function getProxyStatus() {
  const resolved = resolveProxy()
  return {
    mode: resolved.mode,
    source: resolved.source,
    url: resolved.url,
    active: Boolean(resolved.url),
  }
}

// 通过 HTTP 代理的 CONNECT 隧道建立连接（undici 自定义 connector：先连代理，CONNECT 隧道，再做 TLS）
function createProxyConnector(proxyUrl, { allowH2 = false, connectTimeout = 10_000 } = {}) {
  const proxy = new URL(proxyUrl)
  const proxyPort = Number(proxy.port) || (proxy.protocol === 'https:' ? 443 : 80)
  const proxyAuth = proxy.username
    ? `Proxy-Authorization: Basic ${Buffer.from(
        `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`,
      ).toString('base64')}\r\n`
    : ''
  // 本机 / 内网地址不走代理（测试用的本地源站、局域网镜像等）
  const isLocalTarget = (hostname) =>
    /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|::1|\[::1\])$/i.test(
      hostname,
    )

  return function connect(params, callback) {
    const { hostname, port, protocol, servername } = params
    const targetPort = port || (protocol === 'https:' ? 443 : 80)

    if (isLocalTarget(hostname)) {
      // 直连（不经过代理）
      const socket =
        protocol === 'https:'
          ? tls.connect({
              host: hostname,
              port: targetPort,
              servername: servername || hostname,
              ALPNProtocols: allowH2 ? ['http/1.1', 'h2'] : ['http/1.1'],
            })
          : net.connect({ host: hostname, port: targetPort })
      socket.once(protocol === 'https:' ? 'secureConnect' : 'connect', () => callback(null, socket))
      socket.once('error', (error) => callback(error))
      return
    }

    let settled = false
    let timer = null

    const socket = net.connect({ host: proxy.hostname, port: proxyPort })
    const finish = (error, result) => {
      if (settled) {
        result?.destroy?.()
        return
      }
      settled = true
      if (timer) clearTimeout(timer)
      socket.removeListener('data', onData)
      socket.removeListener('error', onSocketError)
      callback(error, result)
    }
    const onSocketError = (error) => finish(error)
    socket.once('error', onSocketError)
    timer = setTimeout(() => finish(new Error(`代理连接超时（${proxy.host}）`)), connectTimeout)

    socket.once('connect', () => {
      socket.write(
        `CONNECT ${hostname}:${targetPort} HTTP/1.1\r\n` +
          `Host: ${hostname}:${targetPort}\r\n` +
          proxyAuth +
          'Proxy-Connection: Keep-Alive\r\n\r\n',
      )
    })

    let head = Buffer.alloc(0)
    const onData = (chunk) => {
      head = Buffer.concat([head, chunk])
      const end = head.indexOf('\r\n\r\n')
      if (end === -1) {
        if (head.length > 16 * 1024) finish(new Error('代理返回的响应头过大'))
        return
      }
      const statusLine = head.subarray(0, end).toString('latin1').split('\r\n')[0]
      const matched = /^HTTP\/1\.[01]\s+(\d{3})/i.exec(statusLine)
      if (!matched || matched[1] !== '200') {
        finish(new Error(`代理拒绝连接：${statusLine || '无响应'}`))
        return
      }
      socket.removeListener('data', onData)
      if (protocol !== 'https:') {
        finish(null, socket)
        return
      }
      const tlsSocket = tls.connect({
        socket,
        servername: servername || hostname,
        ALPNProtocols: allowH2 ? ['http/1.1', 'h2'] : ['http/1.1'],
      })
      tlsSocket.once('error', (error) => finish(error))
      tlsSocket.once('secureConnect', () => finish(null, tlsSocket))
    }
    socket.on('data', onData)
  }
}

function createAgent(options) {
  const Agent = globalThis[DISPATCHER_SYMBOL]?.constructor
  if (typeof Agent !== 'function') return undefined
  const agent = new Agent(options)
  return typeof agent?.dispatch === 'function' ? agent : undefined
}

function ensureDispatcherReady() {
  if (!dispatcherReady) {
    // 触发 undici 初始化全局 dispatcher（纯本地 data: 请求，不产生网络流量）
    dispatcherReady = fetch('data:text/plain,').catch(() => {})
  }
  return dispatcherReady
}

async function getAgents() {
  await ensureDispatcherReady()
  const proxy = resolveProxy()
  const proxyKey = `${proxy.mode}|${proxy.url}`
  // 代理设置变了：拆掉旧连接池（旧连接可能还在走直连/旧代理）
  if (proxyKey !== agentProxyKey) {
    for (const agent of apiAgents) agent.destroy?.()
    imgAgent?.destroy?.()
    apiAgents = []
    imgAgent = undefined
    agentProxyKey = proxyKey
    console.log(`[Crawl] 网络代理：${proxy.url ? `${proxy.url}（${proxy.source}）` : '直连'}`)
  }
  if (apiAgents.length || agentsUnavailable) return { api: apiAgents, img: imgAgent }
  try {
    const connectOptions = proxy.url
      ? { connect: createProxyConnector(proxy.url, { allowH2: true }) }
      : { connect: { timeout: 6_000 } }
    // API：每条连接 HTTP/2 多路复用，keep-alive 60s（前端每 30s 保温一次，连接一直热着）
    for (let i = 0; i < API_CONNECTION_COUNT; i++) {
      const agent = createAgent({
        allowH2: true,
        connections: 1,
        keepAliveTimeout: 60_000,
        keepAliveMaxTimeout: 300_000,
        ...connectOptions,
      })
      if (agent) apiAgents.push(agent)
    }
    // 图片：HTTP/1.1 多连接并发（实测比 h2 单连接稳）
    imgAgent = createAgent({
      connections: 4,
      keepAliveTimeout: 60_000,
      ...(proxy.url ? { connect: createProxyConnector(proxy.url, { allowH2: false }) } : { connect: { timeout: 6_000 } }),
    })
  } catch (error) {
    console.warn('[Crawl] 自定义连接池创建失败，使用默认连接：', error.message)
  }
  if (apiAgents.length === 0 || !imgAgent) {
    apiAgents = []
    imgAgent = undefined
    agentsUnavailable = true
    console.warn('[Crawl] 当前 Node 版本不支持自定义连接池，使用默认连接（抓取会慢一些）')
  }
  return { api: apiAgents, img: imgAgent }
}

// 单次请求：非 200 抛错（带 status，404/400 属于确定性失败）
async function fetchOnce(url, agent, timeout, signal) {
  const response = await fetch(url, {
    headers: { 'user-agent': UA, accept: 'application/json' },
    dispatcher: agent,
    signal: signal || AbortSignal.timeout(timeout),
  })
  const text = await response.text()
  if (response.status !== 200) {
    const error = new Error(`HTTP ${response.status} ${text.slice(0, 120)}`)
    error.status = response.status
    throw error
  }
  return { data: JSON.parse(text), headers: Object.fromEntries(response.headers) }
}

// 对冲请求：主请求超过 hedgeAfter 还没返回，就在另一条连接上再发一次，谁先回来用谁。
// 丢包严重的链路上单次请求可能卡 8~10 秒（TCP 重传），对冲能把这种长尾砍掉。
async function hedgedFetch(url, agents, start, timeout, hedgeAfter) {
  const controllers = [new AbortController(), new AbortController()]
  const run = (index) =>
    fetchOnce(url, agents[(start + index) % agents.length], timeout, controllers[index].signal)
  const primary = run(0)
  let backup = null
  const timer = setTimeout(() => {
    backup = run(1)
  }, hedgeAfter)
  try {
    // 主请求先回来就直接用；备份发出后改为等备份（主请求若随后失败也不会中断等待）
    return await Promise.race([
      primary,
      new Promise((resolve) => {
        const poll = setInterval(() => {
          if (backup) {
            clearInterval(poll)
            resolve(backup)
          }
        }, 50)
      }),
    ])
  } finally {
    clearTimeout(timer)
    for (const controller of controllers) controller.abort()
  }
}

let roundRobin = 0

// 站点偶发连接超时 / 520：统一重试 + 退避。404/400 属于确定性失败，不重试。
//   slot：指定用哪条连接（并行的请求传不同 slot，避免挤在同一条连接上）
//   hedgeAfter：超过这个毫秒数没返回就发对冲请求（0 = 不对冲）
async function fetchJson(url, { tries = 3, timeout = 15_000, hedgeAfter = 0, slot } = {}) {
  const { api } = await getAgents()
  const pool = api.length > 0 ? api : [undefined]
  let lastError
  for (let attempt = 1; attempt <= tries; attempt++) {
    const start = slot ?? roundRobin++
    try {
      if (hedgeAfter > 0 && pool.length > 1) {
        return await hedgedFetch(url, pool, start, timeout, hedgeAfter)
      }
      return await fetchOnce(url, pool[start % pool.length], timeout)
    } catch (error) {
      lastError = error
      if (error?.status === 404 || error?.status === 400) throw error
    }
    if (attempt < tries) {
      const wait = 600 * attempt + Math.floor(Math.random() * 400)
      console.warn(`[Crawl] 请求失败（${lastError?.cause?.code || lastError?.message || lastError}），${wait}ms 后重试`)
      await sleep(wait)
    }
  }
  throw lastError
}

// =============================================================================
// 模块内专用：通用工具
// =============================================================================

function unescapeHtml(input) {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&#0?38;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
}

function cleanText(html) {
  if (!html) return ''
  return unescapeHtml(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim()
}

// BTIH 统一成 40 位大写十六进制（站点少数磁力用 base32 写法）；JAV 资源库也用它归一化磁力哈希
export function infoHashOf(magnet) {
  const matched = /urn:btih:([A-Za-z0-9]+)/i.exec(magnet)
  if (!matched) return ''
  const raw = matched[1]
  if (/^[0-9a-f]{40}$/i.test(raw)) return raw.toUpperCase()
  if (raw.length !== 32) return raw.toUpperCase()
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const ch of raw.toUpperCase()) {
    const value = alphabet.indexOf(ch)
    if (value < 0) return raw.toUpperCase()
    bits += value.toString(2).padStart(5, '0')
  }
  let hex = ''
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    hex += parseInt(bits.slice(i, i + 8), 2).toString(16).padStart(2, '0')
  }
  return hex.toUpperCase()
}

function readJsonFile(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

// 把网络错误翻译成用户能看懂的原因（页面直接展示）
const NETWORK_ERROR_TEXT = {
  UND_ERR_CONNECT_TIMEOUT: '连接超时',
  UND_ERR_HEADERS_TIMEOUT: '响应头超时',
  UND_ERR_BODY_TIMEOUT: '响应体超时',
  ENOTFOUND: '域名无法解析',
  EAI_AGAIN: '域名解析暂时失败',
  ECONNRESET: '连接被重置',
  ECONNREFUSED: '连接被拒绝',
  ETIMEDOUT: '连接超时',
  UND_ERR_SOCKET: '连接中断',
}

export function describeNetworkError(error) {
  const code = error?.cause?.code || error?.code
  const reason = NETWORK_ERROR_TEXT[code] || (code ? String(code) : error?.message || '未知错误')
  const proxy = resolveProxy()
  const proxyHint = proxy.url ? `（当前走代理 ${proxy.url}，可在「源站」里改成直连）` : ''
  // 代理自身的错误（CONNECT 被拒 / 代理超时）：原样返回，避免出现「源站连接失败：代理…」的怪句式
  if (typeof reason === 'string' && reason.startsWith('代理')) {
    return `${reason}${proxy.url ? `（${proxy.url}）` : ''}`
  }
  return `源站连接失败：${reason}${proxyHint}`
}

function writeAtomic(file, data) {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
  fs.renameSync(tmp, file)
}

function formatTime(timestamp) {
  // 只用于错误文案，不需要严格格式化
  return new Date(timestamp || Date.now()).toLocaleString('zh-CN', { hour12: false })
}

// 源站地址规范化（去尾部斜杠）；非法地址抛 400
function normalizeSourceUrl(raw) {
  const text = String(raw || '').trim().replace(/\/+$/, '')
  let url
  try {
    url = new URL(text)
  } catch {
    throw Object.assign(new Error('源站地址必须是完整 URL（http:// 或 https:// 开头）'), { status: 400 })
  }
  if (!/^https?:$/.test(url.protocol) || !url.hostname) {
    throw Object.assign(new Error('源站地址只支持 http / https'), { status: 400 })
  }
  return text
}

// =============================================================================
// 源站地址 / 缓存命名
// =============================================================================

// 当前源站地址（设置里可随时改，改完立即生效）
export function getSourceUrl() {
  const raw = String(getSettings().crawlSourceUrl || '').trim().replace(/\/+$/, '')
  return raw || DEFAULT_SITE
}

function restUrl(resource, base = getSourceUrl()) {
  return `${base}/wp-json/wp/v2/${resource}`
}

// 不同源站的标签 id 互不兼容，缓存文件名带上源站 hash
function siteKey() {
  return crypto.createHash('sha1').update(getSourceUrl()).digest('hex').slice(0, 8)
}

function toRole(tag, base = getSourceUrl()) {
  return {
    id: tag.id,
    name: unescapeHtml(tag.name || ''),
    count: tag.count || 0,
    url: tag.link || `${base}/video/tag/${encodeURIComponent(tag.name || '')}/`,
  }
}

// =============================================================================
// 角色列表（含分类映射）：内存 + 磁盘缓存；缓存按源站区分
// =============================================================================

let meta = null // { site, roles, categories, fetchedAt, partial, siteTotal, truncated, complete }
let categoryMap = null
let backgroundRefresh = null

function metaCachePath() {
  return path.join(cacheDir, `meta-${siteKey()}.json`)
}

function loadMetaFromDisk() {
  const current = readJsonFile(metaCachePath())
  if (Array.isArray(current?.roles)) return current
  // 兼容旧版本（未按源站区分）的缓存文件：只在默认源站下沿用
  if (getSourceUrl() !== DEFAULT_SITE) return null
  const legacy = readJsonFile(path.join(cacheDir, 'meta.json'))
  if (!Array.isArray(legacy?.roles)) return null
  return { ...legacy, site: DEFAULT_SITE, complete: true }
}

function metaIsFresh(value) {
  return Boolean(value) && Date.now() - (value.fetchedAt || 0) < META_TTL
}

// 源站改过之后，内存里的角色/分类缓存立刻作废
function ensureMetaSite() {
  if (meta && meta.site !== getSourceUrl()) {
    meta = null
    categoryMap = null
    backgroundRefresh = null
  }
}

function saveMeta(value) {
  meta = value
  if (value.categories) categoryMap = value.categories
  writeAtomic(metaCachePath(), value)
}

// 拉取全部分类名（视频分类，如 糖心VLOG / JVID），用于把 post.categories 的 id 变成名字
async function fetchCategories(base = getSourceUrl()) {
  try {
    const { data } = await fetchJson(restUrl('categories?per_page=100&_fields=id,name', base))
    return Object.fromEntries(data.map((item) => [item.id, unescapeHtml(item.name || '')]))
  } catch (error) {
    console.warn('[Crawl] 分类列表拉取失败，分类名将留空：', error.message)
    return {}
  }
}

async function fetchRolePage(page, base = getSourceUrl()) {
  try {
    const { data, headers } = await fetchJson(
      restUrl(
        `tags?per_page=${ROLE_PER_PAGE}&page=${page}&orderby=count&order=desc&_fields=id,name,count,link`,
        base,
      ),
      { slot: page - 1 },
    )
    return {
      roles: data.map((tag) => toRole(tag, base)),
      siteTotal: Number(headers['x-wp-total']) || data.length,
      siteTotalPages: Math.max(1, Number(headers['x-wp-totalpages']) || 1),
    }
  } catch (error) {
    // 页码超出范围时 WP 返回 400：当作空页，不算失败
    if (error?.status === 400) return { roles: [], siteTotal: 0, siteTotalPages: 1, missing: true }
    throw error
  }
}

// 第 2 页起 + 分类：并行拉（h2 单连接多路复用）
async function fetchRoleRest(siteTotalPages, base = getSourceUrl()) {
  const lastPage = Math.min(siteTotalPages, ROLE_PAGE_LIMIT)
  const pages = []
  for (let page = 2; page <= lastPage; page++) pages.push(page)

  const settled = await Promise.allSettled([
    ...pages.map((page) => fetchRolePage(page, base)),
    fetchCategories(base),
  ])

  const roles = []
  let partial = false
  settled.slice(0, pages.length).forEach((result, index) => {
    if (result.status === 'fulfilled') {
      roles.push(...result.value.roles)
    } else {
      console.warn(`[Crawl] 角色列表第 ${pages[index]} 页失败：`, result.reason?.message || result.reason)
      partial = true
    }
  })
  const categories = settled[pages.length]?.status === 'fulfilled' ? settled[pages.length].value : null

  return { roles, categories, partial }
}

function mergeRoles(...lists) {
  const byId = new Map()
  for (const list of lists) {
    for (const role of list || []) byId.set(role.id, role)
  }
  return [...byId.values()].sort((a, b) => b.count - a.count)
}

// 完整刷新（所有页 + 分类）：后台 SWR 用
async function fetchFullMeta() {
  const first = await fetchRolePage(1)
  const rest = first.siteTotalPages > 1 ? await fetchRoleRest(first.siteTotalPages) : { roles: [], categories: null, partial: false }
  const categories = rest.categories || (await fetchCategories())
  return {
    site: getSourceUrl(),
    roles: mergeRoles(first.roles, rest.roles),
    categories,
    fetchedAt: Date.now(),
    partial: rest.partial,
    siteTotal: first.siteTotal,
    truncated: first.siteTotalPages > ROLE_PAGE_LIMIT,
    complete: true,
  }
}

function refreshMetaInBackground() {
  if (backgroundRefresh) return backgroundRefresh
  const site = getSourceUrl()
  backgroundRefresh = fetchFullMeta()
    .then((fresh) => {
      if (site === getSourceUrl()) saveMeta(fresh)
    })
    .catch((error) => console.warn('[Crawl] 角色列表后台刷新失败：', error.message))
    .finally(() => {
      backgroundRefresh = null
    })
  return backgroundRefresh
}

function publicMeta() {
  return {
    sourceUrl: getSourceUrl(),
    proxy: getProxyStatus(),
    roles: meta.roles,
    total: meta.roles.length,
    siteTotal: meta.siteTotal || meta.roles.length,
    truncated: Boolean(meta.truncated),
    // 只拉到了第 1 页（前端应继续调 more=1 补齐）
    hasMore: !meta.complete,
    stale: !metaIsFresh(meta),
    fetchedAt: meta.fetchedAt,
    partial: Boolean(meta.partial),
  }
}

/** 已加载的热门角色（同步，不访问源站；批量爬取用） */
export function getLoadedRoles() {
  ensureMetaSite()
  if (!meta) meta = loadMetaFromDisk()
  if (!meta || meta.site !== getSourceUrl()) return []
  return meta.roles.map((role) => ({ ...role }))
}

/**
 * 获取热门角色（第 1 页优先返回，前端再调 getMoreCrawlRoles 补齐）：
 *   - 有新鲜缓存：直接返回
 *   - 缓存过期：先返回旧数据，后台完整刷新（stale-while-revalidate）
 *   - 无缓存 / refresh=true：只等第 1 页（1~3 秒），其余页由 more 接口补
 */
export async function getCrawlRoles({ refresh = false } = {}) {
  ensureMetaSite()
  if (!meta) meta = loadMetaFromDisk()

  if (meta && !refresh) {
    if (metaIsFresh(meta)) return publicMeta()
    refreshMetaInBackground()
    return publicMeta()
  }

  try {
    const first = await fetchRolePage(1)
    if (first.missing || first.roles.length === 0) throw new Error('源站没有返回任何角色标签')
    saveMeta({
      site: getSourceUrl(),
      roles: first.roles,
      categories: meta?.categories || null,
      fetchedAt: Date.now(),
      partial: false,
      siteTotal: first.siteTotal,
      truncated: first.siteTotalPages > ROLE_PAGE_LIMIT,
      complete: first.siteTotalPages <= 1,
    })
    return publicMeta()
  } catch (error) {
    // 刷新失败但手里有旧数据：回退旧缓存并提示
    if (meta && meta.site === getSourceUrl() && meta.roles.length > 0) {
      console.warn('[Crawl] 角色列表刷新失败，使用旧缓存：', error.message)
      return {
        ...publicMeta(),
        partial: true,
        error: `源站连接失败（${error.cause?.code || error.message}），显示的是 ${formatTime(meta.fetchedAt)} 的缓存`,
      }
    }
    throw error
  }
}

/** 补齐第 2 页起的热门角色 + 分类映射（前端在 hasMore 时自动调用） */
export async function getMoreCrawlRoles() {
  ensureMetaSite()
  if (!meta) await getCrawlRoles()
  if (!meta || meta.complete) return publicMeta()

  const siteTotalPages = Math.max(1, Math.ceil((meta.siteTotal || meta.roles.length) / ROLE_PER_PAGE))
  try {
    const rest = siteTotalPages > 1 ? await fetchRoleRest(siteTotalPages) : { roles: [], categories: null, partial: false }
    saveMeta({
      ...meta,
      roles: mergeRoles(meta.roles, rest.roles),
      categories: rest.categories || meta.categories || null,
      partial: rest.partial,
      complete: true,
    })
  } catch (error) {
    console.warn('[Crawl] 角色列表补齐失败：', error.message)
    // 补齐失败不影响已拿到的第 1 页
    meta = { ...meta, complete: true, partial: true }
  }
  return publicMeta()
}

async function getCategoryMap() {
  ensureMetaSite()
  if (categoryMap) return categoryMap
  if (meta?.categories) {
    categoryMap = meta.categories
    return categoryMap
  }
  categoryMap = await fetchCategories()
  return categoryMap
}

// 从已加载的角色列表里查（不访问站点）
function findRoleById(tagId) {
  ensureMetaSite()
  if (!meta) meta = loadMetaFromDisk()
  if (!meta || meta.site !== getSourceUrl()) return null
  return meta.roles.find((role) => role.id === Number(tagId)) || null
}

function findRoleByName(name) {
  ensureMetaSite()
  if (!meta) meta = loadMetaFromDisk()
  if (!meta || meta.site !== getSourceUrl()) return null
  const text = String(name || '').trim()
  if (!text) return null
  return meta.roles.find((role) => role.name === text) || null
}

// =============================================================================
// 标签解析（角色下拉里选的是 tagId；也支持传名字或直接粘贴标签页 URL）
// =============================================================================

export async function resolveTag({ tagId, name } = {}) {
  const hasId = tagId !== undefined && tagId !== null && String(tagId).trim() !== ''
  if (hasId) {
    const id = Number(tagId)
    if (!Number.isInteger(id) || id <= 0) {
      throw Object.assign(new Error('tagId 不合法'), { status: 400 })
    }
    // 先查已加载的角色列表；没有也不回站点查（抓取只需要 tagId），保证点「开始爬取」立即返回
    const cached = findRoleById(id)
    if (cached) return cached
    const label = String(name || `标签 ${id}`).trim()
    return {
      id,
      name: label,
      count: 0,
      url: `${getSourceUrl()}/video/tag/${encodeURIComponent(label)}/`,
    }
  }

  const text = String(name || '').trim()
  if (!text) throw Object.assign(new Error('缺少 tagId 或 name'), { status: 400 })

  // 名字优先在已加载的热门角色里精确匹配（秒回）
  const cachedRole = findRoleByName(text)
  if (cachedRole) return cachedRole

  // 允许直接粘贴 https://<源站>/video/tag/xxx/ 这样的标签页地址
  const urlMatch = /\/video\/tag\/([^/?#]+)/i.exec(text)
  let keyword = text
  if (urlMatch) {
    try {
      keyword = decodeURIComponent(urlMatch[1])
    } catch {
      keyword = urlMatch[1]
    }
  }

  // WP 的标签 slug 就是「名字做百分号编码再转小写」，按 slug 精确查是走索引的，比搜索接口快得多
  try {
    const slug = encodeURIComponent(keyword).toLowerCase()
    const { data } = await fetchJson(
      restUrl(`tags?slug=${encodeURIComponent(slug)}&_fields=id,name,count,link`),
      { tries: 2 },
    )
    if (Array.isArray(data) && data.length > 0) return toRole(data[0])
  } catch (error) {
    console.warn('[Crawl] 按 slug 查标签失败，改用搜索接口：', error.message)
  }

  // 兜底：搜索接口（慢一些，但能处理 slug 规则不一致的情况）
  const { data } = await fetchJson(
    restUrl(`tags?search=${encodeURIComponent(keyword)}&per_page=20&orderby=count&order=desc&_fields=id,name,count,link`),
    { tries: 2 },
  )
  if (!Array.isArray(data) || data.length === 0) return null

  // 优先精确同名，其次内容数最多的那个
  const exact = data.find((item) => item.name === keyword || item.name === text)
  return toRole(exact || data[0])
}

// =============================================================================
// 源站探测 / 连接保温
// =============================================================================

/** 测试一个源站地址是否可用（不改配置）：返回角色数量、样例与耗时 */
export async function probeSource(rawUrl) {
  const base = normalizeSourceUrl(rawUrl)
  const started = Date.now()
  const first = await fetchRolePage(1, base)
  if (first.missing || first.roles.length === 0) {
    throw Object.assign(new Error('该地址能连上，但不是预期的资源站（没有返回角色标签）'), { status: 502 })
  }
  return {
    sourceUrl: base,
    siteTotal: first.siteTotal,
    sample: first.roles.slice(0, 5),
    latencyMs: Date.now() - started,
  }
}

let lastWarmAt = 0

/**
 * 保温：给每条连接各发一个极轻量的请求，让 TLS/HTTP2 连接保持存活，
 * 这样用户点「开始爬取」时不用再花几秒握手。15 秒内重复调用直接跳过。
 */
export async function warmSource() {
  const now = Date.now()
  if (now - lastWarmAt < 15_000) return { skipped: true }
  lastWarmAt = now
  try {
    const { api } = await getAgents()
    const pool = api.length > 0 ? api : [undefined]
    const results = await Promise.allSettled(
      pool.map((agent, index) =>
        fetchOnce(restUrl('tags?per_page=1&_fields=id'), agent, 10_000, undefined),
      ),
    )
    const failed = results.filter((result) => result.status === 'rejected')
    if (failed.length === results.length) {
      throw failed[0].reason || new Error('源站不可达')
    }
    return { ok: true, connections: results.length - failed.length }
  } catch (error) {
    lastWarmAt = 0
    return { ok: false, error: error.cause?.code || error.message }
  }
}

// =============================================================================
// 封面域名：内置 + 抓取时自动发现 + 设置里手填
// =============================================================================

const discoveredCoverHosts = new Set()
// JAV 资源库里作品封面用的图片域名（书签脚本 / 粘贴导入带进来的），本机与内网地址一律不放行（防 SSRF）
const javCoverHosts = new Set()

function registerCoverHosts(hosts) {
  for (const host of hosts || []) {
    if (host) discoveredCoverHosts.add(String(host).toLowerCase())
  }
}

function extraCoverHosts() {
  return String(getSettings().crawlCoverHosts || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
}

// 本机 / 内网地址：不能因为「页面上带的封面地址」就允许代理去请求它们
function isLocalOrPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true
  if (host === '::1' || host === '::' || /^f[cd][0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) return true
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!ipv4) return false
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

/** 放行一批 JAV 作品封面地址所在的域名（读取 JAV 资源库时调用）；本机 / 内网地址会被忽略 */
export function allowJavCoverUrls(urls) {
  for (const raw of urls || []) {
    try {
      const url = new URL(String(raw))
      if (!/^https?:$/.test(url.protocol) || isLocalOrPrivateHost(url.hostname)) continue
      javCoverHosts.add(url.hostname.toLowerCase())
    } catch {
      /* 非法地址忽略 */
    }
  }
}

function isAllowedCoverHost(host) {
  const normalized = String(host || '').toLowerCase()
  if (!normalized) return false
  return (
    BUILTIN_COVER_HOSTS.has(normalized) ||
    discoveredCoverHosts.has(normalized) ||
    javCoverHosts.has(normalized) ||
    extraCoverHosts().includes(normalized)
  )
}

// 从一批视频里收集封面域名（抓取/读缓存时调用），换源站或图片 CDN 换域名也能自动放行
function collectCoverHostsFromVideos(videos) {
  const hosts = new Set()
  for (const video of videos || []) {
    if (!video?.cover) continue
    try {
      hosts.add(new URL(video.cover).hostname.toLowerCase())
    } catch {
      /* 非法封面地址忽略 */
    }
  }
  registerCoverHosts(hosts)
  return [...hosts]
}

// =============================================================================
// 某个标签下的视频（含磁力链接）
// =============================================================================

function parsePost(post, categories) {
  const html = post.content?.rendered || ''
  const rawMagnets = [
    ...html.matchAll(/magnet:\?xt=urn:btih:[A-Za-z0-9]+[^"'\s<>]*/g),
  ].map((matched) => unescapeHtml(matched[0]))

  const seen = new Set()
  const magnets = []
  for (const url of rawMagnets) {
    const infoHash = infoHashOf(url)
    if (!/^[0-9A-F]{40}$/.test(infoHash) || seen.has(infoHash)) continue
    seen.add(infoHash)
    let label = ''
    try {
      label = new URL(url).searchParams.get('dn') || ''
    } catch {
      /* 个别 magnet 不是标准 URL，label 留空 */
    }
    magnets.push({ url, infoHash, label })
  }

  const text = cleanText(html)

  // 模型名：「麻豆女郎：辛尤里、苏樱花」，到「下載地址」为止
  let models = []
  const modelIndex = text.indexOf('麻豆女郎')
  if (modelIndex >= 0) {
    const segment = text
      .slice(modelIndex)
      .replace(/^麻豆女郎\s*[:：]\s*/, '')
      .split(/下載地址|下载地址/)[0]
    models = segment
      .split(/[、,，/]/)
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 8)
  }

  const cover = (html.match(/<img[^>]+src="([^"]+)"/) || [])[1] || ''
  const category = (post.categories || [])
    .map((id) => categories[id])
    .filter(Boolean)
    .join(' / ')

  return {
    id: post.id,
    title: cleanText(post.title?.rendered || ''),
    date: String(post.date || '').slice(0, 10),
    link: post.link || '',
    cover,
    category,
    models,
    magnets,
  }
}

function fetchPostsPage(tagId, page) {
  return fetchJson(
    restUrl(`posts?tags=${tagId}&per_page=100&page=${page}&_fields=id,date,link,title,content,categories`),
    // 各页走不同连接；单页超过 5 秒没回来就在另一条连接上对冲一次
    { tries: 2, timeout: 30_000, hedgeAfter: 5_000, slot: page - 1 },
  )
}

/**
 * 抓取一个标签下的全部视频。
 * 第 1 页拿总数，同时并行预取第 2 页（热门标签最多 2 页），省掉一次往返；
 * 分类名映射与第 1 页并行拉，不额外占时间。
 * onProgress({ done, total, videos })：done/total 给进度条，videos 是当前已解析结果（前端按 offset 增量取）。
 */
export async function crawlTag(tag, { onProgress } = {}) {
  const categoriesPromise = getCategoryMap()
  const secondPagePromise = fetchPostsPage(tag.id, 2).catch((error) => {
    if (error?.status === 400) return { data: [] } // 只有 1 页
    console.warn('[Crawl] 第 2 页预取失败：', error.message)
    return { data: [] }
  })
  const firstPage = await fetchPostsPage(tag.id, 1)
  const categories = await categoriesPromise

  const total = Number(firstPage.headers['x-wp-total']) || firstPage.data.length
  const totalPages = Math.max(1, Math.ceil(total / 100))

  const parsed = firstPage.data.map((post) => parsePost(post, categories))
  onProgress?.({ done: parsed.length, total, videos: parsed })

  if (totalPages >= 2) {
    const secondPage = await secondPagePromise
    const restPages = []
    for (let page = 3; page <= totalPages; page++) restPages.push(page)
    const rest = await Promise.all(restPages.map((page) => fetchPostsPage(tag.id, page)))
    for (const pageData of [secondPage, ...rest]) {
      for (const post of pageData.data) parsed.push(parsePost(post, categories))
      onProgress?.({ done: parsed.length, total, videos: parsed })
    }
  }

  // 新发布的在前（同一天按 id 倒序）
  const videos = [...parsed].sort((a, b) =>
    a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1,
  )

  return { videos, fetchedAt: Date.now(), coverHosts: collectCoverHostsFromVideos(videos) }
}

// =============================================================================
// 结果缓存（按 源站 + tagId 存 data/crawl-cache/tag-<siteKey>-<id>.json）
// =============================================================================

function tagCachePath(tagId) {
  return path.join(cacheDir, `tag-${siteKey()}-${Number(tagId)}.json`)
}

export function readTagCache(tagId) {
  const id = Number(tagId)
  const current = readJsonFile(tagCachePath(id))
  const legacy = getSourceUrl() === DEFAULT_SITE ? readJsonFile(path.join(cacheDir, `tag-${id}.json`)) : null
  const parsed = Array.isArray(current?.videos) ? current : legacy
  if (!parsed || (parsed.site && parsed.site !== getSourceUrl())) return null
  registerCoverHosts(parsed.coverHosts)
  collectCoverHostsFromVideos(parsed.videos)
  return parsed
}

export function saveTagCache(tag, result) {
  writeAtomic(tagCachePath(tag.id), {
    site: getSourceUrl(),
    tagId: tag.id,
    name: tag.name,
    fetchedAt: result.fetchedAt,
    total: result.videos.length,
    coverHosts: result.coverHosts || collectCoverHostsFromVideos(result.videos),
    videos: result.videos,
  })
  // 结果变了：片名搜索的内存索引需要重建（下次搜索时懒加载）
  searchIndexVersion += 1
}

/**
 * 读取当前源站下的全部角色结果缓存（导出仓库数据用）：
 * 新命名 tag-<siteKey>-<id>.json + 默认源站下兼容旧的 tag-<id>.json
 */
export function listTagCaches() {
  // 按 tagId 去重：新命名 tag-<siteKey>-<id>.json 优先，默认源站下兼容旧的 tag-<id>.json
  const byId = new Map()
  let names = []
  try {
    names = fs.readdirSync(cacheDir)
  } catch {
    return []
  }
  const currentSite = getSourceUrl()
  const currentKey = siteKey()
  for (const name of names) {
    const matched = /^tag-(?:([0-9a-f]{8})-)?(\d+)\.json$/.exec(name)
    if (!matched) continue
    const [, fileKey, rawId] = matched
    if (fileKey && fileKey !== currentKey) continue
    if (!fileKey && currentSite !== DEFAULT_SITE) continue
    const parsed = readJsonFile(path.join(cacheDir, name))
    if (!Array.isArray(parsed?.videos)) continue
    if (parsed.site && parsed.site !== currentSite) continue
    const tagId = Number(rawId)
    // 新命名文件（带 8 位源站 hash）总是覆盖旧文件；旧文件只在没有新文件时才用
    if (byId.has(tagId) && !fileKey) continue
    byId.set(tagId, {
      tagId,
      name: parsed.name || `标签 ${rawId}`,
      fetchedAt: parsed.fetchedAt || 0,
      videos: parsed.videos,
    })
  }
  const result = [...byId.values()]
  result.sort((a, b) => b.videos.length - a.videos.length)
  return result
}

// =============================================================================
// 片名搜索：在本地已抓取的全部作品里搜（内存索引，懒构建；saveTagCache 时失效）
// =============================================================================

let searchIndex = null // { site, version, items }
let searchIndexVersion = 0

function normalizeSearchText(value) {
  return String(value || '')
    .replace(/\u3000/g, ' ')
    .replace(/[“”"'‘’]/g, '')
    .toLowerCase()
    .trim()
}

function buildSearchIndex() {
  const knownRoles = new Map(getLoadedRoles().map((role) => [role.id, role]))
  const items = []
  for (const cache of listTagCaches()) {
    const metaRole = knownRoles.get(cache.tagId)
    const roleName = metaRole?.name || cache.name
    for (const video of cache.videos) {
      items.push({
        id: video.id,
        title: video.title,
        date: video.date,
        link: video.link,
        cover: video.cover,
        category: video.category,
        models: video.models || [],
        magnets: video.magnets || [],
        role: {
          id: cache.tagId,
          name: roleName,
          url: metaRole?.url || `${getSourceUrl()}/video/tag/${encodeURIComponent(roleName)}/`,
        },
        // 预计算小写文本，搜索时不再反复转换
        text: {
          title: normalizeSearchText(video.title),
          models: normalizeSearchText((video.models || []).join(' ')),
          category: normalizeSearchText(video.category || ''),
          role: normalizeSearchText(roleName),
        },
      })
    }
  }
  // 全部作品按发布日期倒序（落地页「全部作品」默认顺序）
  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  searchIndex = { site: getSourceUrl(), version: searchIndexVersion, items }
  console.log(`[Crawl] 片名搜索索引已就绪：${items.length} 个作品`)
  return items
}

// 索引条目 -> 接口返回的字段（去掉搜索用的 text）
function stripIndexItem(item) {
  return {
    id: item.id,
    title: item.title,
    date: item.date,
    link: item.link,
    cover: item.cover,
    category: item.category,
    models: item.models,
    magnets: item.magnets,
    role: item.role,
  }
}

function ensureSearchIndex() {
  if (!searchIndex || searchIndex.site !== getSourceUrl() || searchIndex.version !== searchIndexVersion) {
    buildSearchIndex()
  }
  return searchIndex.items
}

/**
 * 全部已抓取的作品（按发布日期倒序），资源页落地页的「全部作品」网格用。
 * 一次返回全部（1.1 万条约 6~8MB），前端拿去做本地筛选/搜索，交互不再走网络。
 */
export function listLibraryVideos() {
  const items = ensureSearchIndex()
  return { total: items.length, items: items.map(stripIndexItem) }
}

/**
 * 按片名搜索已抓取的作品（同时匹配女优 / 分类 / 角色名，标题命中优先）。
 * 多个关键词用空格分隔，全部命中才算匹配。
 */
export function searchCrawlVideos(query, { limit = 200 } = {}) {
  const text = normalizeSearchText(query)
  if (!text) return { query: '', total: 0, roleCount: 0, results: [] }

  const items = ensureSearchIndex()

  const tokens = text.split(/\s+/).filter(Boolean)
  const matches = []
  for (const item of items) {
    const titleHit = tokens.every((token) => item.text.title.includes(token))
    if (titleHit) {
      matches.push({ item, rank: 0 })
      continue
    }
    const otherHit = tokens.every(
      (token) =>
        item.text.models.includes(token) ||
        item.text.category.includes(token) ||
        item.text.role.includes(token),
    )
    if (otherHit) matches.push({ item, rank: 1 })
  }

  // 标题命中优先，其次按发布日期倒序
  matches.sort(
    (a, b) =>
      a.rank - b.rank ||
      (a.item.date < b.item.date ? 1 : a.item.date > b.item.date ? -1 : 0),
  )

  return {
    query: text,
    total: matches.length,
    roleCount: new Set(matches.map((match) => match.item.role.id)).size,
    results: matches.slice(0, Math.max(1, Math.min(limit, 500))).map(({ item }) => stripIndexItem(item)),
  }
}

// =============================================================================
// 封面图代理（站点图片有防盗链，前端直接 <img src> 可能拿不到）
// 落盘缓存 + 上游并发限制 + 优先级队列：同一张封面只回源一次；
// 页面可见的封面（高优先级）优先于后台批量预缓存（低优先级）
// =============================================================================

const coverDir = path.join(cacheDir, 'covers')
if (!fs.existsSync(coverDir)) fs.mkdirSync(coverDir, { recursive: true })
// 封面缓存上限（按数量）：超过后按修改时间删掉最旧的一批，避免爬很多角色后无限增长
const COVER_CACHE_LIMIT = 3000
const COVER_FETCH_CONCURRENCY = 4

let coverActive = 0
const highQueue = []
const lowQueue = []

function acquireCoverSlot(priority) {
  if (coverActive < COVER_FETCH_CONCURRENCY) {
    coverActive += 1
    return Promise.resolve()
  }
  return new Promise((resolve) => (priority === 'low' ? lowQueue : highQueue).push(resolve))
}

function releaseCoverSlot() {
  const next = highQueue.shift() || lowQueue.shift()
  if (next) next()
  else coverActive -= 1
}

const MIME_EXT = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/avif': 'avif' }
const EXT_MIME = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', avif: 'image/avif' }

function coverCacheLookup(url) {
  const key = crypto.createHash('sha1').update(url).digest('hex')
  for (const [ext, mime] of Object.entries(EXT_MIME)) {
    const file = path.join(coverDir, `${key}.${ext}`)
    // 可能正被另一个请求写入/替换：读失败就当没缓存，重新回源
    try {
      if (!fs.existsSync(file)) continue
      return { contentType: mime, buffer: fs.readFileSync(file) }
    } catch {
      continue
    }
  }
  return null
}

let coverWriteCount = 0

function coverCacheStore(url, contentType, buffer) {
  const ext = MIME_EXT[contentType.split(';')[0].trim()]
  if (!ext) return
  const key = crypto.createHash('sha1').update(url).digest('hex')
  const file = path.join(coverDir, `${key}.${ext}`)
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, buffer)
  fs.renameSync(tmp, file)

  // 每写 200 张检查一次缓存数量，超限删最旧的 20%
  coverWriteCount += 1
  if (coverWriteCount % 200 !== 0) return
  try {
    const files = fs
      .readdirSync(coverDir)
      .filter((name) => !name.endsWith('.tmp'))
      .map((name) => ({ name, mtime: fs.statSync(path.join(coverDir, name)).mtimeMs }))
    if (files.length <= COVER_CACHE_LIMIT) return
    files.sort((a, b) => a.mtime - b.mtime)
    const removeCount = Math.ceil(files.length * 0.2)
    for (const item of files.slice(0, removeCount)) fs.unlinkSync(path.join(coverDir, item.name))
    console.log(`[Crawl] 封面缓存超过 ${COVER_CACHE_LIMIT} 张，已清理最旧的 ${removeCount} 张`)
  } catch (error) {
    console.warn('[Crawl] 清理封面缓存失败：', error.message)
  }
}

/**
 * 取一张封面（先查本地缓存，未命中再回源并落盘）。
 * priority：'high'（页面正在显示的）/ 'low'（后台预缓存，排队时给高优先级让路）
 */
export async function fetchCover(rawUrl, { priority = 'high' } = {}) {
  let url
  try {
    url = new URL(String(rawUrl || ''))
  } catch {
    throw Object.assign(new Error('封面地址不合法'), { status: 400 })
  }
  if (!/^https?:$/.test(url.protocol) || !isAllowedCoverHost(url.hostname)) {
    throw Object.assign(new Error('不允许代理该图片地址（可在「源站设置」里添加封面域名）'), { status: 403 })
  }

  const cacheKey = url.toString()
  const cached = coverCacheLookup(cacheKey)
  if (cached) return cached

  const { img } = await getAgents()
  await acquireCoverSlot(priority)
  try {
    // 排队期间可能已被别的请求写入缓存
    const again = coverCacheLookup(cacheKey)
    if (again) return again

    // 候选地址：老域名的封面先试镜像域名，再回退原地址
    const candidates = []
    const mirrorHost = COVER_HOST_MIRROR[url.hostname]
    if (mirrorHost && isAllowedCoverHost(mirrorHost)) {
      const mirrored = new URL(cacheKey)
      mirrored.hostname = mirrorHost
      candidates.push(mirrored)
    }
    candidates.push(url)

    let lastError = null
    // 国产源站的图片有防盗链，要带源站 referer；JAV 库里的封面来自别的图床，不带 referer 更稳
    const headers = { 'user-agent': UA }
    if (!javCoverHosts.has(url.hostname.toLowerCase())) headers.referer = `${getSourceUrl()}/`
    for (const candidate of candidates) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const response = await fetch(candidate.toString(), {
            headers,
            dispatcher: img,
            signal: AbortSignal.timeout(18_000),
          })
          const contentType = (response.headers.get('content-type') || '').toLowerCase()
          if (response.ok && contentType.startsWith('image/')) {
            const buffer = Buffer.from(await response.arrayBuffer())
            coverCacheStore(cacheKey, contentType, buffer)
            return { contentType, buffer }
          }
          // 返回 HTML / 404 说明这个地址没图，重试没意义，直接换下一个候选
          lastError = new Error(`封面获取失败：HTTP ${response.status}（${contentType || '未知类型'}）`)
          break
        } catch (error) {
          lastError = error
        }
        if (attempt < 2) await sleep(400)
      }
    }
    throw lastError || new Error('封面获取失败')
  } finally {
    releaseCoverSlot()
  }
}

/**
 * 批量把封面缓存到本地（抓取完成后后台执行）：以后源站图片临时挂掉也能显示，
 * 用户滚动列表时不用再等回源。已缓存的封面直接跳过（只是一次文件存在性检查）。
 * onProgress({ done, total }) 供前端显示进度。
 */export async function prefetchCovers(videos, { concurrency = 3, onProgress } = {}) {
  const urls = [...new Set((videos || []).map((video) => video?.cover).filter(Boolean))]
  if (urls.length === 0) return { done: 0, total: 0 }

  let index = 0
  let done = 0
  const worker = async () => {
    while (index < urls.length) {
      const url = urls[index]
      index += 1
      try {
        await fetchCover(url, { priority: 'low' })
      } catch {
        /* 单张封面失败不影响整体（页面里会显示占位图） */
      }
      done += 1
      onProgress?.({ done, total: urls.length })
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, () => worker()))
  return { done, total: urls.length }
}

/** 关闭到源站的所有连接（进程退出 / 测试收尾用，避免 keep-alive 连接吊住事件循环） */
export function closeCrawlConnections() {
  for (const agent of apiAgents) agent.destroy?.()
  imgAgent?.destroy?.()
  apiAgents = []
  imgAgent = undefined
}
