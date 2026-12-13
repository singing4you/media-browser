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
  JavBossRuntimeStatus,
  CrawlRolesResponse,
  CrawlJob,
  CrawlSourceProbe,
  CrawlBulkStatus,
  CrawlLibraryResponse,
  JavLibraryResponse,
  JavImportResult,
  JavCollectStatus,
  MadouModelsResponse,
  MadouWorksResponse,
  MadouMatchesResponse,
  MadouScanResult,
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
export async function updateSettings(patch: Partial<Pick<AppSettings, 'transcodeCacheEnabled' | 'transcodeCacheDir' | 'savePlaybackProgress' | 'autoTranscode' | 'llmBaseUrl' | 'llmModel' | 'crawlSourceUrl' | 'crawlCoverHosts' | 'crawlProxyUrl'>> & { llmApiKey?: string }): Promise<AppSettings> {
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

// ============ 内置 JavBoss 运行时 ============

// 查询内置 JavBoss 是否在运行（后端健康检查）
export function fetchJavBossStatus(): Promise<JavBossRuntimeStatus | null> {
  return apiGet<JavBossRuntimeStatus | null>('/api/javboss/status', null)
}

// 手动启动内置 JavBoss（后端会等 healthz 就绪再返回，最长约 30 秒）
export function startJavBoss(): Promise<JavBossRuntimeStatus | null> {
  return apiPost<JavBossRuntimeStatus | null>('/api/javboss/start', undefined, null)
}

// ============ 资源爬取（麻豆区等资源站磁力链接） ============

// 热门角色（女优标签）列表：后端有 12 小时缓存，过期时先返回旧数据并后台刷新；
// refresh=true 强制回源站刷新。失败时抛错（页面要展示具体原因：源站连不上等）
export async function fetchCrawlRoles(refresh = false): Promise<CrawlRolesResponse> {
  const res = await fetch(`${API_BASE}/api/crawl/roles${refresh ? '?refresh=1' : ''}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as CrawlRolesResponse
}

// 补齐第 2 页起的热门角色（前端在 hasMore 时自动调用）
export async function fetchMoreCrawlRoles(): Promise<CrawlRolesResponse> {
  const res = await fetch(`${API_BASE}/api/crawl/roles/more`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
  return data as CrawlRolesResponse
}

// 启动抓取任务：按 tagId（下拉/网格里选的角色）或 name（手动输入 / 粘贴标签页地址）。
//   cacheOnly=true：只查本地缓存，没有就返回 null（不触发抓取），用于选中角色后秒出缓存
//   refresh=true：忽略缓存重新抓
// 命中缓存时直接返回 done 状态的完整结果；否则返回 running 任务，需轮询 fetchCrawlJob
export async function startCrawl(params: {
  tagId?: number
  name?: string
  refresh?: boolean
  cacheOnly?: boolean
}): Promise<CrawlJob | null> {
  const res = await fetch(`${API_BASE}/api/crawl/start`, post(params))
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return (data.job as CrawlJob | null) ?? null
}

// 轮询任务：offset = 前端已拿到的视频数，只返回增量部分。
// 任务不存在（后端重启 / 已被清理）时接口返回 404，这里统一返回 null
export async function fetchCrawlJob(jobId: string, offset: number): Promise<CrawlJob | null> {
  const start = Math.max(0, Math.floor(offset))
  const data = await apiGet<{ job?: CrawlJob } | null>(
    `/api/crawl/jobs/${encodeURIComponent(jobId)}?offset=${start}`,
    null,
  )
  return data?.job ?? null
}

// 封面统一走后端代理（站点图片有防盗链，直接引用可能 403）
export function crawlCoverUrl(url: string): string {
  return `${API_BASE}/api/crawl/cover?url=${encodeURIComponent(url)}`
}

// 连接保温：资源页打开期间每 30 秒调一次，让后端到源站的连接保持存活，
// 点「开始爬取」时不用再花几秒握手。失败不影响功能，忽略即可
export function warmCrawlSource(): void {
  void apiSend('/api/crawl/warm')
}

// 测试一个源站地址是否可用（不改配置）；失败时抛出服务端返回的原因
export async function testCrawlSource(url: string): Promise<CrawlSourceProbe> {
  const res = await fetch(`${API_BASE}/api/crawl/source/test`, post({ url }))
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data as CrawlSourceProbe
}

// 全部已抓取的作品（按发布日期倒序；资源页落地页拿去做本地筛选与搜索）
export async function fetchCrawlLibrary(): Promise<CrawlLibraryResponse> {
  const res = await fetch(`${API_BASE}/api/crawl/videos`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data as CrawlLibraryResponse
}

// ============ 一键爬取全部角色（慢速、可停止） ============

export function fetchBulkStatus(): Promise<CrawlBulkStatus | null> {
  return apiGet<CrawlBulkStatus | null>('/api/crawl/bulk/status', null)
}

export async function startBulkCrawl(refresh = false): Promise<CrawlBulkStatus> {
  const res = await fetch(`${API_BASE}/api/crawl/bulk/start`, post({ refresh }))
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data as CrawlBulkStatus
}

export function stopBulkCrawl(): Promise<CrawlBulkStatus | null> {
  return apiPost<CrawlBulkStatus | null>('/api/crawl/bulk/stop', undefined, null)
}

// 手动把已抓取的数据导出到仓库 crawl-library/
export function exportCrawlLibrary(): Promise<{ roles: number; videos: number; magnets: number; bytes: number } | null> {
  return apiPost('/api/crawl/library/export', undefined, null)
}

// ============ JAV 资源库（本地保存的番号与链接）============

// 全部作品（可带关键词）；失败抛错，页面要展示原因
export async function fetchJavLibrary(query = ''): Promise<JavLibraryResponse> {
  const res = await fetch(`${API_BASE}/api/jav/videos${query ? `?q=${encodeURIComponent(query)}` : ''}`)
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data as JavLibraryResponse
}

// 粘贴文本导入（一行一条或整段复制的内容）。用 text/plain 发送：后端对这种请求体放开到 5MB
export async function importJavText(text: string): Promise<JavImportResult> {
  const res = await fetch(`${API_BASE}/api/jav/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: text,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data as JavImportResult
}

export function deleteJavItem(key: string): Promise<boolean> {
  return apiSend(`/api/jav/videos/${encodeURIComponent(key)}`, { method: 'DELETE' })
}

export function clearJavLibrary(): Promise<boolean> {
  return apiSend('/api/jav/videos', { method: 'DELETE' })
}

// 书签脚本源码（资源页展示给用户复制成书签）
export async function fetchJavBookmarklet(): Promise<string> {
  const res = await fetch(`${API_BASE}/api/jav/bookmarklet`)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

// 一键采集：后端拉起 / 结束浏览器自动化脚本（后端自己不访问 JAV 站点）
export function fetchJavCollectStatus(): Promise<JavCollectStatus | null> {
  return apiGet<JavCollectStatus | null>('/api/jav/collect/status', null)
}

export function startJavCollect(): Promise<JavCollectStatus | null> {
  return apiPost<JavCollectStatus | null>('/api/jav/collect/start', undefined, null)
}

export function stopJavCollect(): Promise<JavCollectStatus | null> {
  return apiPost<JavCollectStatus | null>('/api/jav/collect/stop', undefined, null)
}

// ============ 麻豆削刮（本地视频 ↔ 资源站作品 / 模特）============

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`)
  return data as T
}

export function fetchMadouModels(q = ''): Promise<MadouModelsResponse> {
  return apiJson<MadouModelsResponse>(`/api/madou/models${q ? `?q=${encodeURIComponent(q)}` : ''}`)
}

export function fetchMadouWorks(role: string, q = ''): Promise<MadouWorksResponse> {
  const params = new URLSearchParams()
  if (role) params.set('role', role)
  if (q) params.set('q', q)
  const suffix = params.toString()
  return apiJson<MadouWorksResponse>(`/api/madou/works${suffix ? `?${suffix}` : ''}`)
}

export function fetchMadouMatches(filter = 'all', q = ''): Promise<MadouMatchesResponse> {
  const params = new URLSearchParams({ filter })
  if (q) params.set('q', q)
  return apiJson<MadouMatchesResponse>(`/api/madou/matches?${params.toString()}`)
}

export function scanMadou(): Promise<MadouScanResult> {
  return apiJson<MadouScanResult>('/api/madou/scan', { method: 'POST' })
}