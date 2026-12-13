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

// 把一条导入记录整理成库里的形状；没有任何有效链接时返回 null
function normalizeItem(raw, fallbackSource) {
  if (!raw || typeof raw !== 'object') return null
  const links = []
  for (const entry of Array.isArray(raw.links) ? raw.links : []) {
    const parsed = parseLink(typeof entry === 'string' ? entry : entry?.url)
    if (parsed && !links.some((link) => link.url === parsed.url)) links.push(parsed)
    if (links.length >= MAX_LINKS_PER_REQUEST) break
  }
  if (links.length === 0) return null

  const source = cleanUrl(raw.source) || fallbackSource
  const title = cleanText(raw.title)
  // 没给番号时从标题或第一个链接名里认（链接名通常带番号，如 [javdb.com]MIAB-473.mp4）
  const code = cleanText(raw.code, 40).toUpperCase() || detectCode(title) || detectCode(links[0].label)
  return {
    key: code || source || '未分类',
    code,
    title: title || code || source || '未命名',
    cover: cleanUrl(raw.cover),
    actors: normalizeActors(raw.actors),
    date: cleanText(raw.date, 10).slice(0, 10),
    source,
    links,
  }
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
 * 返回 { imported, updated, addedLinks, skipped, total, links }：
 *   imported / updated = 新增 / 合并到的作品数，addedLinks = 本次新增的链接数，total / links = 库里的作品数 / 链接数
 */
export function importItems(rawItems, { source = '' } = {}) {
  const list = Array.isArray(rawItems) ? rawItems.slice(0, MAX_LINKS_PER_REQUEST) : []
  let imported = 0
  let updated = 0
  let addedLinks = 0
  let skipped = 0
  for (const raw of list) {
    const normalized = normalizeItem(raw, source)
    if (!normalized) {
      skipped += 1
      continue
    }
    const result = mergeItem(normalized)
    if (result.created) imported += 1
    else updated += 1
    addedLinks += result.addedLinks
  }
  if (imported || updated) persist()
  return { imported, updated, addedLinks, skipped, ...stats() }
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
