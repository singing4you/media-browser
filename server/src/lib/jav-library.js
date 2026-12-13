// =============================================================================
// JAV 资源库：本地保存「番号 → 标题 / 女优 / 封面 / 磁力或 ed2k 链接」。
// 数据来自用户在浏览器里主动保存的链接（书签脚本把页面上已经显示出来的链接发过来）
// 或在界面里粘贴的文本；本模块只做解析、按番号归类、去重合并与落盘，不主动访问任何站点。
// 存储：data/<DB 同目录>/jav-library.json（原子写），与媒体库数据库同目录，便于隔离测试。
// =============================================================================

import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { infoHashOf } from './madouqu.js'

const libraryPath = path.join(path.dirname(config.dbPath), 'jav-library.json')

// 单次导入的上限（防止异常请求把库写爆）
export const MAX_LINKS_PER_REQUEST = 5000
const MAX_TEXT_LENGTH = 400
const MAX_ACTORS = 20

// 番号：2~6 个字母 + 连字符 + 2~5 位数字（MIAB-473、SSNI-959、3rd-123 之类的不匹配）
const CODE_RE = /\b([A-Za-z]{2,6}-\d{2,5})\b/
// 页面地址里带出来的番号（书签脚本从 /movie/<番号> 取的）：比上面宽松一点，容忍数字前缀（如 S2MBD-001）
const PAGE_CODE_RE = /^[A-Za-z0-9]{2,12}-\d{2,6}$/
const LINK_RE = /magnet:\?[^\s"'<>]+|ed2k:\/\/[^\s"'<>]+/gi

// =============================================================================
// 模块内专用：解析与清洗
// =============================================================================

function cleanText(value, max = MAX_TEXT_LENGTH) {
  return String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function cleanUrl(value) {
  const text = String(value ?? '').trim()
  return /^https?:\/\//i.test(text) ? text.slice(0, 2000) : ''
}

function decodeSafe(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function detectCode(text) {
  const matched = CODE_RE.exec(String(text || ''))
  return matched ? matched[1].toUpperCase() : ''
}

// 解析一条链接：磁力（dn / xl / btih）或 ed2k（|file|名称|大小|哈希|）。非法链接返回 null。
function parseLink(raw) {
  const url = String(raw ?? '').trim()
  if (/^magnet:\?/i.test(url)) {
    let label = ''
    let size = 0
    try {
      const params = new URL(url).searchParams
      label = params.get('dn') || ''
      size = Number(params.get('xl')) || 0
    } catch {
      /* 非标准 magnet：只保留链接本身 */
    }
    return { type: 'magnet', url, infoHash: infoHashOf(url), label: cleanText(label), size }
  }
  if (/^ed2k:\/\//i.test(url)) {
    // ed2k://|file|名称|大小|哈希|/
    const parts = url.split('|')
    return {
      type: 'ed2k',
      url,
      infoHash: /^[0-9a-f]{32}$/i.test(parts[4] || '') ? parts[4].toLowerCase() : '',
      label: cleanText(decodeSafe(parts[2] || '')),
      size: Number(parts[3]) || 0,
    }
  }
  return null
}

function normalizeActors(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[、,，/]/)
  const out = []
  for (const item of list) {
    const name = cleanText(item, 60)
    if (name && !out.includes(name)) out.push(name)
    if (out.length >= MAX_ACTORS) break
  }
  return out
}

// 把一条导入记录整理成库里的一条或多条作品；没有任何有效链接时返回空数组。
// 一条记录里的链接可能属于不同作品（列表页「批量复制链接」）：按番号拆成多条。
// 每条链接的番号依次取自：① 链接名里的番号；② 页面自身的番号（作品页）；
// ③ 复制内容里这条链接之前最近出现的番号（批量复制时每部作品的标题行）；④ 都没有则归到来源页面这一条。
function normalizeItems(raw, fallbackSource) {
  if (!raw || typeof raw !== 'object') return []
  const links = []
  for (const entry of Array.isArray(raw.links) ? raw.links : []) {
    const parsed = parseLink(typeof entry === 'string' ? entry : entry?.url)
    if (parsed && !links.some((link) => link.url === parsed.url)) links.push(parsed)
    if (links.length >= MAX_LINKS_PER_REQUEST) break
  }
  if (links.length === 0) return []

  const source = cleanUrl(raw.source) || fallbackSource
  const title = cleanText(raw.title)
  const rawCode = cleanText(raw.code, 40).toUpperCase()
  const pageCode = (PAGE_CODE_RE.test(rawCode) ? rawCode : '') || detectCode(title)
  const cover = cleanUrl(raw.cover)
  const actors = normalizeActors(raw.actors)
  const date = cleanText(raw.date, 10).slice(0, 10)

  // 复制内容里、链接之外的番号（标题行之类）：链接自己没写番号时，用它前面最近的那个
  const text = typeof raw.text === 'string' ? raw.text.slice(0, 200_000) : ''
  const mentions = []
  if (text && !pageCode) {
    const spans = links.map((link) => [text.indexOf(link.url), text.indexOf(link.url) + link.url.length]).filter(([start]) => start >= 0)
    for (const match of text.matchAll(/\b([A-Za-z]{2,6}-\d{2,5})\b/g)) {
      const at = match.index
      if (!spans.some(([start, end]) => at >= start && at < end)) mentions.push({ at, code: match[1].toUpperCase() })
    }
  }
  const codeBefore = (url) => {
    const at = text.indexOf(url)
    let code = ''
    for (const mention of mentions) {
      if (mention.at < at) code = mention.code
      else break
    }
    return code
  }

  const groups = new Map()
  for (const link of links) {
    const code = detectCode(link.label) || pageCode || codeBefore(link.url)
    if (!groups.has(code)) groups.set(code, [])
    groups.get(code).push(link)
  }
  // 页面上的标题 / 封面 / 女优只属于页面自身那一部作品（作品页）；列表页拆出来的多条只有番号，
  // 标题等由随记录附带的页面目录（catalog）补全
  return [...groups.entries()].map(([code, groupLinks]) => {
    const own = Boolean(code) && code === pageCode
    return {
      key: code || source || '未分类',
      code,
      title: (own && title) || code || source || '未命名',
      cover: own ? cover : '',
      actors: own ? actors : [],
      date: own ? date : '',
      source,
      links: groupLinks,
    }
  })
}

// 页面自带的作品目录（列表页 SSR 给出的那几部）：只用来给已有链接的作品补标题 / 封面 / 女优 / 日期
function applyCatalog(catalog) {
  let enriched = 0
  for (const entry of Array.isArray(catalog) ? catalog.slice(0, MAX_LINKS_PER_REQUEST) : []) {
    const code = cleanText(entry?.code, 40).toUpperCase()
    if (!code) continue
    const target = items.find((item) => item.key.toLowerCase() === code.toLowerCase())
    if (!target) continue
    let touched = false
    const title = cleanText(entry.title)
    if (title && (target.title === target.key || !target.title)) {
      target.title = title
      touched = true
    }
    const cover = cleanUrl(entry.cover)
    if (cover && !target.cover) {
      target.cover = cover
      touched = true
    }
    const date = cleanText(entry.date, 10).slice(0, 10)
    if (date && !target.date) {
      target.date = date
      touched = true
    }
    for (const actor of normalizeActors(entry.actors)) {
      if (!target.actors.includes(actor) && target.actors.length < MAX_ACTORS) {
        target.actors.push(actor)
        touched = true
      }
    }
    if (touched) enriched += 1
  }
  return enriched
}

// 纯文本（粘贴 / 页面复制的内容）：抽出所有链接，按链接名里的番号分组
function itemsFromText(text, source) {
  const groups = new Map()
  const matched = String(text ?? '').match(LINK_RE) || []
  for (const url of matched.slice(0, MAX_LINKS_PER_REQUEST)) {
    const parsed = parseLink(url)
    if (!parsed) continue
    const code = detectCode(parsed.label)
    const key = code || source || '未分类'
    if (!groups.has(key)) groups.set(key, { code, title: code, source, links: [] })
    const group = groups.get(key)
    if (!group.links.some((link) => link.url === parsed.url)) group.links.push(parsed)
  }
  return [...groups.values()]
}

// =============================================================================
// 模块内专用：读写
// =============================================================================

function loadFromDisk() {
  try {
    const parsed = JSON.parse(fs.readFileSync(libraryPath, 'utf8'))
    if (Array.isArray(parsed?.items)) return parsed.items
  } catch {
    /* 文件不存在 / 损坏：当作空库 */
  }
  return []
}

let items = loadFromDisk()

function persist() {
  const tmp = `${libraryPath}.tmp`
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, items }, null, 2))
  fs.renameSync(tmp, libraryPath)
}

// 合并一条记录到库里；返回 { created, addedLinks }
function mergeItem(incoming) {
  const now = Date.now()
  const keyLower = incoming.key.toLowerCase()
  let target = items.find((item) => item.key.toLowerCase() === keyLower)
  if (!target) {
    // 新作品：链接全部算新增（links 要复制一份，避免与 incoming 共用数组）
    items.push({ ...incoming, links: [...incoming.links], addedAt: now, updatedAt: now })
    return { created: true, addedLinks: incoming.links.length }
  }

  let addedLinks = 0
  for (const link of incoming.links) {
    const existing = target.links.find((old) => old.url === link.url)
    if (!existing) {
      target.links.push(link)
      addedLinks += 1
    } else if (!existing.label && link.label) {
      existing.label = link.label
    }
  }

  // 新信息补全旧字段；标题以最新一次为准（同一番号可能有多个页面标题）
  if (incoming.title && incoming.title !== target.key) target.title = incoming.title
  if (incoming.cover) target.cover = incoming.cover
  if (incoming.date) target.date = incoming.date
  if (incoming.source) target.source = incoming.source
  for (const actor of incoming.actors) {
    if (!target.actors.includes(actor) && target.actors.length < MAX_ACTORS) target.actors.push(actor)
  }
  target.updatedAt = now
  return { created: false, addedLinks }
}

// =============================================================================
// 对外 API
// =============================================================================

function stats() {
  return { total: items.length, links: items.reduce((sum, item) => sum + item.links.length, 0) }
}

/**
 * 导入结构化记录（书签脚本 / 前端粘贴）。
 * rawItems: [{ code?, title?, cover?, actors?, date?, source?, links: [url | { url }] }]
 *   一条记录里的链接若属于多个番号（列表页「批量复制链接」），会按番号拆成多条作品。
 * catalog: [{ code, title?, cover?, actors?, date? }] 页面自带的作品目录，只用来给已有链接的作品补全信息。
 * 返回 { imported, updated, addedLinks, skipped, total, links }：
 *   imported / updated = 新增 / 合并到的作品数，addedLinks = 本次新增的链接数，total / links = 库里的作品数 / 链接数
 */
export function importItems(rawItems, { source = '', catalog } = {}) {
  const list = Array.isArray(rawItems) ? rawItems.slice(0, MAX_LINKS_PER_REQUEST) : []
  let imported = 0
  let updated = 0
  let addedLinks = 0
  let skipped = 0
  for (const raw of list) {
    const normalizedList = normalizeItems(raw, source)
    if (normalizedList.length === 0) {
      skipped += 1
      continue
    }
    for (const normalized of normalizedList) {
      const result = mergeItem(normalized)
      if (result.created) imported += 1
      else updated += 1
      addedLinks += result.addedLinks
    }
  }
  const enriched = applyCatalog(catalog)
  if (imported || updated || enriched) persist()
  return { imported, updated, addedLinks, skipped, enriched, ...stats() }
}

/** 导入纯文本：抽出其中的磁力 / ed2k 链接并按番号归类 */
export function importText(text, { source = '' } = {}) {
  return importItems(itemsFromText(text, source), { source })
}

/** 列出全部作品（可按关键词过滤：番号 / 标题 / 女优 / 链接名），最近更新的在前 */
export function listItems(query = '') {
  const keyword = String(query || '').trim().toLowerCase()
  const list = keyword
    ? items.filter(
        (item) =>
          item.key.toLowerCase().includes(keyword) ||
          item.title.toLowerCase().includes(keyword) ||
          item.actors.some((actor) => actor.toLowerCase().includes(keyword)) ||
          item.links.some((link) => link.label.toLowerCase().includes(keyword)),
      )
    : items
  return [...list].sort((a, b) => b.updatedAt - a.updatedAt)
}

export function removeItem(key) {
  const keyLower = String(key || '').toLowerCase()
  const index = items.findIndex((item) => item.key.toLowerCase() === keyLower)
  if (index === -1) return 0
  items.splice(index, 1)
  persist()
  return 1
}

export function clearItems() {
  const removed = items.length
  if (removed === 0) return 0
  items = []
  persist()
  return removed
}

export function getStats() {
  return stats()
}
