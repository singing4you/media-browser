// Media Adapter - Bridge Express API to YouTube-style UI
// Maps backend file objects to VideoItem/ImageItem interface

import { API_BASE } from '../config'

// ============ Types ============
export interface MediaFile {
  path: string
  url: string
  size: number
  mtime?: number
  duration?: number
  width?: number
  height?: number
  thumbnail?: string | null
  previewFrames?: string | null
  tags?: string[]
  kind?: 'video' | 'image'
}

export interface VideoItem {
  id: string
  title: string
  channel: string
  channelInitial: string
  channelColor: string
  uploadDate: string
  duration: string
  durationSeconds: number
  aspectRatio: number
  thumbnailGradient: string
  thumbnailPattern: string
  description: string
  tags: string[]
  // Internal fields from API
  path: string
  url: string
  size: number
  mtime: number
  // Lazy-loaded metadata
  thumbnail?: string | null
  previewFrames?: string | null
  metadataLoaded?: boolean
}

export interface ImageItem {
  id: string
  title: string
  author: string
  authorInitial: string
  authorColor: string
  uploadDate: string
  aspectRatio: number
  thumbnailGradient: string
  tags: string[]
  // Internal fields from API
  path: string
  url: string
  size: number
  mtime: number
}

export interface TagInfo {
  name: string
  count: number
}

// ============ Gradient Presets ============
const gradients = [
  'from-red-950 via-rose-900 to-pink-950',
  'from-orange-950 via-amber-900 to-yellow-950',
  'from-emerald-950 via-teal-900 to-cyan-950',
  'from-blue-950 via-indigo-900 to-violet-950',
  'from-purple-950 via-fuchsia-900 to-pink-950',
  'from-slate-900 via-gray-800 to-zinc-900',
  'from-cyan-950 via-sky-900 to-blue-950',
  'from-amber-950 via-orange-900 to-red-950',
  'from-rose-950 via-red-900 to-orange-950',
  'from-teal-950 via-emerald-900 to-green-950',
  'from-indigo-950 via-blue-900 to-cyan-950',
  'from-pink-950 via-fuchsia-900 to-violet-950',
  'from-violet-950 via-purple-900 to-indigo-950',
  'from-sky-950 via-blue-950 to-indigo-950',
  'from-stone-900 via-neutral-800 to-zinc-900',
]

const patterns = [
  'radial-gradient(circle at 30% 40%, rgba(255,255,255,0.06) 0%, transparent 60%)',
  'radial-gradient(ellipse at 70% 30%, rgba(255,255,255,0.08) 0%, transparent 50%)',
  'radial-gradient(circle at 50% 70%, rgba(255,255,255,0.05) 0%, transparent 55%)',
  'radial-gradient(ellipse at 20% 80%, rgba(255,255,255,0.07) 0%, transparent 45%)',
  'radial-gradient(circle at 80% 60%, rgba(255,255,255,0.06) 0%, transparent 50%)',
]

const channelColors = [
  'from-red-500 to-pink-600',
  'from-blue-500 to-cyan-600',
  'from-green-500 to-emerald-600',
  'from-purple-500 to-violet-600',
  'from-amber-500 to-orange-600',
  'from-teal-500 to-cyan-600',
  'from-rose-500 to-pink-600',
  'from-indigo-500 to-blue-600',
  'from-lime-500 to-green-600',
  'from-fuchsia-500 to-purple-600',
]

// ============ Helpers ============
function getFileName(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || 'Unknown'
}

function getNameWithoutExt(path: string): string {
  const name = getFileName(path)
  const lastDot = name.lastIndexOf('.')
  return lastDot > 0 ? name.substring(0, lastDot) : name
}

function formatTime(date: Date): string {
  const now = new Date()
  const diff = now.getTime() - date.getTime()
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)
  const weeks = Math.floor(days / 7)
  const months = Math.floor(days / 30)
  const years = Math.floor(days / 365)

  if (seconds < 60) return '刚刚'
  if (minutes < 60) return `${minutes}分钟前`
  if (hours < 24) return `${hours}小时前`
  if (days < 7) return `${days}天前`
  if (weeks < 4) return `${weeks}周前`
  if (months < 12) return `${months}个月前`
  return `${years}年前`
}

function getThumbnailUrl(file: MediaFile | VideoItem): string {
  if ('path' in file && 'mtime' in file) {
    const hash = `${file.path}-${file.mtime || Date.now()}`.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)
    const encodedPath = encodeURIComponent(file.path)
    // size=400：网格卡片尺寸；服务端按宽度缓存（小图不放大，仅重压缩）
    return `${API_BASE}/api/thumbnail/${Math.abs(hash)}?path=${encodedPath}&size=400`
  }
  return ''
}

/**
 * Returns a compressed/preview thumbnail URL for images.
 * Used in lightbox for fast initial display, then replaced with full-resolution.
 * size=1600：inside 拟合保持比例、jpeg q85，原图小于该尺寸时不放大（等同原图重压缩）
 */
export function getCompressedImageUrl(file: MediaFile | ImageItem | VideoItem, size = 1600): string {
  if ('path' in file && 'mtime' in file) {
    const hash = `${file.path}-${file.mtime || Date.now()}`.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)
    const encodedPath = encodeURIComponent(file.path)
    return `${API_BASE}/api/thumbnail/${Math.abs(hash)}?path=${encodedPath}&size=${size}`
  }
  if ('url' in file && file.url) {
    if (file.url.startsWith('http')) return file.url
    return `${window.location.origin}${file.url}`
  }
  return ''
}

export function getStreamUrl(file: MediaFile | VideoItem): string {
  // 使用后端返回的 URL
  if ('url' in file && file.url) {
    // 如果 URL 已经是完整路径（http:// 或 https:// 开头），直接返回
    if (file.url.startsWith('http://') || file.url.startsWith('https://')) {
      return file.url
    }

    // 如果是相对路径（/api/ 开头），添加当前主机名和端口
    if (file.url.startsWith('/')) {
      const protocol = window.location.protocol
      const hostname = window.location.hostname
      const port = window.location.port ? `:${window.location.port}` : ''
      return `${protocol}//${hostname}${port}${file.url}`
    }
  }

  // 回退到流 API
  if ('path' in file) {
    return `${API_BASE}/api/stream?path=${encodeURIComponent(file.path)}`
  }

  return ''
}

// ============ API Functions ============
interface ApiResponse {
  files: MediaFile[]
  total: number
}

const EMPTY_PAGE: ApiResponse = { files: [], total: 0 }

export interface VideoMetadata {
  duration: number
  width: number
  height: number
  thumbnail?: string | null
  previewFrames?: string | null
}

export function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '--:--'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  return `${m}:${s.toString().padStart(2, '0')}`
}

export async function fetchVideoMetadataBatch(paths: string[]): Promise<Record<string, VideoMetadata>> {
  try {
    const res = await fetch(`${API_BASE}/api/video-metadata/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths }),
    })
    if (!res.ok) return {}
    return await res.json()
  } catch (error) {
    return {}
  }
}

// 视频列表（后端全量返回）
export async function fetchVideosDb(): Promise<ApiResponse> {
  try {
    const res = await fetch(`${API_BASE}/api/videos`)
    if (!res.ok) throw new Error('Failed to fetch videos')
    return await res.json()
  } catch (error) {
    console.error('fetchVideosDb error:', error)
    return EMPTY_PAGE
  }
}

// 图片列表（后端全量返回）
export async function fetchImages(): Promise<ApiResponse> {
  try {
    const res = await fetch(`${API_BASE}/api/images`)
    if (!res.ok) throw new Error('Failed to fetch images')
    return await res.json()
  } catch (error) {
    console.error('fetchImages error:', error)
    return EMPTY_PAGE
  }
}

export async function searchMediaFiles(query: string): Promise<MediaFile[]> {
  if (!query.trim()) return []
  try {
    const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(query)}`)
    if (!res.ok) throw new Error('Failed to search media')
    const data = await res.json()
    return data.files || []
  } catch (error) {
    console.error('searchMediaFiles error:', error)
    return []
  }
}

export interface ImageFolderInfo {
  path: string
  name: string
  count: number
  thumbnail: string | null
  tags: string[]
}

export async function fetchImageFolders(): Promise<ImageFolderInfo[]> {
  try {
    const res = await fetch(`${API_BASE}/api/image-folders`)
    if (!res.ok) throw new Error('Failed to fetch image folders')
    const data = await res.json()
    return data.folders || []
  } catch (error) {
    console.error('fetchImageFolders error:', error)
    return []
  }
}

export async function fetchImagesByFolder(dirPath: string): Promise<MediaFile[]> {
  if (!dirPath.trim()) return []
  try {
    const res = await fetch(`${API_BASE}/api/image-folders/${encodeURIComponent(dirPath)}/images`)
    if (!res.ok) throw new Error('Failed to fetch folder images')
    const data = await res.json()
    return data.files || []
  } catch (error) {
    console.error('fetchImagesByFolder error:', error)
    return []
  }
}

export interface VideoFolderSummary {
  root: string
  totalCount: number
  folders: { folder: string; count: number; paths: string[] }[]
}

export interface VideoFoldersSummaryResponse {
  summary: VideoFolderSummary[]
  totalFolders: number
  totalVideos: number
}

export async function fetchVideoFoldersSummary(): Promise<VideoFoldersSummaryResponse> {
  try {
    const res = await fetch(`${API_BASE}/api/video-folders/summary`)
    if (!res.ok) throw new Error('Failed to fetch video folders summary')
    return await res.json()
  } catch (error) {
    console.error('fetchVideoFoldersSummary error:', error)
    return { summary: [], totalFolders: 0, totalVideos: 0 }
  }
}

export async function openExplorer(file: MediaFile): Promise<void> {
  try {
    const folder = file.path.replace(/\\/g, '/').split('/').slice(0, -1).join('/')
    const fileName = getFileName(file.path)
    await fetch(`${API_BASE}/api/open-explorer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath: folder, fileName }),
    })
  } catch (error) {
    console.error('openExplorer error:', error)
  }
}

export async function openFolderInExplorer(folderPath: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/open-explorer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folderPath, fileName: '' }),
    })
  } catch (error) {
    console.error('openFolderInExplorer error:', error)
  }
}

export async function deleteFileOrFolder(filePath: string, isDirectory: boolean): Promise<boolean> {
  try {
    const url = isDirectory
      ? `${API_BASE}/api/delete-folder`
      : `${API_BASE}/api/delete-media`
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isDirectory ? { folderPath: filePath } : { filePath }),
    })
    return res.ok
  } catch (error) {
    console.error('deleteFileOrFolder error:', error)
    return false
  }
}

// ============ Mapper Functions ============
export function mapFileToVideoItem(file: MediaFile, index: number): VideoItem {
  const name = getNameWithoutExt(file.path)

  let imageUrl = file.url || ''
  if (imageUrl.startsWith('/')) {
    imageUrl = `${API_BASE}${imageUrl}`
  }

  // 使用文件路径和修改时间生成稳定的id
  const hash = `${file.path}-${file.mtime || Date.now()}`.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0)
  const id = `v${Math.abs(hash)}`

  const hasMetadata = (file.duration || 0) > 0

  // 生成缩略图 URL
  let thumbnailUrl = null
  if (file.thumbnail) {
    thumbnailUrl = file.thumbnail.startsWith('http') ? file.thumbnail : `${API_BASE}${file.thumbnail}`
  } else {
    // 如果数据库中没有缩略图,使用 getThumbnailUrl 动态生成
    thumbnailUrl = getThumbnailUrl(file)
  }

  return {
    id,
    title: name,
    channel: '本地媒体',
    channelInitial: '本',
    channelColor: channelColors[index % channelColors.length],
    uploadDate: formatTime(new Date(file.mtime || Date.now())),
    duration: hasMetadata ? formatDuration(file.duration!) : '--:--',
    durationSeconds: file.duration || 0,
    aspectRatio: (file.width && file.height) ? file.width / file.height : 16 / 9,
    thumbnailGradient: gradients[index % gradients.length],
    thumbnailPattern: patterns[index % patterns.length],
    description: `文件路径: ${file.path}`,
    tags: file.tags || [],
    path: file.path,
    url: imageUrl,
    size: file.size,
    mtime: file.mtime || Date.now(),
    thumbnail: thumbnailUrl,
    previewFrames: file.previewFrames || null,
    metadataLoaded: hasMetadata,
  }
}

export function mapFileToImageItem(file: MediaFile, index: number): ImageItem {
  const name = getNameWithoutExt(file.path)

  let imageUrl = file.url || ''
  if (imageUrl.startsWith('/')) {
    imageUrl = `${API_BASE}${imageUrl}`
  }

  return {
    id: `img${index}`,
    title: name,
    author: '本地媒体',
    authorInitial: '本',
    authorColor: channelColors[(index + 3) % channelColors.length],
    uploadDate: formatTime(new Date(file.mtime || Date.now())),
    aspectRatio: 16 / 9,
    thumbnailGradient: gradients[(index + 7) % gradients.length],
    tags: file.tags || [],
    // Internal
    path: file.path,
    url: imageUrl,
    size: file.size,
    mtime: file.mtime || Date.now(),
  }
}

// ============ Global Tags API ============
export async function fetchTags(): Promise<TagInfo[]> {
  try {
    const res = await fetch(`${API_BASE}/api/tags`)
    if (!res.ok) throw new Error('Failed to fetch tags')
    const data = await res.json()
    return data.tags || []
  } catch (error) {
    console.error('fetchTags error:', error)
    return []
  }
}

export async function renameTagByName(from: string, to: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/tags/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to }),
    })
    return res.ok
  } catch (error) {
    console.error('renameTagByName error:', error)
    return false
  }
}

export async function deleteTagByName(tagName: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/tags/${encodeURIComponent(tagName)}`, { method: 'DELETE' })
    return res.ok
  } catch (error) {
    console.error('deleteTagByName error:', error)
    return false
  }
}

// ============ Video Tags API ============
export async function fetchVideoTags(videoPath: string): Promise<string[]> {
  try {
    const res = await fetch(`${API_BASE}/api/videos/${encodeURIComponent(videoPath)}/tags`)
    if (!res.ok) throw new Error('Failed to fetch video tags')
    const data = await res.json()
    return data.tags || []
  } catch (error) {
    console.error('fetchVideoTags error:', error)
    return []
  }
}

export async function addTagToVideo(videoPath: string, tag: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/videos/${encodeURIComponent(videoPath)}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag }),
    })
  } catch (error) {
    console.error('addTagToVideo error:', error)
  }
}

export async function removeTagFromVideo(videoPath: string, tag: string): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/videos/${encodeURIComponent(videoPath)}/tags/${encodeURIComponent(tag)}`, {
      method: 'DELETE',
    })
  } catch (error) {
    console.error('removeTagFromVideo error:', error)
  }
}

// ============ Image Folder Tags API ============
export async function fetchImageFolderTags(dirPath: string): Promise<string[]> {
  try {
    const res = await fetch(`${API_BASE}/api/image-folders/${encodeURIComponent(dirPath)}/tags`)
    if (!res.ok) throw new Error('Failed to get folder tags')
    const data = await res.json()
    return data.tags || []
  } catch (error) {
    console.error('fetchImageFolderTags error:', error)
    return []
  }
}

export async function addTagToImageFolder(dirPath: string, tag: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/image-folders/${encodeURIComponent(dirPath)}/tags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag }),
    })
    return res.ok
  } catch (error) {
    console.error('addTagToImageFolder error:', error)
    return false
  }
}

export async function removeTagFromImageFolder(dirPath: string, tag: string): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/api/image-folders/${encodeURIComponent(dirPath)}/tags/${encodeURIComponent(tag)}`, {
      method: 'DELETE',
    })
    return res.ok
  } catch (error) {
    console.error('removeTagFromImageFolder error:', error)
    return false
  }
}

// ============ Scan API ============
export interface ScanResult {
  success: boolean
  added: number
  removed: number
  updated: number
  total: number
  metadataExtracted: number
}

export interface ScanStatus {
  running: boolean
  progress: number
  currentRoot: string
  totalFiles: number
  scannedFiles: number
  added: number
  removed: number
  updated: number
  lastScanTime: number | null
  error: string | null
}

export async function fetchScanStatus(): Promise<ScanStatus> {
  try {
    const res = await fetch(`${API_BASE}/api/scan-status`)
    if (!res.ok) throw new Error('Failed to fetch scan status')
    return await res.json()
  } catch (error) {
    console.error('fetchScanStatus error:', error)
    return { running: false, progress: 100, currentRoot: '', totalFiles: 0, scannedFiles: 0, added: 0, removed: 0, updated: 0, lastScanTime: null, error: null }
  }
}

export async function scanFiles(): Promise<ScanResult> {
  try {
    const res = await fetch(`${API_BASE}/api/scan`, { method: 'POST' })
    if (!res.ok) throw new Error('Scan failed')
    return await res.json()
  } catch (error) {
    console.error('scanFiles error:', error)
    return { success: false, added: 0, removed: 0, updated: 0, total: 0, metadataExtracted: 0 }
  }
}

// Export utility
export { getThumbnailUrl, getFileName }
