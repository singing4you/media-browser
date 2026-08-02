// =============================================================================
// 视频数据访问：video_files 的查询与写入
// =============================================================================

import { queryAll, queryOne, queryRun, parseTags, RECYCLE_FILTER } from './connection.js'

// 全量返回（可选关键词过滤）；
export function getVideos({ query: keyword } = {}) {
  const conditions = [...RECYCLE_FILTER]
  const params = []
  if (keyword) {
    conditions.push('(name LIKE ? OR path LIKE ?)')
    params.push(`%${keyword}%`, `%${keyword}%`)
  }

  const rows = queryAll(
    `SELECT * FROM video_files WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC`,
    ...params
  )
  return rows.map(parseTags)
}

export function getVideoByPath(filePath) {
  return parseTags(queryOne('SELECT * FROM video_files WHERE path = ?', filePath))
}

export function createVideo(file) {
  const { name, path: p, size } = file
  try {
    const { lastInsertRowid } = queryRun(
      'INSERT INTO video_files (name, path, size) VALUES (?, ?, ?)',
      name, p, size || 0
    )
    return { id: lastInsertRowid, ...file }
  } catch (e) {
    if (e.message.includes('UNIQUE constraint')) return null
    throw e
  }
}

// 允许扫描/生成流程更新的字段白名单（tags 走专用函数）
const VIDEO_UPDATABLE = ['name', 'size', 'thumbnail_path', 'preview_frames', 'duration', 'width', 'height']

export function updateVideo(filePath, updates) {
  const keys = VIDEO_UPDATABLE.filter(k => updates[k] !== undefined)
  if (keys.length === 0) return false
  queryRun(
    `UPDATE video_files SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = strftime('%s', 'now') WHERE path = ?`,
    ...keys.map(k => updates[k]),
    filePath
  )
  return true
}

export function deleteVideo(filePath) {
  queryRun('DELETE FROM video_files WHERE path = ?', filePath)
}

// 标签是整数组读出-修改-写回；并发冲突对单人本地工具可忽略
export function addVideoTag(filePath, tag) {
  const row = queryOne('SELECT tags FROM video_files WHERE path = ?', filePath)
  if (!row) return false
  const tags = JSON.parse(row.tags || '[]')
  if (!tags.includes(tag)) tags.push(tag)
  queryRun("UPDATE video_files SET tags = ?, updated_at = strftime('%s', 'now') WHERE path = ?", JSON.stringify(tags), filePath)
  return true
}

export function removeVideoTag(filePath, tag) {
  const row = queryOne('SELECT tags FROM video_files WHERE path = ?', filePath)
  if (!row) return false
  const tags = JSON.parse(row.tags || '[]').filter(t => t !== tag)
  queryRun("UPDATE video_files SET tags = ?, updated_at = strftime('%s', 'now') WHERE path = ?", JSON.stringify(tags), filePath)
  return true
}
