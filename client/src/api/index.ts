// API 请求层：所有对后端 (:3002) 的 fetch 封装，组件不直接发请求
import { API_BASE } from '../config'
import normalizePath from 'normalize-path'
import type {
  MediaFile,
  VideoListResponse,
  VideoMetadata,
  TagInfo,
  TagType,
  ImageFolderInfo,
  VideoFoldersSummaryResponse,
  ScanResult,
} from './types'

// ============ 模块内专用：统一 fetch 包装 ============

// GET JSON：失败记日志并返回 fallback
async function apiGet<T>(path: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${API_BASE}${path}`)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (error) {
    console.error(`GET ${path} error:`, error)
    return fallback
  }
}

// POST/DELETE：无响应体或只关心成功与否
async function apiSend(path: string, init?: RequestInit): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}${path}`, init)
    return res.ok
  } catch (error) {
    console.error(`${init?.method || 'POST'} ${path} error:`, error)
    return false
  }
}

const post = (body?: unknown): RequestInit => ({
  method: 'POST',
  ...(body !== undefined && {
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }),
})

// POST JSON：失败记日志并返回 fallback
async function apiPost<T>(path: string, body: unknown, fallback: T): Promise<T> {
  try {
    const res = await fetch(`${API_BASE}${path}`, post(body))
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  } catch (error) {
    console.error(`POST ${path} error:`, error)
    return fallback
  }
}

// ============ 视频列表 / 元数据 ============

// 视频列表（后端全量返回）
export function fetchVideosDb(): Promise<VideoListResponse> {
  return apiGet('/api/videos', { files: [], total: 0 })
}

export function fetchVideoMetadataBatch(paths: string[]): Promise<Record<string, VideoMetadata>> {
  return apiPost('/api/video-metadata/batch', { paths }, {})
}

export function fetchVideoFoldersSummary(): Promise<VideoFoldersSummaryResponse> {
  return apiGet('/api/video-folders/summary', { folders: [], totalFolders: 0, totalVideos: 0 })
}

// ============ 图片文件夹 ============

export async function fetchImageFolders(): Promise<ImageFolderInfo[]> {
  const data = await apiGet<{ folders?: ImageFolderInfo[] }>('/api/image-folders', {})
  return data.folders || []
}

export async function fetchImagesByFolder(dirPath: string): Promise<MediaFile[]> {
  if (!dirPath.trim()) return []
  const data = await apiGet<{ files?: MediaFile[] }>(`/api/image-folders/${encodeURIComponent(dirPath)}/images`, {})
  return data.files || []
}

// ============ 系统交互（打开文件 / 删除 / 扫描） ============

// 用系统默认程序打开文件
export async function openFile(filePath: string): Promise<void> {
  await apiSend('/api/open-file', post({ filePath }))
}

// 在资源管理器中定位文件（isFolder=true 时直接打开文件夹）
export function showInExplorer(targetPath: string, isFolder = false): Promise<boolean> {
  const normalized = normalizePath(targetPath)
  return apiSend('/api/open-explorer', post(isFolder
    ? { folderPath: normalized, fileName: '' }
    : { folderPath: normalized.split('/').slice(0, -1).join('/'), fileName: normalized.split('/').pop() || '' }
  ))
}

export function deleteFileOrFolder(filePath: string, isDirectory: boolean): Promise<boolean> {
  return apiSend(
    isDirectory ? '/api/delete-folder' : '/api/delete-media',
    post(isDirectory ? { folderPath: filePath } : { filePath }),
  )
}

export function scanFiles(): Promise<ScanResult> {
  return apiPost('/api/scan', undefined, { success: false, added: 0, removed: 0, updated: 0, total: 0 })
}

// ============ 标签（按媒体类型拆分） ============

export async function fetchTags(type: TagType): Promise<TagInfo[]> {
  const data = await apiGet<{ tags?: TagInfo[] }>(`/api/tags?type=${type}`, {})
  return data.tags || []
}

// 精确改名，不影响 "from-xxx" 子标签；只影响 type 对应类型
export function renameTagByName(from: string, to: string, type: TagType): Promise<boolean> {
  return apiSend('/api/tags/rename', post({ from, to, type }))
}

export function deleteTagByName(tagName: string, type: TagType): Promise<boolean> {
  return apiSend(`/api/tags/${encodeURIComponent(tagName)}?type=${type}`, { method: 'DELETE' })
}

// ============ 视频标签 ============

export async function fetchVideoTags(videoPath: string): Promise<string[]> {
  const data = await apiGet<{ tags?: string[] }>(`/api/videos/${encodeURIComponent(videoPath)}/tags`, {})
  return data.tags || []
}

export function addTagToVideo(videoPath: string, tag: string): Promise<boolean> {
  return apiSend(`/api/videos/${encodeURIComponent(videoPath)}/tags/${encodeURIComponent(tag)}`, { method: 'POST' })
}

export function removeTagFromVideo(videoPath: string, tag: string): Promise<boolean> {
  return apiSend(`/api/videos/${encodeURIComponent(videoPath)}/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' })
}

// ============ 图片文件夹标签 ============

export async function fetchImageFolderTags(dirPath: string): Promise<string[]> {
  const data = await apiGet<{ tags?: string[] }>(`/api/image-folders/${encodeURIComponent(dirPath)}/tags`, {})
  return data.tags || []
}

export function addTagToImageFolder(dirPath: string, tag: string): Promise<boolean> {
  return apiSend(`/api/image-folders/${encodeURIComponent(dirPath)}/tags/${encodeURIComponent(tag)}`, { method: 'POST' })
}

export function removeTagFromImageFolder(dirPath: string, tag: string): Promise<boolean> {
  return apiSend(`/api/image-folders/${encodeURIComponent(dirPath)}/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' })
}
