// =============================================================================
// JAV 元数据：番号识别 + 调用 JavBoss 抓取器（helper，编译自 javboss/cmd/javprovider）
// + 后台限速队列 + 自动打标签
//
// helper：server/bin/javprovider(.exe)，用 `npm run build:jav-helper` 从 javboss/ 源码编译；
// 它沿用 JavBoss 原版抓取逻辑（JavBus / JavDatabase / JavDB / AVSoX / AVmoo 等），
// 会自动读取 Windows 系统代理，不需要在 MediaTube 里单独配代理。
// =============================================================================

import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { fileURLToPath } from 'url'
import normalizePath from 'normalize-path'
import * as db from '../db/index.js'
import { getSettings } from './settings.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const HELPER_NAME = process.platform === 'win32' ? 'javprovider.exe' : 'javprovider'
const HELPER_PATH = process.env.JAV_HELPER_PATH || path.join(__dirname, '..', '..', 'bin', HELPER_NAME)

// 依次尝试的数据源（JavBoss 原版 provider 名字）。
// javdb 放最后：命中时快，但失败时经常要等十几秒；其余几个失败通常 2~3 秒内返回。
const PROVIDER_ORDER = ['javbus', 'javdatabase', 'avsox', 'avmoo', 'javdb']
const PER_PROVIDER_TIMEOUT_MS = 20000
const LOOKUP_TOTAL_BUDGET_MS = 45000

// =============================================================================
// 番号识别（移植自 javboss/internal/util/jav_util.go，输出与 JavBoss 一致）
// =============================================================================

const FC2_PPV_CODE_RE = /(^|[^a-z0-9])fc2[-_ ]*ppv[-_ ]*([0-9]+)/i
const ALPHA_NUMERIC_UNCENSORED_RE = /(^|[^a-z0-9])([a-z]+)(?:\s*([-_ ])\s*)?(\d{2,})([^a-z0-9]|$)/gi
const MIXED_PREFIX_UNCENSORED_RE = /(^|[^a-z0-9])([a-z0-9]*[a-z][a-z0-9]*\d[a-z0-9]*[a-z][a-z0-9]*)[-_ ](\d{2,})([^a-z0-9]|$)/gi
const MIXED_PREFIX_CENSORED_RE = /(^|[^a-z0-9])([a-z][a-z0-9]{1,5})[-_ ](\d{2,5})([a-z]{0,2})([^a-z0-9]|$)/gi
const PURE_NUMERIC_UNCENSORED_RE = /(^|[^0-9])(\d{4,}[-_]\d{2,})([^0-9]|$)/g
const EXPLICIT_SHORT_CODE_RE = /(^|[^a-z0-9])([a-z]{2,6})[-_ ](\d{2})([a-z]{0,2})([^a-z0-9]|$)/gi
const CODE_RE = /([a-z]{2,6})[-_ ]?(\d{2,5})([a-z]{0,2})/gi

function appendUniqueCode(out, seen, code) {
  const normalized = String(code || '').trim().toUpperCase()
  if (!normalized || seen.has(normalized)) return
  seen.add(normalized)
  out.push(normalized)
}

function normalizeNumber(num) {
  let value = String(num || '').replace(/^0+/, '')
  if (!value) value = '0'
  if (value.length < 3) value = value.padStart(3, '0')
  return value.toUpperCase()
}

function normalizeUncensoredAlphaPrefix(prefix) {
  const value = String(prefix || '').trim()
  if (!value) return ''
  if (value.length === 1) return value.toLowerCase()
  const lower = value.toLowerCase()
  return lower[0].toUpperCase() + lower.slice(1)
}

function extractFC2PPVCodes(base) {
  const out = []
  const seen = new Set()
  for (const match of base.matchAll(new RegExp(FC2_PPV_CODE_RE.source, 'gi'))) {
    appendUniqueCode(out, seen, 'FC2-PPV-' + match[2])
  }
  return out
}

function extractUncensoredCodesFromName(base) {
  const fc2 = extractFC2PPVCodes(base)
  if (fc2.length > 0) return fc2
  const out = []
  const seen = new Set()

  for (const m of base.matchAll(MIXED_PREFIX_UNCENSORED_RE)) {
    if (m.length < 4) continue
    appendUniqueCode(out, seen, `${m[2].trim()}-${m[3].trim()}`)
  }

  for (const m of base.matchAll(ALPHA_NUMERIC_UNCENSORED_RE)) {
    if (m.length < 5) continue
    const prefix = normalizeUncensoredAlphaPrefix(m[2])
    const separator = (m[3] || '').trim()
    const number = m[4].trim()
    if (separator === '') appendUniqueCode(out, seen, prefix + number)
    if (separator !== '' || prefix.length > 1) appendUniqueCode(out, seen, `${prefix}-${number}`)
  }

  for (const m of base.matchAll(PURE_NUMERIC_UNCENSORED_RE)) {
    if (m.length < 3) continue
    appendUniqueCode(out, seen, m[2].trim())
  }

  for (const m of base.matchAll(EXPLICIT_SHORT_CODE_RE)) {
    if (m.length < 5) continue
    const prefix = m[2].trim().toUpperCase()
    const number = m[3].trim().toUpperCase()
    const suffix = (m[4] || '').trim().toUpperCase()
    const code = `${prefix}-${number}`
    appendUniqueCode(out, seen, code)
    if (suffix) appendUniqueCode(out, seen, code + suffix)
  }
  return out
}

function extractCensoredCodesFromName(base) {
  if (FC2_PPV_CODE_RE.test(base)) return []
  const out = []
  const seen = new Set()

  for (const m of base.matchAll(CODE_RE)) {
    if (m.length < 3) continue
    const suffix = (m[3] || '').trim().toUpperCase()
    const code = `${m[1].toUpperCase()}-${normalizeNumber(m[2])}`
    appendUniqueCode(out, seen, code)
    if (suffix) appendUniqueCode(out, seen, code + suffix)
  }
  for (const m of base.matchAll(MIXED_PREFIX_CENSORED_RE)) {
    if (m.length < 5) continue
    const suffix = (m[4] || '').trim().toUpperCase()
    const code = `${m[2].toUpperCase()}-${normalizeNumber(m[3])}`
    appendUniqueCode(out, seen, code)
    if (suffix) appendUniqueCode(out, seen, code + suffix)
  }
  return out
}

// 文件名/路径 → 候选番号（大写、去重；第一个通常是主番号）
export function extractJavCodes(nameOrPath) {
  const base = path.basename(normalizePath(String(nameOrPath || ''))).replace(/\.[^.]+$/, '')
  const out = []
  const seen = new Set()
  for (const code of extractCensoredCodesFromName(base)) appendUniqueCode(out, seen, code)
  for (const code of extractUncensoredCodesFromName(base)) appendUniqueCode(out, seen, code)
  return out
}

// 从文件名取主番号（识别不出/不像番号时返回空串）
const PLAUSIBLE_CENSORED_RE = /^[A-Z][A-Z0-9]{1,5}-\d{2,5}[A-Z]{0,2}$/
const PLAUSIBLE_FC2_RE = /^FC2-PPV-\d{4,}$/
const PLAUSIBLE_UNCENSORED_NUMERIC_RE = /^\d{6}[_-]\d{3}$/

// 推广/资源站常见的“伪番号”前缀（来自 telegram 频道名、资源站域名等），不参与自动抓取
const PROMO_CODE_PREFIXES = new Set([
  'TW', 'CN', 'TG', 'GC', 'BIG', 'VIDEO', 'COM', 'HHD', 'KFA', 'IDASHU', 'SSCK',
  'ZHUBO', 'YANG', 'MIQI', 'NVHAI', 'YUM', 'POSTIT', 'KPKP', 'UOCHAN', 'GUOCHAN',
  'MANSON', 'INRICP', 'CHANEL', 'FENPP', 'XDF', 'DATOU', 'BOT', 'TELEGRAM', 'SSAV', 'CHAN',
])

export function isPlausibleJavCode(code) {
  const value = String(code || '').trim().toUpperCase()
  if (!value) return false
  return (
    PLAUSIBLE_CENSORED_RE.test(value) ||
    PLAUSIBLE_FC2_RE.test(value) ||
    PLAUSIBLE_UNCENSORED_NUMERIC_RE.test(value)
  )
}

// 推广来源的伪番号：番号本身出现在 @频道名 / 资源站域名里（去掉 -_ 后完全一致），
// 或者前缀就是常见的推广词（tw1769、cn2048、hhd800.com、kfa55.com ...）
function isPromoDerivedCode(code, base) {
  const prefix = code.split(/[-_]/)[0]
  if (PROMO_CODE_PREFIXES.has(prefix)) return true
  const stripped = code.replace(/[-_]/g, '')
  const tokens = new Set()
  for (const match of base.matchAll(/[@#]([A-Za-z0-9][A-Za-z0-9_-]*)/g)) {
    const raw = match[1]
    // 带连字符的 @ 前缀（@IPX-149、@SNOS-233_...）通常是真实番号；只有不带连字符的
    // 纯字母数字频道名（@tw1769、@cn2048、@ssck999）才按伪番号排除
    if (raw.includes('-')) continue
    tokens.add(raw.toUpperCase().replace(/[-_]/g, ''))
  }
  for (const match of base.matchAll(/([A-Za-z0-9]+)\.(com|net|xyz|vip|la|co|me|cc|top|site|org|info)\b/gi)) {
    tokens.add(match[1].toUpperCase())
  }
  return tokens.has(stripped)
}

// 从文件名取主番号（识别不出/不像番号时返回空串）
export function detectJavCode(nameOrPath) {
  const base = path.basename(normalizePath(String(nameOrPath || '')))
  return extractJavCodes(nameOrPath).find(code =>
    isPlausibleJavCode(code) && !isPromoDerivedCode(code, base),
  ) || ''
}

// =============================================================================
// helper 调用
// =============================================================================

export function isHelperAvailable() {
  return fs.existsSync(HELPER_PATH)
}

function parseJsonLoose(raw) {
  const text = String(raw || '').trim()
  if (!text) return null
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

// 调 helper 查询番号；providers 依次 fallback，全部失败抛最后一次错误
async function lookupJavInfo(code) {
  let lastError = null
  const startedAt = Date.now()
  for (const provider of PROVIDER_ORDER) {
    if (Date.now() - startedAt > LOOKUP_TOTAL_BUDGET_MS) {
      lastError = lastError || new Error('查询超时')
      break
    }
    try {
      const stdout = await new Promise((resolve, reject) => {
        execFile(
          HELPER_PATH,
          ['--provider', provider, '--method', 'LookupJavByCode', '--input', code],
          { timeout: PER_PROVIDER_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
          (error, stdoutText) => {
            if (error && !stdoutText) {
              reject(new Error(`${provider}: ${String(error.message || error).slice(0, 200)}`))
              return
            }
            resolve(stdoutText)
          },
        )
      })
      const parsed = parseJsonLoose(stdout)
      if (!parsed || !String(parsed.Code || '').trim()) {
        lastError = new Error(`${provider}: 未返回元数据`)
        continue
      }
      return { provider, info: parsed }
    } catch (error) {
      lastError = new Error(`${provider}: ${String(error?.message || error).slice(0, 200)}`)
    }
  }
  throw lastError || new Error('所有数据源都不可用')
}

function toStringArray(value) {
  if (!Array.isArray(value)) return []
  return value.map(item => String(item ?? '').trim()).filter(Boolean)
}

function normalizeScrapeResult(code, info, provider) {
  const samples = Array.isArray(info.SampleImages)
    ? info.SampleImages
        .map(item => ({
          thumbnail_url: String(item?.thumbnail_url || item?.ThumbnailURL || '').trim(),
          detail_url: String(item?.detail_url || item?.DetailURL || '').trim(),
        }))
        .filter(item => item.thumbnail_url || item.detail_url)
    : []
  return {
    title: String(info.Title || '').trim(),
    zhTitle: String(info.ZhTitle || '').trim(),
    studio: String(info.Studio || '').trim(),
    series: String(info.Series || '').trim(),
    releaseUnix: Number(info.ReleaseUnix) || 0,
    durationMin: Number(info.DurationMin) || 0,
    actors: toStringArray(info.Actors),
    tags: toStringArray(info.Tags),
    sampleImages: samples,
    coverUrl: String(info.CoverURL || '').trim(),
    isUncensored: info.IsUncensored === true || provider === 'avsox',
    provider,
    attempts: 0,
    code,
  }
}

// 抓取结果 → MediaTube 标签（层级标签：女优-xxx / 厂商-xxx / 系列-xxx / 类型-xxx + JAV）
export function buildJavTags(record) {
  const tags = ['JAV']
  const push = (prefix, value, maxLength = 40) => {
    const text = String(value || '').trim().replace(/\s+/g, ' ')
    if (!text || text.length > maxLength) return
    tags.push(`${prefix}-${text}`)
  }
  for (const actor of record.actors) push('女优', actor)
  push('厂商', record.studio)
  push('系列', record.series)
  for (const tag of record.tags.slice(0, 12)) push('类型', tag, 30)
  return [...new Set(tags)]
}

// =============================================================================
// 后台队列（单并发 + 限速；失败写入 attempts/error，可重试）
// =============================================================================

const state = {
  running: false,
  currentCode: null,
  lastError: '',
  lastOkAt: 0,
  startedAt: 0,
  processed: 0,
  succeeded: 0,
  failed: 0,
  // 手动触发（重试失败 / 重新拉取）时即使自动抓取开关关闭也要把队列跑完
  forceRun: false,
}
let wakeTimer = null
let loopPromise = null

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function scrapeIntervalMs() {
  const seconds = Number(getSettings().javScrapeInterval)
  const safe = Number.isFinite(seconds) ? Math.min(60, Math.max(2, seconds)) : 5
  return Math.round(safe * 1000)
}

async function processOneCode(code) {
  state.currentCode = code
  try {
    const { provider, info } = await lookupJavInfo(code)
    const record = normalizeScrapeResult(code, info, provider)
    db.saveJavMetadata(code, record)
    const tagCount = db.appendJavTagsToVideos(code, buildJavTags(record))
    state.succeeded++
    state.lastOkAt = Date.now()
    state.lastError = ''
    console.log(`[JAV] ${code} 抓取成功（${provider}）：${record.title.slice(0, 40)}；打标签 ${tagCount} 个视频`)
  } catch (error) {
    state.failed++
    state.lastError = String(error?.message || error).slice(0, 300)
    db.markJavFailed(code, state.lastError)
    console.error(`[JAV] ${code} 抓取失败：`, error)
  } finally {
    state.processed++
    state.currentCode = null
  }
}

async function runWorkerLoop() {
  if (state.running) return
  state.running = true
  state.startedAt = Date.now()
  try {
    while (true) {
      // 自动抓取关闭时，只有手动触发（forceRun）才继续跑队列
      if (!getSettings().javAutoScrape && !state.forceRun) break
      if (!isHelperAvailable()) break
      const code = db.getNextPendingJavCode()
      if (!code) break
      await processOneCode(code)
      await sleep(scrapeIntervalMs())
    }
  } catch (error) {
    console.error('[JAV] 队列异常：', error)
    state.lastError = String(error?.message || error)
  } finally {
    state.running = false
    state.currentCode = null
    state.startedAt = 0
    state.forceRun = false
  }
}

function wakeWorker(forceRun = false) {
  if (forceRun) state.forceRun = true
  if (loopPromise) return
  if (wakeTimer) return
  wakeTimer = setTimeout(() => {
    wakeTimer = null
    loopPromise = runWorkerLoop().finally(() => { loopPromise = null })
  }, 300)
}

// 停止队列（进程退出时清理定时器）
export function stopJavService() {
  if (wakeTimer) {
    clearTimeout(wakeTimer)
    wakeTimer = null
  }
}

// 扫描完成后调用：识别新视频的番号 → 建缓存行 → 唤醒队列
export function enqueueUnscrapedVideos() {
  const rows = db.listVideosMissingCode()
  const updates = []
  const codes = new Set()
  for (const row of rows) {
    const code = detectJavCode(row.name || row.path)
    if (!code) continue
    updates.push({ path: row.path, code })
    codes.add(code)
  }
  const changed = db.setVideoJavCodes(updates)
  for (const code of db.listJavCodesMissingMetadata()) codes.add(code)
  const inserted = db.insertPendingJavCodes([...codes])
  const requeued = db.requeueRetryableJavCodes()
  if (changed || inserted || requeued) {
    console.log(`[JAV] 队列更新：识别 ${changed} 个视频、新增 ${inserted} 个番号、重试 ${requeued} 个失败番号`)
  }
  if (isHelperAvailable() && getSettings().javAutoScrape) wakeWorker()
  return { scanned: rows.length, recognized: changed, newCodes: inserted, requeued }
}

// 服务启动时调用：建队列 + 启动后台抓取
export function startJavService() {
  if (!isHelperAvailable()) {
    console.warn(`[JAV] 未找到抓取器 ${HELPER_PATH}，JAV 元数据功能不可用（先运行 npm run build:jav-helper）`)
    return
  }
  try {
    enqueueUnscrapedVideos()
  } catch (error) {
    console.error('[JAV] 启动队列失败：', error)
  }
}

// 手动重置失败项并重新排队
export function retryFailedJav() {
  const codes = db.listFailedJavCodes()
  for (const code of codes) db.resetJavCode(code)
  if (isHelperAvailable()) wakeWorker(true)
  return { retried: codes.length }
}

// 单独抓一个番号（手动「重新拉取」）：不走队列、不受自动抓取开关影响，查到就写库并打标签
export function scrapeJavCodeNow(code) {
  const normalized = String(code || '').trim().toUpperCase()
  if (!normalized || !isHelperAvailable()) return false
  ;(async () => {
    try {
      const { provider, info } = await lookupJavInfo(normalized)
      const record = normalizeScrapeResult(normalized, info, provider)
      db.saveJavMetadata(normalized, record)
      db.appendJavTagsToVideos(normalized, buildJavTags(record))
      state.lastOkAt = Date.now()
      state.lastError = ''
      console.log(`[JAV] ${normalized} 手动抓取成功（${provider}）`)
    } catch (error) {
      state.lastError = String(error?.message || error).slice(0, 300)
      db.markJavFailed(normalized, state.lastError)
      console.error(`[JAV] ${normalized} 手动抓取失败：`, error)
    }
  })()
  return true
}

// 重新抓取某个番号（先重置状态，然后立即抓这一个；不启动整个队列）
export function rescrapeJavCode(code) {
  const normalized = String(code || '').trim().toUpperCase()
  if (!normalized) return { queued: false }
  db.insertPendingJavCodes([normalized])
  db.resetJavCode(normalized)
  const queued = scrapeJavCodeNow(normalized)
  return { queued, code: normalized }
}

// 按视频路径重新抓取：没识别出番号时先按文件名识别
export function rescrapeVideoPath(filePath) {
  const normalized = normalizePath(String(filePath || ''))
  const info = db.getVideoJavInfo(normalized)
  if (!info) return { queued: false, code: '', error: '视频不存在' }
  let code = info.code || detectJavCode(info.name)
  if (!code) return { queued: false, code: '', error: '文件名里没有识别到番号' }
  db.setVideoJavCodes([{ path: normalized, code }])
  return rescrapeJavCode(code)
}

// 设置面板打开「自动抓取」时调用：重新识别/建队列并唤醒后台队列（关闭时 worker 会在下一轮自行退出）
export function wakeJavAuto() {
  if (!isHelperAvailable()) return
  try {
    enqueueUnscrapedVideos()
  } catch (error) {
    console.error('[JAV] 启动自动抓取失败：', error)
  }
}

// 状态：helper 可用性 / 开关 / 队列进度 / 各状态统计
export function getJavServiceStatus() {
  const settings = getSettings()
  let counts = null
  try {
    counts = db.getJavCounts()
  } catch (error) {
    console.error('[JAV] 读取统计失败：', error)
  }
  return {
    helperAvailable: isHelperAvailable(),
    enabled: !!settings.javAutoScrape,
    interval: Number(settings.javScrapeInterval) || 5,
    running: state.running,
    currentCode: state.currentCode,
    processed: state.processed,
    succeeded: state.succeeded,
    failed: state.failed,
    lastError: state.lastError,
    lastOkAt: state.lastOkAt,
    counts: counts || {
      codes: 0, pending: 0, ok: 0, failed: 0, skipped: 0,
      totalVideos: 0, videosWithCode: 0, videosWithoutCode: 0,
    },
  }
}
