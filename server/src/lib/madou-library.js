// =============================================================================
// 麻豆（国产资源站）削刮：把本地扫描到的视频和资源站的作品对上，
// 按「模特（角色）」归类，给 JAV 页签里的「麻豆视频 / 麻豆模特」两栏用。
//
// 数据来源：
//   - 作品：madouqu.js 的 listLibraryVideos()（已抓取的资源站作品：标题 / 日期 / 分类 / 女优 / 角色 / 封面 / 磁力）
//   - 本地视频：db 的 video_files（扫描到的文件路径 / 文件名 / 大小）
//   - 匹配结果：server/data/madou-matches.json（原子写；和 DB 同目录，不随仓库提交）
//
// 匹配规则（纯本地字符串相似度，不访问资源站）：
//   1. 标题归一化后做字符二元组（bigram）倒排，候选作品按重合 bigram 数投票；
//   2. 候选里算 Dice 系数；文件名包含完整标题时直接给 0.95；
//   3. 模特：优先取路径 / 文件名里出现的角色名（最长匹配），否则用命中作品的角色名。
// =============================================================================

import fs from 'node:fs'
import path from 'node:path'
import config from '../config.js'
import { getVideos } from '../db/index.js'
import { listLibraryVideos } from './madouqu.js'

const MATCH_FILE = path.join(path.dirname(config.dbPath), 'madou-matches.json')
const MATCH_THRESHOLD = 0.5

function normalizeText(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '')
}

function bigrams(text) {
  const set = new Set()
  for (let i = 0; i < text.length - 1; i += 1) set.add(text.slice(i, i + 2))
  return set
}

function pickWork(work) {
  return {
    id: work.id,
    title: work.title,
    date: work.date,
    category: work.category,
    actors: work.actors,
    role: work.role,
    roleId: work.roleId,
    cover: work.cover,
    link: work.link,
    magnets: work.magnets,
  }
}

// =============================================================================
// 模块内专用：作品索引
// =============================================================================

let index = null

function buildIndex() {
  const { items } = listLibraryVideos()
  const works = items.map((item, i) => {
    const norm = normalizeText(item.title)
    const role = item.role && typeof item.role === 'object' ? String(item.role.name || '') : String(item.role || '')
    const roleId = item.role && typeof item.role === 'object' ? item.role.id : null
    return {
      i,
      id: item.id,
      title: item.title,
      norm,
      gramCount: Math.max(1, bigrams(norm).size),
      date: item.date,
      category: item.category,
      role,
      roleId,
      actors: Array.isArray(item.models) ? item.models : [],
      cover: item.cover || '',
      link: item.link || '',
      magnets: Array.isArray(item.magnets) ? item.magnets : [],
    }
  })
  const byBigram = new Map()
  for (const work of works) {
    for (const gram of bigrams(work.norm)) {
      let list = byBigram.get(gram)
      if (!list) byBigram.set(gram, (list = []))
      list.push(work.i)
    }
  }
  // 角色名（模特）：归一化后用于路径 / 文件名匹配，只保留 2 个字以上的
  const roleNames = []
  for (const work of works) {
    const name = normalizeText(work.role)
    if (name.length >= 2 && !roleNames.some((item) => item.name === name)) roleNames.push({ name, role: work.role })
  }
  roleNames.sort((a, b) => b.name.length - a.name.length)
  return { works, byBigram, roleNames }
}

function ensureIndex() {
  if (!index) index = buildIndex()
  return index
}

// =============================================================================
// 模块内专用：匹配
// =============================================================================

// 文件名 + 上级两级目录，既能命中标题，也能命中「女优名 / 作品名」这种目录结构
function videoText(row) {
  const name = path.basename(row.path, path.extname(row.path))
  const dir1 = path.basename(path.dirname(row.path))
  const dir2 = path.basename(path.dirname(path.dirname(row.path)))
  return [name, dir1, dir2].filter(Boolean).join(' ')
}

function matchWork(normText, grams, idx) {
  const votes = new Map()
  for (const gram of grams) {
    const list = idx.byBigram.get(gram)
    if (!list) continue
    for (const i of list) votes.set(i, (votes.get(i) || 0) + 1)
  }
  // 倒排命中最多的前 40 个候选足够（标题都很短，真正命中的作品重合度远高于其他）
  const candidates = [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)
  let best = null
  for (const [i, shared] of candidates) {
    const work = idx.works[i]
    if (!work.norm) continue
    const dice = (2 * shared) / (grams.size + work.gramCount)
    let score = dice
    if (normText.includes(work.norm) && work.norm.length >= 6) score = Math.max(score, 0.95)
    if (!best || score > best.score) best = { work, score }
  }
  return best
}

function findRole(normText, roleNames) {
  for (const item of roleNames) {
    if (normText.includes(item.name)) return item.role
  }
  return ''
}

// =============================================================================
// 模块内专用：读写
// =============================================================================

function loadMatches() {
  try {
    const parsed = JSON.parse(fs.readFileSync(MATCH_FILE, 'utf8'))
    if (parsed && parsed.items && typeof parsed.items === 'object') return parsed
  } catch {
    /* 没有匹配结果：当作还没削刮 */
  }
  return { version: 1, updatedAt: 0, stats: { videos: 0, matched: 0, unmatched: 0 }, items: {} }
}

function saveMatches(data) {
  const tmp = `${MATCH_FILE}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
  fs.renameSync(tmp, MATCH_FILE)
}

// =============================================================================
// 对外 API
// =============================================================================

/** 削刮：把本地所有视频和资源站作品对一遍，结果落盘 */
export function scanVideos() {
  const idx = ensureIndex()
  const videos = getVideos()
  const items = {}
  let matched = 0
  for (const row of videos) {
    const normPath = normalizeText(`${videoText(row)} ${row.path}`)
    const text = videoText(row)
    const best = matchWork(normalizeText(text), bigrams(normalizeText(text)), idx)
    const ok = Boolean(best && best.score >= MATCH_THRESHOLD)
    const model = findRole(normPath, idx.roleNames) || (ok ? best.work.role : '')
    items[row.path] = {
      path: row.path,
      name: row.name,
      size: row.size || 0,
      score: ok ? Number(best.score.toFixed(3)) : Number((best ? best.score : 0).toFixed(3)),
      matched: ok,
      model,
      work: ok ? pickWork(best.work) : null,
    }
    if (ok) matched += 1
  }
  const data = {
    version: 1,
    updatedAt: Date.now(),
    stats: { videos: videos.length, matched, unmatched: videos.length - matched },
    items,
  }
  saveMatches(data)
  return data.stats
}

/** 模特（角色）列表：作品数、封面、本地已削刮到的视频数 */
export function listModels(query = '') {
  const idx = ensureIndex()
  const matches = loadMatches()
  const localCount = new Map()
  for (const item of Object.values(matches.items)) {
    if (!item.matched || !item.model) continue
    localCount.set(item.model, (localCount.get(item.model) || 0) + 1)
  }
  const byRole = new Map()
  for (const work of idx.works) {
    const role = work.role || '未归类'
    let entry = byRole.get(role)
    if (!entry) {
      entry = { role, works: 0, cover: '', actors: new Set(), categories: new Set(), latest: '' }
      byRole.set(role, entry)
    }
    entry.works += 1
    if (!entry.cover && work.cover) entry.cover = work.cover
    for (const actor of work.actors) entry.actors.add(actor)
    if (work.category) entry.categories.add(work.category)
    if (work.date > entry.latest) entry.latest = work.date
  }
  const keyword = normalizeSearch(query)
  const models = [...byRole.values()]
    .map((entry) => ({
      role: entry.role,
      works: entry.works,
      cover: entry.cover,
      actors: [...entry.actors].slice(0, 6),
      categories: [...entry.categories],
      latest: entry.latest,
      localCount: localCount.get(entry.role) || 0,
    }))
    .filter((entry) => !keyword || normalizeSearch(entry.role).includes(keyword) || entry.actors.some((actor) => normalizeSearch(actor).includes(keyword)))
    .sort((a, b) => b.localCount - a.localCount || b.works - a.works)
  return models
}

/** 某个模特（或关键词）的作品，附上本地已匹配到的文件 */
export function listWorks({ role = '', query = '', limit = 200 } = {}) {
  const idx = ensureIndex()
  const matches = loadMatches()
  const localByWork = new Map()
  for (const item of Object.values(matches.items)) {
    if (!item.matched || !item.work) continue
    const key = String(item.work.id)
    if (!localByWork.has(key)) localByWork.set(key, [])
    localByWork.get(key).push({ path: item.path, name: item.name, model: item.model })
  }
  const keyword = normalizeSearch(query)
  const works = idx.works
    .filter((work) => (!role || work.role === role) && (!keyword || normalizeSearch(work.title).includes(keyword) || work.actors.some((actor) => normalizeSearch(actor).includes(keyword))))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, Math.max(1, Math.min(1000, Number(limit) || 200)))
    .map((work) => ({ ...pickWork(work), local: localByWork.get(String(work.id)) || [] }))
  return works
}

/** 本地视频的削刮结果（filter: all | matched | unmatched） */
export function listMatches({ filter = 'all', query = '', limit = 500 } = {}) {
  const matches = loadMatches()
  const keyword = normalizeSearch(query)
  let items = Object.values(matches.items)
  if (filter === 'matched') items = items.filter((item) => item.matched)
  if (filter === 'unmatched') items = items.filter((item) => !item.matched)
  if (keyword) items = items.filter((item) => normalizeSearch(`${item.name} ${item.path} ${item.model || ''} ${item.work ? item.work.title : ''}`).includes(keyword))
  items.sort((a, b) => b.score - a.score || String(a.name).localeCompare(String(b.name)))
  const total = items.length
  const max = Math.max(1, Math.min(5000, Number(limit) || 500))
  return { items: items.slice(0, max), total, stats: matches.stats, updatedAt: matches.updatedAt }
}

function normalizeSearch(value) {
  return String(value || '').normalize('NFKC').toLowerCase().trim()
}
