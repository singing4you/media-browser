// =============================================================================
// JAV 元数据（番号识别结果 + 抓取缓存）
//   jav_metadata     按番号缓存抓取结果（多部视频可以共用同一番号）
//   video_files.jav_code  视频 ↔ 番号关联（扫描时从文件名识别）
// =============================================================================

import { TABLES, runTransaction, queryAll, queryOne, queryRun } from './database.js'
import { getRow, insertRow, updateRow, mutateTags } from './helpers.js'

// 自动重试上限：失败次数达到后不再自动排队，等手动「重试失败」
export const JAV_MAX_ATTEMPTS = 3

const JSON_COLUMNS = ['actors', 'tags', 'sample_images']

function safeParseArray(raw) {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

// 原始行 → 驼峰结构（JSON 列解析成数组）
export function parseJavRow(row) {
  if (!row) return null
  const out = { ...row }
  for (const column of JSON_COLUMNS) {
    out[column] = safeParseArray(row[column])
  }
  return {
    code: out.code,
    title: out.title || '',
    zhTitle: out.zh_title || '',
    studio: out.studio || '',
    series: out.series || '',
    releaseUnix: out.release_unix || 0,
    durationMin: out.duration_min || 0,
    actors: out.actors,
    tags: out.tags,
    sampleImages: out.sample_images,
    coverUrl: out.cover_url || '',
    isUncensored: !!out.is_uncensored,
    provider: out.provider || '',
    status: out.status || 'pending',
    attempts: out.attempts || 0,
    error: out.error || '',
    scrapedAt: out.scraped_at || 0,
    updatedAt: out.updated_at || 0,
  }
}

// =============================================================================
// 视频 ↔ 番号
// =============================================================================

export function listVideosMissingCode() {
  return queryAll(`SELECT path, name FROM ${TABLES.VIDEO_FILES} WHERE jav_code IS NULL OR jav_code = ''`)
}

// 已有 jav_code 但缓存表里还没有对应行的番号（旧库升级 / 手动改库后用）
export function listJavCodesMissingMetadata() {
  return queryAll(
    `SELECT DISTINCT v.jav_code AS code
     FROM ${TABLES.VIDEO_FILES} v
     LEFT JOIN ${TABLES.JAV_METADATA} j ON j.code = v.jav_code
     WHERE v.jav_code IS NOT NULL AND v.jav_code <> '' AND j.code IS NULL`,
  ).map(row => row.code)
}

// items: [{ path, code }]；单事务写入全部番号
export function setVideoJavCodes(items) {
  if (!items || items.length === 0) return 0
  let changed = 0
  runTransaction(() => {
    for (const { path, code } of items) {
      const ok = updateRow(TABLES.VIDEO_FILES, { path }, { jav_code: code }, { touchUpdatedAt: false })
      if (ok) changed++
    }
  })
  return changed
}

export function getVideosByJavCode(code) {
  return queryAll(`SELECT path, tags FROM ${TABLES.VIDEO_FILES} WHERE jav_code = ?`, code)
}

// 给同一个番号下的所有视频追加标签（单事务；去重由 mutateTags 负责）
export function appendJavTagsToVideos(code, tags) {
  if (!tags || tags.length === 0) return 0
  let changed = 0
  runTransaction(() => {
    const rows = queryAll(`SELECT path FROM ${TABLES.VIDEO_FILES} WHERE jav_code = ?`, code)
    for (const row of rows) {
      const ok = mutateTags(TABLES.VIDEO_FILES, { where: { path: row.path } }, existing => [...existing, ...tags])
      if (ok) changed++
    }
  })
  return changed
}

// =============================================================================
// 抓取缓存表
// =============================================================================

export function insertPendingJavCodes(codes) {
  let inserted = 0
  runTransaction(() => {
    for (const code of codes) {
      const row = queryOne(`SELECT code FROM ${TABLES.JAV_METADATA} WHERE code = ?`, code)
      if (row) continue
      insertRow(TABLES.JAV_METADATA, {
        code,
        status: 'pending',
        updated_at: Math.floor(Date.now() / 1000),
      })
      inserted++
    }
  })
  return inserted
}

// 失败但还有重试次数的番号重新排队（每次扫描 / 手动触发时调用）
export function requeueRetryableJavCodes(maxAttempts = JAV_MAX_ATTEMPTS) {
  const result = queryRun(
    `UPDATE ${TABLES.JAV_METADATA} SET status = 'pending', updated_at = strftime('%s','now')
     WHERE status = 'failed' AND attempts < ?`,
    maxAttempts,
  )
  return result.changes || 0
}

export function getNextPendingJavCode() {
  const row = queryOne(
    `SELECT code FROM ${TABLES.JAV_METADATA} WHERE status = 'pending' ORDER BY rowid LIMIT 1`,
  )
  return row ? row.code : null
}

export function getJavByCode(code) {
  return parseJavRow(getRow(TABLES.JAV_METADATA, { code }))
}

export function getJavByCodes(codes) {
  if (!codes || codes.length === 0) return new Map()
  const placeholders = codes.map(() => '?').join(', ')
  const rows = queryAll(`SELECT * FROM ${TABLES.JAV_METADATA} WHERE code IN (${placeholders})`, ...codes)
  return new Map(rows.map(row => [row.code, parseJavRow(row)]))
}

// info: 抓取结果（驼峰；见 lib/jav.js normalizeScrapeResult）
export function saveJavMetadata(code, info) {
  const now = Math.floor(Date.now() / 1000)
  queryRun(
    `INSERT INTO ${TABLES.JAV_METADATA}
       (code, title, zh_title, studio, series, release_unix, duration_min, actors, tags,
        sample_images, cover_url, is_uncensored, provider, status, attempts, error, scraped_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?, '', ?, ?)
     ON CONFLICT(code) DO UPDATE SET
       title = excluded.title, zh_title = excluded.zh_title, studio = excluded.studio,
       series = excluded.series, release_unix = excluded.release_unix, duration_min = excluded.duration_min,
       actors = excluded.actors, tags = excluded.tags, sample_images = excluded.sample_images,
       cover_url = excluded.cover_url, is_uncensored = excluded.is_uncensored, provider = excluded.provider,
       status = 'ok', attempts = excluded.attempts, error = '', scraped_at = excluded.scraped_at,
       updated_at = excluded.updated_at`,
    code,
    info.title || '',
    info.zhTitle || '',
    info.studio || '',
    info.series || '',
    info.releaseUnix || 0,
    info.durationMin || 0,
    JSON.stringify(info.actors || []),
    JSON.stringify(info.tags || []),
    JSON.stringify(info.sampleImages || []),
    info.coverUrl || '',
    info.isUncensored ? 1 : 0,
    info.provider || '',
    info.attempts || 0,
    now,
    now,
  )
}

export function markJavFailed(code, error) {
  queryRun(
    `UPDATE ${TABLES.JAV_METADATA}
     SET status = 'failed', attempts = COALESCE(attempts, 0) + 1, error = ?, updated_at = strftime('%s','now')
     WHERE code = ?`,
    String(error || '抓取失败').slice(0, 500),
    code,
  )
}

export function resetJavCode(code) {
  queryRun(
    `UPDATE ${TABLES.JAV_METADATA}
     SET status = 'pending', attempts = 0, error = '', updated_at = strftime('%s','now')
     WHERE code = ?`,
    code,
  )
}

export function listFailedJavCodes(limit = 200) {
  return queryAll(
    `SELECT code FROM ${TABLES.JAV_METADATA} WHERE status = 'failed' ORDER BY updated_at ASC LIMIT ?`,
    limit,
  ).map(row => row.code)
}

export function getJavCounts() {
  const byStatus = {}
  for (const row of queryAll(`SELECT status, COUNT(*) AS count FROM ${TABLES.JAV_METADATA} GROUP BY status`)) {
    byStatus[row.status] = row.count
  }
  const totalVideos = queryOne(`SELECT COUNT(*) AS count FROM ${TABLES.VIDEO_FILES}`).count
  const videosWithCode = queryOne(
    `SELECT COUNT(*) AS count FROM ${TABLES.VIDEO_FILES} WHERE jav_code IS NOT NULL AND jav_code != ''`,
  ).count
  return {
    codes: (byStatus.pending || 0) + (byStatus.ok || 0) + (byStatus.failed || 0) + (byStatus.skipped || 0),
    pending: byStatus.pending || 0,
    ok: byStatus.ok || 0,
    failed: byStatus.failed || 0,
    skipped: byStatus.skipped || 0,
    totalVideos,
    videosWithCode,
    videosWithoutCode: totalVideos - videosWithCode,
  }
}

// 视频 path → 视频记录 + 它的 JAV 元数据（无元数据时 jav 为 null）
export function getVideoJavInfo(filePath) {
  const video = queryOne(`SELECT path, name, jav_code FROM ${TABLES.VIDEO_FILES} WHERE path = ?`, filePath)
  if (!video) return null
  const jav = video.jav_code ? getJavByCode(video.jav_code) : null
  return { path: video.path, name: video.name, code: video.jav_code || '', jav }
}
