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
  AppSettings,
  ClearCacheResult,
  VideoProgressResponse,
  BatchTagAssignment,
  AutoTagSuggestResponse,
  AutoTagTarget,
  LlmTestResult,
  JavStatus,
  JavInfoResponse,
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

// ============ 视频流 ============

// 编码探测：浏览器能否直解（失败时按可直解处理，维持原样直推）
export interface StreamInfo {
  needsTranscode: boolean
  duration: number
  codec: string | null
  // 是否已有落盘转码缓存（命中后重播 / seek 直接读盘）
  transcodeCached: boolean
}

// 会话级缓存：悬停预热后点击全屏立即命中，避免 VideoPlayer 先按直解加载再换转码流的二次加载
const streamInfoCache = new Map<string, Promise<StreamInfo>>()

export function getStreamInfo(path: string): Promise<StreamInfo> {
  let p = streamInfoCache.get(path)
  if (!p) {
    p = apiGet(`/api/stream/info?path=${encodeURIComponent(path)}`, { needsTranscode: false, duration: 0, codec: null, transcodeCached: false })
    streamInfoCache.set(path, p)
  }
  return p
}

// ============ 运行时设置（设置面板） ============

export function fetchSettings(): Promise<AppSettings | null> {
  return apiGet<AppSettings | null>('/api/settings', null)
}

// 更新设置；服务端校验失败时抛错（带服务端返回的错误信息），由调用方展示
// llmApiKey：字段省略 = 保持原 Key；传 '' = 清除
export async function updateSettings(patch: Partial<Pick<AppSettings, 'transcodeCacheEnabled' | 'transcodeCacheDir' | 'savePlaybackProgress' | 'autoTranscode' | 'llmBaseUrl' | 'llmModel' | 'javAutoScrape' | 'javScrapeInterval'>> & { llmApiKey?: string }): Promise<AppSettings> {
  const res = await fetch(`${API_BASE}/api/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as AppSettings
}

export function clearTranscodeCache(): Promise<ClearCacheResult | null> {
  return apiPost<ClearCacheResult | null>('/api/transcode-cache/clear', undefined, null)
}

// 读取/保存播放进度
export function fetchVideoProgress(path: string): Promise<VideoProgressResponse | null> {
  return apiGet<VideoProgressResponse | null>(`/api/videos/progress?path=${encodeURIComponent(path)}`, null)
}

export async function saveVideoProgress(path: string, position: number): Promise<boolean> {
  return apiSend('/api/videos/progress', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path, position: Math.floor(position) }),
  })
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

// ============ 收藏（视频 / 图片文件夹） ============

// 批量设置收藏状态（单条也走同一接口）；成功返回 true，失败记日志返回 false
export function setVideosFavorite(paths: string[], favorite: boolean): Promise<boolean> {
  return apiSend('/api/videos/favorite', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths, favorite }),
  })
}

export function setImageFoldersFavorite(paths: string[], favorite: boolean): Promise<boolean> {
  return apiSend('/api/image-folders/favorite', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths, favorite }),
  })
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

// ============ 批量标签 ============

// 批量给多个视频追加标签（每个视频各自一组，服务端单个事务内完成）
export function addVideoTagsBatch(assignments: BatchTagAssignment[]): Promise<boolean> {
  return apiSend('/api/videos/tags/batch-add', post({ assignments }))
}

// 批量给多个图片文件夹追加标签（同上，落 image_folders 表，与视频标签互相独立）
export function addImageFolderTagsBatch(assignments: BatchTagAssignment[]): Promise<boolean> {
  return apiSend('/api/image-folders/tags/batch-add', post({ assignments }))
}

// ============ AI 自动打标签 ============

// 让服务端 LLM 为一组视频 / 图片文件夹推荐标签（候选标签由前端传入）。
// 未配置 LLM / 请求失败时需要把服务端错误文案展示给用户，因此这里不用 apiPost 的静默 fallback，直接抛错
export async function suggestAutoTags(
  type: AutoTagTarget,
  paths: string[],
  tags: string[],
  allowNewTags: boolean,
  signal?: AbortSignal,
): Promise<AutoTagSuggestResponse> {
  const res = await fetch(`${API_BASE}/api/auto-tag/suggest`, {
    ...post({ type, paths, tags, allowNewTags }),
    signal,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data as AutoTagSuggestResponse
}

// 测试 LLM 配置连通性：网络层失败也返回 { success:false, error }，由界面展示
export async function testLlmConnection(): Promise<LlmTestResult> {
  try {
    const res = await fetch(`${API_BASE}/api/auto-tag/test`, post({}))
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.success === false) {
      return { success: false, error: data.error || `HTTP ${res.status}` }
    }
    return { success: true, model: data.model, latencyMs: data.latencyMs }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : '网络错误' }
  }
}

// ============ JAV 元数据 ============

// 抓取队列 / 统计状态；后端不可用时返回 null（界面显示读取失败）
export function fetchJavStatus(): Promise<JavStatus | null> {
  return apiGet<JavStatus | null>('/api/jav/status', null)
}

// 立即识别文件名里的番号并重新排队（扫描后后端也会自动做一次）
export function triggerJavScan(): Promise<{ success: boolean; status?: JavStatus } | null> {
  return apiPost<{ success: boolean; status?: JavStatus } | null>('/api/jav/scan', undefined, null)
}

// 重置所有失败番号并重新排队
export function retryJavFailed(): Promise<{ success: boolean; retried?: number; status?: JavStatus } | null> {
  return apiPost<{ success: boolean; retried?: number; status?: JavStatus } | null>('/api/jav/retry', undefined, null)
}

// 单个视频的 JAV 元数据（右键「JAV 信息」弹窗）；未识别番号时 code 为空、jav 为 null
export function fetchJavInfo(path: string): Promise<JavInfoResponse | null> {
  return apiGet<JavInfoResponse | null>(`/api/jav/info?path=${encodeURIComponent(path)}`, null)
}

// 重新抓取某个视频的番号（未识别出番号时后端 success=true 但 queued=false，这里按失败处理）
export function rescrapeJav(path: string): Promise<boolean> {
  return apiSend('/api/jav/rescrape', post({ path }))
}
