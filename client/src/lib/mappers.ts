// UI 映射层：后端 MediaFile → 界面使用的 VideoItem / ImageItem
import { API_BASE } from '../config'
import type { MediaFile } from '../api/types'
import { stableHash, formatDuration, formatRelativeTime, getNameWithoutExt, getThumbnailUrl } from './media-utils'

export interface VideoItem {
  id: string
  title: string
  uploadDate: string
  duration: string
  durationSeconds: number
  tags: string[]
  path: string
  url: string
  size: number
  mtime: number
  thumbnail?: string | null
  metadataLoaded?: boolean
}

export interface ImageItem {
  id: string
  title: string
  uploadDate: string
  tags: string[]
  path: string
  url: string
  size: number
  mtime: number
}

export function mapFileToVideoItem(file: MediaFile): VideoItem {
  // 路径 + mtime 生成稳定 id（路由 /watch/:id 使用）
  const id = `v${stableHash(`${file.path}-${file.mtime || Date.now()}`)}`
  const hasMetadata = (file.duration || 0) > 0

  // 数据库没有缩略图时，按路径动态生成缩略图 URL
  const thumbnail = file.thumbnail
    ? (file.thumbnail.startsWith('http') ? file.thumbnail : `${API_BASE}${file.thumbnail}`)
    : getThumbnailUrl(file)

  const url = file.url?.startsWith('/') ? `${API_BASE}${file.url}` : (file.url || '')

  return {
    id,
    title: getNameWithoutExt(file.path),
    uploadDate: formatRelativeTime(new Date(file.mtime || Date.now())),
    duration: hasMetadata ? formatDuration(file.duration!) : '--:--',
    durationSeconds: file.duration || 0,
    tags: file.tags || [],
    path: file.path,
    url,
    size: file.size,
    mtime: file.mtime || Date.now(),
    thumbnail,
    metadataLoaded: hasMetadata,
  }
}

export function mapFileToImageItem(file: MediaFile, index: number): ImageItem {
  const url = file.url?.startsWith('/') ? `${API_BASE}${file.url}` : (file.url || '')

  return {
    id: `img${index}`,
    title: getNameWithoutExt(file.path),
    uploadDate: formatRelativeTime(new Date(file.mtime || Date.now())),
    tags: file.tags || [],
    path: file.path,
    url,
    size: file.size,
    mtime: file.mtime || Date.now(),
  }
}
