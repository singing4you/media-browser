import dotenv from 'dotenv'
import fs from 'node:fs'
import path from 'node:path'
import normalizePath from 'normalize-path'
import { fileURLToPath } from 'node:url'

// ESM 没有 __dirname，用 import.meta.url 推导本文件所在目录
const __dirname = path.dirname(fileURLToPath(import.meta.url))

dotenv.config({
  path: path.join(process.cwd(), '.env')
})

// .env 的值是纯字符串，数字配置只写纯数字（.env 不做算术运算）。
// 非法值告警并回退默认；绝不用 Function/eval 解析配置值（任意字符串会被当代码执行，且非数字会抛异常）
function parseEnv(key, defaultValue) {
  const value = process.env[key]
  if (value === undefined || value.trim() === '') return defaultValue
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) {
    console.warn(`[Config] ${key}="${value}" 不是有效数字，使用默认值 ${defaultValue}`)
    return defaultValue
  }
  return parsed
}

const config = {
  // 服务端口
  port: parseEnv('PORT', 3002),

  // 媒体根目录（分号分隔，自动转为数组）
  mediaPaths: process.env.MEDIA_PATHS
    ? process.env.MEDIA_PATHS.split(';').map(p => p.trim()).filter(Boolean)
    : [],

  // 缩略图根目录（二级按视频/图片分开：videos/ images/，三级按文件 hash 分目录）
  thumbnailImgDir: process.env.THUMBNAIL_IMG_DIR || path.join(__dirname, '..', 'data', 'thumbnails'),

  // 转码缓存根目录（浏览器不能直解的视频转码后落盘，下次直接 serve）
  transcodeCacheDir: process.env.TRANSCODE_CACHE_DIR || path.join(__dirname, '..', 'data', 'transcode-cache'),

  // 缩略图等比缩放宽度（图片和视频共用）
  thumbnailSize: parseEnv('THUMBNAIL_SIZE', 1024),

  // 数据库文件路径
  dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'media.db'),

  // ===== 流式传输 =====
  cacheMaxAge: parseEnv('CACHE_MAX_AGE', 86400),

  // ===== 缩略图生成 =====
  thumbnailJpegQuality: parseEnv('THUMBNAIL_JPEG_QUALITY', 100),
  thumbnailFfmpegQuality: parseEnv('THUMBNAIL_FFMPEG_QUALITY', 2),
  thumbnailTimeout: parseEnv('THUMBNAIL_TIMEOUT', 15000),

  // ===== 元数据提取 =====
  metadataExtractionConcurrency: parseEnv('METADATA_EXTRACTION_CONCURRENCY', 3),
  ffprobeTimeout: parseEnv('FFPROBE_TIMEOUT', 15000),
};

// =============================================================================
// 初始化路径
// =============================================================================
config.mediaPaths = config.mediaPaths.map(root => normalizePath(path.normalize(root)));
;[config.thumbnailImgDir, config.transcodeCacheDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
})

// =============================================================================
// 动态遍历 config 所有键自动打印：新增配置项无需再维护手写清单
// =============================================================================
const configKeyWidth = Math.max(...Object.keys(config).map(key => key.length)) + 2
const configLines = Object.entries(config).map(([key, value]) => {
  const display = Array.isArray(value)
    ? (value.length ? value.join('; ') : '(empty)')
    : String(value)
  return `  ${key.padEnd(configKeyWidth)} = ${display}`
})
console.log('[Config]\n' + configLines.join('\n'))

export default config
