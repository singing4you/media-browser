// UI 映射层：后端 MediaFile → 界面使用的 VideoItem / ImageItem
import type { MediaFile } from '../api/types'
import { stableHash, formatDuration, formatRelativeTime, getNameWithoutExt, getThumbnailUrl, toAbsoluteApiUrl } from './media-utils'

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
  // 缩略图缓存是否已生成；false 时 thumbnail 为 null，主页刷新补扫生成后再显示
  hasThumbnail: boolean
  // 收藏：favoritedAt 为收藏时间（秒级时间戳，0 = 未收藏）
  isFavorite: boolean
  favoritedAt: number
  // JAV 元数据：番号从文件名识别，其余来自后台抓取缓存（未识别 / 未抓取时为空值）
  javCode: string
  javTitle: string
  javActors: string[]
  javStudio: string
  javSeries: string
  javCoverUrl: string
  // 发行时间（秒级时间戳，0 = 未知）
  javReleaseUnix: number
  // 抓取状态：pending / ok / failed / skipped；未识别番号时为空字符串
  javStatus: string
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
  // 封面缓存还没生成时不渲染图片（卡片显示标题占位），由主页刷新时的补扫统一生成
  const hasThumbnail = file.hasThumbnail !== false

  // 数据库没有缩略图时，按路径动态生成缩略图 URL
  const thumbnail = hasThumbnail
    ? (file.thumbnail ? toAbsoluteApiUrl(file.thumbnail) : getThumbnailUrl(file))
    : null

  const url = file.url ? toAbsoluteApiUrl(file.url) : ''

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
    hasThumbnail,
    isFavorite: file.isFavorite === true,
    favoritedAt: file.favoritedAt || 0,
    javCode: file.javCode || '',
    javTitle: file.javTitle || '',
    javActors: file.javActors || [],
    javStudio: file.javStudio || '',
    javSeries: file.javSeries || '',
    javCoverUrl: file.javCoverUrl || '',
    javReleaseUnix: file.javReleaseUnix || 0,
    javStatus: file.javStatus || '',
  }
}

export function mapFileToImageItem(file: MediaFile, index: number): ImageItem {
  const url = file.url ? toAbsoluteApiUrl(file.url) : ''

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
