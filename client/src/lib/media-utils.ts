// 媒体相关的纯工具函数：路径、hash、格式化、URL 生成
import { API_BASE } from '../config'
import normalizePath from 'normalize-path'

// 文件路径 → 文件名（含扩展名）
export function getFileName(path: string): string {
  const parts = normalizePath(path).split('/')
  return parts[parts.length - 1] || 'Unknown'
}

// 文件路径 → 去掉扩展名的文件名（用作标题）
export function getNameWithoutExt(path: string): string {
  const name = getFileName(path)
  const lastDot = name.lastIndexOf('.')
  return lastDot > 0 ? name.substring(0, lastDot) : name
}

// 稳定 hash：同一路径 + mtime 永远得到同一个值，用作缩略图缓存 key / 视频 id
export function stableHash(key: string): number {
  return Math.abs(key.split('').reduce((a, b) => ((a << 5) - a + b.charCodeAt(0)) | 0, 0))
}

// 搜索词归一化：去首尾空白/引号、全角空格转半角、反斜杠转斜杠（Windows 路径可直接粘贴搜索）、统一小写
export function normalizeSearchQuery(raw: string): string {
  return raw
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\u3000/g, ' ')
    .replace(/\\/g, '/')
    .toLowerCase()
}

// 相对时间：刚刚 / N分钟前 / N小时前 / N天前 ...
export function formatRelativeTime(date: Date): string {
  const diff = Date.now() - date.getTime()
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

// 秒 → m:ss 或 h:mm:ss
export function formatDuration(seconds: number): string {
  if (!seconds || !isFinite(seconds) || seconds <= 0) return '--:--'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  return `${m}:${s.toString().padStart(2, '0')}`
}

// 文件路径 → 所在目录
export function getDirPath(path: string): string {
  const parts = normalizePath(path).split('/')
  parts.pop()
  return parts.join('/')
}

// 后端返回的相对 URL 补全为绝对地址
export function toAbsoluteApiUrl(url: string): string {
  if (url.startsWith('http')) return url
  return `${API_BASE}${url}`
}

// 网格卡片缩略图。size=400：卡片尺寸；服务端按「路径+宽度」缓存缩略图。
// v=mtime 仅用于文件变更后刷新浏览器缓存
export function getThumbnailUrl(file: { path: string; mtime?: number }): string {
  const v = file.mtime ? `&v=${file.mtime}` : ''
  return `${API_BASE}/api/thumbnail?path=${encodeURIComponent(file.path)}&size=400${v}`
}

/**
 * 压缩预览图 URL：lightbox 默认显示它，按 C 切到原图。
 * size=1600：inside 拟合保持比例、jpeg q85，原图小于该尺寸时不放大（等同原图重压缩）
 */
export function getCompressedImageUrl(file: { path: string; mtime?: number; url?: string }, size = 1600): string {
  if (file.path) {
    const v = file.mtime ? `&v=${file.mtime}` : ''
    return `${API_BASE}/api/thumbnail?path=${encodeURIComponent(file.path)}&size=${size}${v}`
  }
  if (file.url) return toAbsoluteApiUrl(file.url)
  return ''
}

// 视频流地址：优先后端返回的 URL，否则回退到 /api/stream
export function getStreamUrl(file: { path: string; url?: string }): string {
  if (file.url) {
    if (file.url.startsWith('http')) return file.url
    if (file.url.startsWith('/')) return toAbsoluteApiUrl(file.url)
  }
  return `${API_BASE}/api/stream?path=${encodeURIComponent(file.path)}`
}

// 转码流地址：t 为起始秒（ffmpeg 边转边播，用于浏览器不能直解的视频）
export function getTranscodeUrl(path: string, t: number): string {
  return `${API_BASE}/api/stream/transcode?path=${encodeURIComponent(path)}&t=${Math.floor(t)}`
}
