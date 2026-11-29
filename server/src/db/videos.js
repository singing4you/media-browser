import { TABLES, runTransaction } from './database.js'
import { getRows, getRow, insertRow, updateRow, deleteRow, mutateTags, parseTags, getTags, renameTag, deleteTag } from './helpers.js'
import { getJavByCodes } from './jav.js'

// 视频增删改查
export const createVideo = (file) => insertRow(TABLES.VIDEO_FILES, { name: file.name, path: file.path, size: file.size || 0 })

export const updateVideo = (filePath, patch) => updateRow(TABLES.VIDEO_FILES, { path: filePath }, patch)

export const updateVideoProgress = (filePath, position) =>
  updateRow(TABLES.VIDEO_FILES, { path: filePath }, {
    last_position: Number.isFinite(position) && position > 0 ? position : 0,
    watched_at: Math.floor(Date.now() / 1000),
  })

// 收藏：一次设置多个视频的收藏状态（单事务，只更新存在的行），返回实际改动行数。
// updated_at 不刷新：收藏不是文件内容变化，不应改写前端的「上传时间」
export const setVideoFavorites = (paths, favorite) => {
  const marker = favorite ? 1 : 0
  const now = Math.floor(Date.now() / 1000)
  let updated = 0
  runTransaction(() => {
    for (const filePath of paths) {
      const row = getRow(TABLES.VIDEO_FILES, { path: filePath })
      if (!row || (row.is_favorite || 0) === marker) continue
      updateRow(TABLES.VIDEO_FILES, { path: filePath }, {
        is_favorite: marker,
        favorited_at: favorite ? now : 0,
      }, { touchUpdatedAt: false })
      updated++
    }
  })
  return updated
}

export const deleteVideo = (filePath) => deleteRow(TABLES.VIDEO_FILES, { path: filePath })

// 视频列表：附带 JAV 元数据（按 jav_code 批量查询缓存表，避免逐行查库）
export const getVideos = (options) => {
  const rows = getRows(TABLES.VIDEO_FILES, options).map(parseTags)
  const codes = [...new Set(rows.map(row => row.jav_code).filter(Boolean))]
  if (codes.length === 0) return rows.map(row => ({ ...row, jav: null }))
  const javMap = getJavByCodes(codes)
  return rows.map(row => ({ ...row, jav: row.jav_code ? javMap.get(row.jav_code) || null : null }))
}

export const getVideoByPath = (filePath) => parseTags(getRow(TABLES.VIDEO_FILES, { path: filePath }))


// 视频标签单文件增删改
export const addVideoTag = (filePath, tag) =>
  mutateTags(TABLES.VIDEO_FILES, { where: { path: filePath } }, tags => tags.includes(tag) ? tags : [...tags, tag])

export const removeVideoTag = (filePath, tag) =>
  mutateTags(TABLES.VIDEO_FILES, { where: { path: filePath } }, tags => tags.filter(t => t !== tag))

// 批量追加标签：assignments = [{ path, tags }]，一个事务内逐行合并（不存在的 path 由 mutateTags 跳过）
// 返回实际更新的行数；调用方负责 tags 清洗（去空/去重/限长）
export const addVideoTagsBatch = (assignments) => {
  let updated = 0
  runTransaction(() => {
    for (const { path: filePath, tags } of assignments) {
      const changed = mutateTags(
        TABLES.VIDEO_FILES,
        { where: { path: filePath } },
        existing => [...existing, ...tags], // mutateTags 内部统一去重去空
      )
      if (changed) updated++
    }
  })
  return updated
}

// 视频标签全局查改
export const getVideoTags = () => getTags(TABLES.VIDEO_FILES)

export const renameVideoTag = (from, to) => renameTag(TABLES.VIDEO_FILES, from, to)

export const deleteVideoTag = (tag) => deleteTag(TABLES.VIDEO_FILES, tag)
