// =============================================================================
// 图片与图片文件夹数据访问：image_files 与 image_folders 的查询与写入
// =============================================================================

import { queryAll, queryOne, queryRun, parseTags, TAG_MATCH, RECYCLE_FILTER } from './connection.js'

// =============================================================================
// 图片
// =============================================================================

// 全量返回（可选关键词过滤）；前端一次拿全量列表，分页/筛选/排序均在前端做
export function getImages({ query } = {}) {
  const conditions = [...RECYCLE_FILTER]
  const params = []
  if (query) {
    conditions.push('(name LIKE ? OR path LIKE ?)')
    params.push(`%${query}%`, `%${query}%`)
  }

  return queryAll(
    `SELECT * FROM image_files WHERE ${conditions.join(' AND ')} ORDER BY created_at DESC`,
    ...params
  )
}

export function getImagesByFolder(dirPath) {
  return queryAll('SELECT * FROM image_files WHERE dir_path = ? ORDER BY name', dirPath)
}

export function getImageByPath(filePath) {
  return queryOne('SELECT * FROM image_files WHERE path = ?', filePath)
}

export function createImage(file) {
  const { name, path: p, size } = file
  const normalized = p.replace(/\\/g, '/')
  const dirPath = normalized.includes('/') ? normalized.substring(0, normalized.lastIndexOf('/')) : ''
  try {
    const { lastInsertRowid } = queryRun(
      'INSERT INTO image_files (name, dir_path, path, size) VALUES (?, ?, ?, ?)',
      name, dirPath, p, size || 0
    )
    return { id: lastInsertRowid, ...file }
  } catch (e) {
    if (e.message.includes('UNIQUE constraint')) return null
    throw e
  }
}

export function updateImage(filePath, updates) {
  const keys = ['name', 'size', 'thumbnail_path', 'width', 'height'].filter(k => updates[k] !== undefined)
  if (keys.length === 0) return false
  queryRun(
    `UPDATE image_files SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = strftime('%s', 'now') WHERE path = ?`,
    ...keys.map(k => updates[k]),
    filePath
  )
  return true
}

export function deleteImage(filePath) {
  queryRun('DELETE FROM image_files WHERE path = ?', filePath)
}

export function deleteImagesByDirPrefix(dirPrefix) {
  queryRun('DELETE FROM image_files WHERE dir_path = ? OR dir_path LIKE ?', dirPrefix.replace(/\/$/, ''), `${dirPrefix.replace(/\/$/, '')}/%`)
}

// =============================================================================
// 图片文件夹（元数据：tags；列表聚合自 image_files）
// =============================================================================

export function getImageFolders(options = {}) {
  const { tag } = options

  const conditions = [...RECYCLE_FILTER.map(c => `f.${c}`)]
  const params = []
  if (tag) {
    conditions.push(TAG_MATCH.replace('{col}', 'm.tags'))
    params.push(tag, tag)
  }

  const rows = queryAll(`
    SELECT
      f.dir_path AS path,
      COUNT(*) AS count,
      (SELECT x.path FROM image_files x WHERE x.dir_path = f.dir_path ORDER BY x.created_at DESC, x.name LIMIT 1) AS coverPath,
      m.tags AS tags
    FROM image_files f
    LEFT JOIN image_folders m ON m.dir_path = f.dir_path
    WHERE ${conditions.join(' AND ')}
    GROUP BY f.dir_path
  `, ...params)

  return rows.map(row => {
    const normalized = row.path.replace(/\\/g, '/')
    const parts = normalized.split('/')
    return {
      path: row.path,
      name: parts[parts.length - 1] || normalized,
      count: row.count,
      coverPath: row.coverPath,
      tags: JSON.parse(row.tags || '[]'),
    }
  }).sort((a, b) => a.name.localeCompare(b.name, 'zh'))
}

// 目录元数据不存在时 lazy 创建（首次打标签）
function ensureFolderMeta(dirPath) {
  queryRun('INSERT OR IGNORE INTO image_folders (dir_path) VALUES (?)', dirPath)
  return parseTags(queryOne('SELECT * FROM image_folders WHERE dir_path = ?', dirPath))
}

export function getFolderMeta(dirPath) {
  return parseTags(queryOne('SELECT * FROM image_folders WHERE dir_path = ?', dirPath))
}

export function addFolderTag(dirPath, tag) {
  const meta = ensureFolderMeta(dirPath)
  const tags = meta.tags
  if (!tags.includes(tag)) tags.push(tag)
  queryRun("UPDATE image_folders SET tags = ?, updated_at = strftime('%s', 'now') WHERE dir_path = ?", JSON.stringify(tags), dirPath)
  return true
}

export function removeFolderTag(dirPath, tag) {
  const meta = getFolderMeta(dirPath)
  if (!meta) return false
  const tags = meta.tags.filter(t => t !== tag)
  queryRun("UPDATE image_folders SET tags = ?, updated_at = strftime('%s', 'now') WHERE dir_path = ?", JSON.stringify(tags), dirPath)
  return true
}

export function deleteFolderMeta(dirPath) {
  queryRun('DELETE FROM image_folders WHERE dir_path = ?', dirPath)
}

// 清理已无图片的目录元数据（仅限本次扫描成功的根目录之下，防止磁盘离线导致误删）
// 调用时机：文件清理（sweep）之后，保证判断基于最新 image_files
export function deleteOrphanFolderMetas(scannedRoots) {
  if (scannedRoots.length === 0) return 0
  const rootConds = scannedRoots.map(() => 'dir_path LIKE ?')
  return queryRun(
    `DELETE FROM image_folders
     WHERE dir_path NOT IN (SELECT DISTINCT dir_path FROM image_files)
       AND (${rootConds.join(' OR ')})`,
    ...scannedRoots.map(r => `${r}%`)
  ).changes
}
