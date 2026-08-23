import { TABLES } from './database.js'
import { getRows, getRow, insertRow, updateRow, deleteRow, mutateTags, parseTags, getTags, renameTag, deleteTag } from './helpers.js'

// 视频增删改查
export const createVideo = (file) => insertRow(TABLES.VIDEO_FILES, { name: file.name, path: file.path, size: file.size || 0 })

export const updateVideo = (filePath, patch) => updateRow(TABLES.VIDEO_FILES, { path: filePath }, patch)

export const deleteVideo = (filePath) => deleteRow(TABLES.VIDEO_FILES, { path: filePath })

export const getVideos = (options) => getRows(TABLES.VIDEO_FILES, options).map(parseTags)

export const getVideoByPath = (filePath) => parseTags(getRow(TABLES.VIDEO_FILES, { path: filePath }))


// 视频标签单文件增删改
export const addVideoTag = (filePath, tag) =>
  mutateTags(TABLES.VIDEO_FILES, { where: { path: filePath } }, tags => tags.includes(tag) ? tags : [...tags, tag])

export const removeVideoTag = (filePath, tag) =>
  mutateTags(TABLES.VIDEO_FILES, { where: { path: filePath } }, tags => tags.filter(t => t !== tag))

// 视频标签全局查改
export const getVideoTags = () => getTags(TABLES.VIDEO_FILES)

export const renameVideoTag = (from, to) => renameTag(TABLES.VIDEO_FILES, from, to)

export const deleteVideoTag = (tag) => deleteTag(TABLES.VIDEO_FILES, tag)
