// =============================================================================
// 图片与图片文件夹数据访问：image_files 与 image_folders 的查询与写入
// 分块：图片（查询 / 写入）→ 图片文件夹（查询 / 标签 / 删除）
// =============================================================================

import { queryAll, queryRun, runTransaction, TABLES } from './database.js'
import { parseTags, mutateTags, getRows, getRow, insertRow, updateRow, deleteRow, getTags, renameTag, deleteTag } from './helpers.js'
import path from 'node:path'
import normalizePath from 'normalize-path'

// =============================================================================
// 图片：查询
// =============================================================================

export const getImages = (options) => getRows(TABLES.IMAGE_FILES, options)

export const getImagesByFolder = (dirPath) =>
  getRows(TABLES.IMAGE_FILES, { where: { dir_path: dirPath }, orderBy: 'name' })

export const getImageByPath = (filePath) => getRow(TABLES.IMAGE_FILES, { path: filePath })

// =============================================================================
// 图片：写入（增 / 改 / 删）
// =============================================================================

export const createImage = (file) =>
  insertRow(TABLES.IMAGE_FILES, { name: file.name, dir_path: path.dirname(file.path), path: file.path, size: file.size || 0 }) != null

export const updateImage = (filePath, patch) => updateRow(TABLES.IMAGE_FILES, { path: filePath }, patch)

export const deleteImage = (filePath) => deleteRow(TABLES.IMAGE_FILES, { path: filePath })

export function deleteImagesByDirPrefix(dirPrefix) {
  queryRun(`DELETE FROM ${TABLES.IMAGE_FILES} WHERE dir_path = ? OR dir_path LIKE ?`, dirPrefix, `${dirPrefix}/%`)
}

// =============================================================================
// 图片文件夹：查询（元数据：tags；列表聚合自 image_files）
// =============================================================================
export function getImageFolders() {
  const rows = queryAll(`
    SELECT
      f.dir_path AS path,
      COUNT(*) AS count,
      (SELECT x.path FROM ${TABLES.IMAGE_FILES} x WHERE x.dir_path = f.dir_path ORDER BY x.created_at DESC, x.name LIMIT 1) AS coverPath,
      m.tags AS tags,
      COALESCE(m.is_favorite, 0) AS is_favorite,
      COALESCE(m.favorited_at, 0) AS favorited_at
    FROM ${TABLES.IMAGE_FILES} f
    LEFT JOIN ${TABLES.IMAGE_FOLDERS} m ON m.dir_path = f.dir_path
    GROUP BY f.dir_path
  `)

  // 行 → 文件夹卡片：解析 tags JSON，从 dir_path 提取末级目录名（仅此处使用，内联）
  return rows.map(row => {
    const normalized = normalizePath(row.path)
    const parts = normalized.split('/')
    return {
      path: row.path,
      name: parts[parts.length - 1] || normalized,
      count: row.count,
      coverPath: row.coverPath,
      tags: JSON.parse(row.tags || '[]'),
      isFavorite: !!row.is_favorite,
      favoritedAt: row.favorited_at || 0,
    }
  }).sort((a, b) => a.name.localeCompare(b.name, 'zh'))
}

export function getFolderMeta(dirPath) {
  return parseTags(getRow(TABLES.IMAGE_FOLDERS, { dir_path: dirPath }))
}

// =============================================================================
// 图片文件夹：标签
// =============================================================================
export function addFolderTag(dirPath, tag) {
  queryRun(`INSERT OR IGNORE INTO ${TABLES.IMAGE_FOLDERS} (dir_path) VALUES (?)`, dirPath) // 目录元数据不存在时 lazy 创建（首次打标签）

  return mutateTags(TABLES.IMAGE_FOLDERS, { where: { dir_path: dirPath } }, tags =>
    tags.includes(tag) ? tags : [...tags, tag]
  )
}

// 批量追加文件夹标签：assignments = [{ path: dirPath, tags }]，一个事务内逐条合并
// 与视频批量加标签一致：目录元数据不存在时 lazy 创建，mutateTags 内部统一去重去空；
// 返回实际更新的行数；调用方（路由）负责筛掉不在媒体目录内 / 没有图片的目录
export const addFolderTagsBatch = (assignments) => {
  let updated = 0
  runTransaction(() => {
    for (const { path: dirPath, tags } of assignments) {
      queryRun(`INSERT OR IGNORE INTO ${TABLES.IMAGE_FOLDERS} (dir_path) VALUES (?)`, dirPath)
      const changed = mutateTags(
        TABLES.IMAGE_FOLDERS,
        { where: { dir_path: dirPath } },
        existing => [...existing, ...tags],
      )
      if (changed) updated++
    }
  })
  return updated
}

export function removeFolderTag(dirPath, tag) {
  return mutateTags(TABLES.IMAGE_FOLDERS, { where: { dir_path: dirPath } }, tags =>
    tags.filter(t => t !== tag)
  )
}

// 文件夹标签聚合与整表改写
export const getFolderTags = () => getTags(TABLES.IMAGE_FOLDERS)

export const renameFolderTag = (from, to) => renameTag(TABLES.IMAGE_FOLDERS, from, to)

export const deleteFolderTag = (tag) => deleteTag(TABLES.IMAGE_FOLDERS, tag)

// =============================================================================
// 图片文件夹：收藏
// =============================================================================

// 收藏：一次设置多个目录的收藏状态（单事务，只更新存在的行），返回实际改动行数。
// 目录元数据不存在时 lazy 创建（目录可能只收藏过、没打过标签）；
// updated_at 不刷新：收藏不是文件内容变化，不应改写前端的「上传时间」
export const setFolderFavorites = (dirPaths, favorite) => {
  const marker = favorite ? 1 : 0
  const now = Math.floor(Date.now() / 1000)
  let updated = 0
  runTransaction(() => {
    for (const dirPath of dirPaths) {
      queryRun(`INSERT OR IGNORE INTO ${TABLES.IMAGE_FOLDERS} (dir_path) VALUES (?)`, dirPath)
      const row = getRow(TABLES.IMAGE_FOLDERS, { dir_path: dirPath })
      if (!row || (row.is_favorite || 0) === marker) continue
      updateRow(TABLES.IMAGE_FOLDERS, { dir_path: dirPath }, {
        is_favorite: marker,
        favorited_at: favorite ? now : 0,
      }, { touchUpdatedAt: false })
      updated++
    }
  })
  return updated
}

// =============================================================================
// 图片文件夹：删除
// =============================================================================

export function deleteFolderMeta(dirPath) {
  deleteRow(TABLES.IMAGE_FOLDERS, { dir_path: dirPath })
}

// 清理已无图片的目录元数据
export function deleteOrphanFolderMetas(scannedRoots) {
  if (scannedRoots.length === 0) return 0
  const rootConds = scannedRoots.map(() => 'dir_path LIKE ?')
  return queryRun(
    `DELETE FROM ${TABLES.IMAGE_FOLDERS}
     WHERE dir_path NOT IN (SELECT DISTINCT dir_path FROM ${TABLES.IMAGE_FILES})
       AND (${rootConds.join(' OR ')})`,
    ...scannedRoots.map(r => `${r}%`)
  ).changes
}
