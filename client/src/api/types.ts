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
  effectiveTranscodeCacheDir: string
  // 扫描根目录（只读）：来自启动时读取的 .env 的 MEDIA_PATHS，改了要重启后端
  mediaPaths: string[]
  // 资源爬取：源站地址（站点换域名/镜像时可在资源页随时改）
  // 可选：播放页等处的兜底设置对象没有这两个字段，读取时按未配置处理
  crawlSourceUrl?: string
  // 资源爬取：额外允许代理的封面图域名（逗号分隔，通常留空自动发现即可）
  crawlCoverHosts?: string
  // 资源爬取：网络代理。auto = 自动（HTTPS_PROXY → Windows 系统代理）、direct = 直连、其他 = 指定 HTTP 代理
  crawlProxyUrl?: string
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

// 内置 JavBoss 运行时（javboss-runtime/）的状态
export interface JavBossRuntimeStatus {
  success?: boolean
  running: boolean
  url: string
  runtimeDir: string
  exePath: string
  exeExists: boolean
  autoStart: boolean
  spawnedByUs: boolean
  pid: number | null
}

// ============ 资源爬取（麻豆区磁力链接） ============

// 角色 = 站点上的一个女优标签（按作品数倒序取热门）
export interface CrawlRole {
  id: number
  name: string
  count: number
  url: string
}

// 当前生效的代理（auto 模式会解析环境变量 / Windows 系统代理）
export interface CrawlProxyStatus {
  mode: 'auto' | 'custom' | 'direct'
  source: 'env' | 'system' | 'setting' | 'direct'
  url: string
  active: boolean
}

export interface CrawlRolesResponse {
  success: boolean
  roles: CrawlRole[]
  // 当前配置的源站地址（设置里可随时替换）
  sourceUrl: string
  // 当前生效的网络代理
  proxy?: CrawlProxyStatus
  // 已加载的角色数 / 站点角色总数 / 是否只加载了热门部分
  total: number
  siteTotal: number
  truncated: boolean
  // 只拿到第 1 页（前端应继续调 /api/crawl/roles/more 补齐）
  hasMore: boolean
  // 缓存已过期：先展示旧数据，后端在后台刷新
  stale: boolean
  fetchedAt: number
  // 有分页请求失败时为 true（列表可能不全，可点刷新重试）
  partial: boolean
  error?: string
}

export interface CrawlMagnet {
  url: string
  infoHash: string
  label: string
}

export interface CrawlVideo {
  id: number
  title: string
  date: string
  link: string
  cover: string
  category: string
  models: string[]
  magnets: CrawlMagnet[]
}

// 片名搜索的结果：作品 + 所属角色（点角色可以跳回该角色的全部作品）
export interface CrawlSearchRoleRef {
  id: number
  name: string
  url?: string
}

export interface CrawlSearchItem extends CrawlVideo {
  role?: CrawlSearchRoleRef
}

// 全部已抓取作品（资源页落地页：本地筛选 / 搜索）
export interface CrawlLibraryResponse {
  success: boolean
  total: number
  items: CrawlSearchItem[]
}

export type CrawlJobStatus = 'running' | 'done' | 'error'

export interface CrawlJob {
  id: string
  tagId: number
  name: string
  status: CrawlJobStatus
  // connecting = 还在等源站第一页；fetching = 已有结果在陆续返回
  phase: 'connecting' | 'fetching' | 'done'
  startedAt: number
  total: number
  done: number
  error: string | null
  cached: boolean
  fetchedAt: number
  // 抓取完成后后台缓存封面的进度（源站图片以后失效也能显示）
  coverCaching: boolean
  coverDone: number
  coverTotal: number
  // 增量结果：只有前端还没拿到的部分（offset 之后）
  videos: CrawlVideo[]
}

// 源站连通性探测结果（源站设置里「测试连接」用）
export interface CrawlSourceProbe {
  success: boolean
  sourceUrl: string
  siteTotal: number
  sample: CrawlRole[]
  latencyMs: number
}

// 批量爬取（一键爬取全部角色）的状态
export interface CrawlBulkStatus {
  status: 'idle' | 'running' | 'done' | 'stopped' | 'error'
  total: number
  done: number
  skipped: number
  videos: number
  magnets: number
  errors: { role: string; error: string }[]
  errorCount?: number
  current: { id: number; name: string; done: number; total: number } | null
  startedAt: number
  elapsedMs: number
  etaMs: number
  error?: string
  lastExport: { roles: number; videos: number; magnets: number; bytes: number; exportedAt: number } | null
}

// ============ JAV 资源库（本地保存的番号与链接）============

export interface JavLink {
  type: 'magnet' | 'ed2k'
  url: string
  // 磁力：40 位大写十六进制 BTIH；ed2k：32 位小写哈希（没有则为空）
  infoHash: string
  label: string
  // 字节数（磁力取 xl，ed2k 取链接里的 size），未知为 0
  size: number
}

export interface JavLibraryItem {
  // 库内主键：番号（没有番号时是来源页面地址）
  key: string
  code: string
  title: string
  cover: string
  actors: string[]
  date: string
  source: string
  links: JavLink[]
  addedAt: number
  updatedAt: number
}

export interface JavLibraryResponse {
  success: boolean
  items: JavLibraryItem[]
  // 库内作品数 / 链接数（不受 q 过滤影响）
  total: number
  links: number
}

export interface JavImportResult {
  success: boolean
  // 本次新增 / 合并到的作品数，addedLinks = 本次新增的链接数
  imported: number
  updated: number
  addedLinks: number
  skipped: number
  total: number
  links: number
  error?: string
}

// 一键采集（界面触发 scripts/jav-collect.mjs 的浏览器自动化）的进度
export interface JavCollectStatus {
  running: boolean
  pid: number
  // 本轮要采 / 已采成功的女优数（来自日志进度行）
  total: number
  done: number
  // 最近采完的女优
  current: string
  etaMinutes: number
  // 断点状态里累计已采的女优数
  collected: number
  lastLine: string
  lastError: string
  finished: boolean
}

// ============ 麻豆削刮（本地视频 ↔ 资源站作品 / 模特）============

export interface MadouModel {
  role: string
  works: number
  cover: string
  actors: string[]
  categories: string[]
  latest: string
  localCount: number
}

export interface MadouWork extends CrawlVideo {
  role?: string
  roleId?: number | null
  local: { path: string; name: string; model: string }[]
}

export interface MadouMatchItem {
  path: string
  name: string
  size: number
  score: number
  matched: boolean
  model: string
  work: MadouWork | null
}

export interface MadouModelsResponse {
  success: boolean
  models: MadouModel[]
  total: number
}

export interface MadouWorksResponse {
  success: boolean
  works: MadouWork[]
  total: number
}

export interface MadouMatchesResponse {
  success: boolean
  items: MadouMatchItem[]
  total: number
  stats: { videos: number; matched: number; unmatched: number }
  updatedAt: number
}

export interface MadouScanResult {
  success: boolean
  videos: number
  matched: number
  unmatched: number
}