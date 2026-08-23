// 后端 API 的请求/响应类型

export interface MediaFile {
  path: string
  url: string
  size: number
  mtime?: number
  duration?: number
  width?: number
  height?: number
  thumbnail?: string | null
  tags?: string[]
  kind?: 'video' | 'image'
}

export interface VideoListResponse {
  files: MediaFile[]
  total: number
}

export interface VideoMetadata {
  duration: number
  width: number
  height: number
  thumbnail?: string | null
}

export interface TagInfo {
  name: string
  count: number
}

// 标签按媒体类型拆分：video ↔ 视频标签，image ↔ 图片文件夹标签
export type TagType = 'video' | 'image'

export interface ImageFolderInfo {
  path: string
  name: string
  count: number
  thumbnail: string | null
  tags: string[]
}

export interface VideoFolderCount {
  folder: string
  count: number
}

export interface VideoFoldersSummaryResponse {
  folders: VideoFolderCount[]
  totalFolders: number
  totalVideos: number
}

export interface ScanResult {
  success: boolean
  added: number
  removed: number
  updated: number
  total: number
}
