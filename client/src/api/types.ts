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
  // 缩略图缓存是否已生成（视频）：false 时前端先显示标题占位，等补扫生成后再显示
  hasThumbnail?: boolean
  tags?: string[]
  kind?: 'video' | 'image'
  // 收藏（视频列表用）：后端列表项一定带，旧接口可缺省
  isFavorite?: boolean
  favoritedAt?: number
  // JAV 元数据：番号从文件名识别，其余来自后台抓取缓存（未识别 / 未抓取时为空）
  javCode?: string
  javTitle?: string
  javActors?: string[]
  javStudio?: string
  javSeries?: string
  javCoverUrl?: string
  // 发行时间（秒级时间戳）
  javReleaseUnix?: number
  // 抓取状态：pending / ok / failed / skipped；未识别番号时为空
  javStatus?: string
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
  // 收藏（图片按文件夹收藏，与标签同粒度）；后端列表一定返回
  isFavorite: boolean
  favoritedAt: number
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

// 运行时设置（设置面板）：transcodeCacheDir 为自定义目录（空 = 默认），effective 为实际生效目录
export interface AppSettings {
  transcodeCacheEnabled: boolean
  transcodeCacheDir: string
  savePlaybackProgress: boolean
  autoTranscode: boolean
  // LLM 自动打标签：API Key 只保存在服务端，前端只知道是否已配置（不会下发明文）
  llmBaseUrl: string
  llmModel: string
  llmApiKeySet: boolean
  // JAV 元数据：扫描后是否自动后台抓取，以及抓取间隔（秒，2-60）
  javAutoScrape: boolean
  javScrapeInterval: number
  effectiveTranscodeCacheDir: string
  // 扫描根目录（只读）：来自启动时读取的 .env 的 MEDIA_PATHS，改了要重启后端
  mediaPaths: string[]
  cache: {
    totalBytes: number
    fileCount: number
  }
}

export interface VideoProgressResponse {
  path: string
  position: number
  duration: number
  hasProgress: boolean
}

export interface ClearCacheResult {
  success: boolean
  removedBytes: number
  removedCount: number
  cache: { totalBytes: number; fileCount: number }
}

// ============ 批量标签 / AI 自动打标签 ============

// 批量加标签：每个条目（视频 / 图片文件夹）各自一组要追加的标签
export interface BatchTagAssignment {
  path: string
  tags: string[]
}

// AI 自动打标签的目标类型：video = 视频文件，image = 图片文件夹
export type AutoTagTarget = 'video' | 'image'

// LLM 为单个视频给出的建议
export interface AutoTagSuggestion {
  path: string
  tags: string[]
  reason?: string
}

export interface AutoTagSuggestResponse {
  success: boolean
  results: AutoTagSuggestion[]
  // 被跳过的非法路径（不在媒体目录 / 不在库中）
  errors?: { path: string; error: string }[]
  usage?: { promptTokens: number; completionTokens: number }
}

export interface LlmTestResult {
  success: boolean
  model?: string
  latencyMs?: number
  error?: string
}

// ============ JAV 元数据 ============

// 单个番号的抓取结果（GET /api/jav/info 的 jav 字段；未抓取过时为 null）
export interface JavInfo {
  code: string
  title: string
  zhTitle: string
  studio: string
  series: string
  // 发行时间（秒级时间戳）
  releaseUnix: number
  durationMin: number
  actors: string[]
  tags: string[]
  sampleImages: { thumbnail_url: string; detail_url: string }[]
  coverUrl: string
  isUncensored: boolean
  provider: string
  status: 'pending' | 'ok' | 'failed' | 'skipped' | string
  attempts: number
  error: string
  scrapedAt: number
  updatedAt: number
}

// 抓取队列 / 统计状态（GET /api/jav/status）
export interface JavStatus {
  success: boolean
  // 抓取器（server/bin/javprovider.exe）是否已构建可用
  helperAvailable: boolean
  // 是否开启「扫描后自动抓取」
  enabled: boolean
  // 抓取间隔（秒）
  interval: number
  running: boolean
  currentCode: string | null
  processed: number
  succeeded: number
  failed: number
  lastError: string
  // 最近一次成功抓取时间（毫秒时间戳；0 = 还没有成功过）
  lastOkAt: number
  counts: {
    codes: number
    pending: number
    ok: number
    failed: number
    skipped: number
    totalVideos: number
    videosWithCode: number
    videosWithoutCode: number
  }
}

// 单个视频的 JAV 元数据（GET /api/jav/info）
export interface JavInfoResponse {
  success: boolean
  path: string
  name: string
  // 从文件名识别出的番号（空字符串 = 未识别）
  code: string
  jav: JavInfo | null
}
