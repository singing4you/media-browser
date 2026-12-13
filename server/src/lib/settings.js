// =============================================================================
// 运行时设置：前端设置面板可读写的配置，持久化到 data/settings.json（与数据库同目录）
// .env 仍是部署级默认；settings.json 覆盖运行时偏好，保存即生效（改配置不用重启）
// =============================================================================

import fs from 'fs'
import path from 'path'
import config from '../config.js'

const settingsPath = path.join(path.dirname(config.dbPath), 'settings.json')

const DEFAULTS = {
  // 转码完成自动保存到缓存目录，下次直接 serve 缓存文件
  transcodeCacheEnabled: true,
  // 自定义转码缓存目录；空字符串 = 用 config.transcodeCacheDir（env 或默认 data/transcode-cache）
  transcodeCacheDir: '',
  // 播放进度持久化：按视频记住上次看到哪，重启后续播
  savePlaybackProgress: true,
  // 浏览器不能直解的视频是否自动走实时转码；默认关闭，此时提示用系统默认播放器打开
  autoTranscode: false,
  // LLM 自动打标签（OpenAI 兼容 API）：根地址，代码里拼 /chat/completions
  llmBaseUrl: '',
  llmModel: '',
  // API Key 只保存在服务端（settings.json），任何接口都不下发明文，只返回是否已配置
  llmApiKey: '',
  // 资源爬取：源站地址（站点换域名/镜像时随时改，角色/结果缓存按源站分开存）
  crawlSourceUrl: 'https://madouqu4.shop',
  // 资源爬取：额外允许代理的封面图域名（逗号分隔；站点图片 CDN 换域名时可手动补）
  crawlCoverHosts: '',
  // 资源爬取：网络代理。'auto' = 自动（HTTPS_PROXY 环境变量 → Windows 系统代理），
  // 'direct' = 强制直连，其他值 = 指定 HTTP 代理地址（如 http://127.0.0.1:7890）
  crawlProxyUrl: 'auto',
  // JAV 资源库：允许用书签脚本往本机导入链接的站点来源（逗号分隔的 http(s) 源；'*' = 不限）。
  // 防止别的网站在用户浏览时偷偷往本机写数据
  javImportOrigins: 'https://ltxlib.dpdns.org',
}

// -----------------------------------------------------------------------------
// 模块内专用：加载 / 校验 / 原子落盘
// -----------------------------------------------------------------------------

// 绝对路径校验：Windows 盘符路径与 POSIX 路径都接受（服务跑在 Windows 上，前端粘贴的可能是 D:\... ）
function isAbsolutePath(p) {
  return path.win32.isAbsolute(p) || path.posix.isAbsolute(p)
}

// 非法字段直接丢弃，保证读出来的永远是合法形状
function sanitize(raw) {
  const out = { ...DEFAULTS }
  if (raw && typeof raw === 'object') {
    if (typeof raw.transcodeCacheEnabled === 'boolean') out.transcodeCacheEnabled = raw.transcodeCacheEnabled
    if (typeof raw.transcodeCacheDir === 'string') out.transcodeCacheDir = raw.transcodeCacheDir.trim()
    if (typeof raw.savePlaybackProgress === 'boolean') out.savePlaybackProgress = raw.savePlaybackProgress
    if (typeof raw.autoTranscode === 'boolean') out.autoTranscode = raw.autoTranscode
    // LLM 配置：手改 settings.json 时可能是数字/带空白等，统一 String.trim 容错
    if (raw.llmBaseUrl !== undefined) out.llmBaseUrl = String(raw.llmBaseUrl ?? '').trim()
    if (raw.llmModel !== undefined) out.llmModel = String(raw.llmModel ?? '').trim()
    if (raw.llmApiKey !== undefined) out.llmApiKey = String(raw.llmApiKey ?? '').trim()
    if (raw.crawlSourceUrl !== undefined) out.crawlSourceUrl = String(raw.crawlSourceUrl ?? '').trim()
    if (raw.crawlCoverHosts !== undefined) out.crawlCoverHosts = String(raw.crawlCoverHosts ?? '').trim()
    if (raw.crawlProxyUrl !== undefined) out.crawlProxyUrl = String(raw.crawlProxyUrl ?? '').trim() || 'auto'
    if (raw.javImportOrigins !== undefined) out.javImportOrigins = String(raw.javImportOrigins ?? '').trim()
  }
  return out
}

function load() {
  try {
    return sanitize(JSON.parse(fs.readFileSync(settingsPath, 'utf8')))
  } catch {
    return { ...DEFAULTS } // 文件不存在 / 损坏：回退默认
  }
}

let cache = load()

// 写设置：先写临时文件再 rename（原子替换，防进程中断写坏）
function persist(next) {
  const tmp = settingsPath + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2))
  fs.renameSync(tmp, settingsPath)
  cache = next
}

// =============================================================================
// 对外 API
// =============================================================================

export function getSettings() {
  return { ...cache }
}

// patch 校验失败抛 Error（路由层转成 400）；返回更新后的设置
export function updateSettings(patch) {
  const next = { ...cache }
  if ('transcodeCacheEnabled' in patch) {
    if (typeof patch.transcodeCacheEnabled !== 'boolean') throw new Error('transcodeCacheEnabled 必须是布尔值')
    next.transcodeCacheEnabled = patch.transcodeCacheEnabled
  }
  if ('transcodeCacheDir' in patch) {
    const dir = String(patch.transcodeCacheDir || '').trim()
    if (dir) {
      if (!isAbsolutePath(dir)) throw new Error('缓存目录必须是绝对路径')
      // 提前创建并验证可写，保存即生效
      fs.mkdirSync(dir, { recursive: true })
      fs.accessSync(dir, fs.constants.W_OK)
    }
    next.transcodeCacheDir = dir
  }
  if ('savePlaybackProgress' in patch) {
    if (typeof patch.savePlaybackProgress !== 'boolean') throw new Error('savePlaybackProgress 必须是布尔值')
    next.savePlaybackProgress = patch.savePlaybackProgress
  }
  if ('autoTranscode' in patch) {
    if (typeof patch.autoTranscode !== 'boolean') throw new Error('autoTranscode 必须是布尔值')
    next.autoTranscode = patch.autoTranscode
  }
  if ('llmBaseUrl' in patch) {
    const baseUrl = String(patch.llmBaseUrl ?? '').trim().replace(/\/+$/, '')
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      throw new Error('API 地址必须以 http:// 或 https:// 开头')
    }
    next.llmBaseUrl = baseUrl
  }
  if ('llmModel' in patch) {
    next.llmModel = String(patch.llmModel ?? '').trim()
  }
  if ('llmApiKey' in patch) {
    // PUT 里没有该字段 = 保持原 Key；传 '' = 清除
    next.llmApiKey = String(patch.llmApiKey ?? '').trim()
  }
  if ('crawlSourceUrl' in patch) {
    const raw = String(patch.crawlSourceUrl ?? '').trim().replace(/\/+$/, '')
    if (!raw) {
      next.crawlSourceUrl = DEFAULTS.crawlSourceUrl
    } else {
      let parsed
      try {
        parsed = new URL(raw)
      } catch {
        throw new Error('源站地址必须是完整 URL（http:// 或 https:// 开头）')
      }
      if (!/^https?:$/.test(parsed.protocol)) throw new Error('源站地址只支持 http / https')
      if (!parsed.hostname) throw new Error('源站地址缺少域名')
      next.crawlSourceUrl = raw
    }
  }
  if ('crawlCoverHosts' in patch) {
    const hosts = String(patch.crawlCoverHosts ?? '')
      .split(/[,，\s]+/)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
    for (const host of hosts) {
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new Error(`封面域名不合法：${host}`)
    }
    next.crawlCoverHosts = hosts.join(',')
  }
  if ('crawlProxyUrl' in patch) {
    const raw = String(patch.crawlProxyUrl ?? '').trim()
    if (!raw || raw === 'auto' || raw === 'direct') {
      next.crawlProxyUrl = raw || 'auto'
    } else {
      let parsed
      try {
        parsed = new URL(raw)
      } catch {
        throw new Error('代理地址必须是完整 URL（如 http://127.0.0.1:7890）')
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('只支持 HTTP 代理（http:// 或 https://）')
      }
      next.crawlProxyUrl = raw
    }
  }
  if ('javImportOrigins' in patch) {
    const origins = String(patch.javImportOrigins ?? '')
      .split(/[,，\s]+/)
      .map((item) => item.trim())
      .filter(Boolean)
    for (const origin of origins) {
      if (origin === '*') continue
      if (!/^https?:\/\/[^/\s]+$/i.test(origin)) {
        throw new Error(`导入来源必须是站点源（如 https://ltxlib.dpdns.org）或 *：${origin}`)
      }
    }
    next.javImportOrigins = origins.join(',')
  }
  persist(next)
  return { ...next }
}

// 下发给前端的设置：剔除 API Key 明文，只告诉前端是否已配置
export function getPublicSettings() {
  const { llmApiKey, ...rest } = cache
  return { ...rest, llmApiKeySet: Boolean(llmApiKey) }
}

// 实际生效的转码缓存目录（自定义优先，保证存在）
export function getTranscodeCacheDir() {
  const dir = cache.transcodeCacheDir || config.transcodeCacheDir
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}
