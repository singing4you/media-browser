import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { access } from 'fs/promises';
import { execFile as _execFile } from 'child_process';
import { promisify } from 'util';
import sharp from 'sharp';
import fg from 'fast-glob';
import normalizePath from 'normalize-path';
import config from '../config.js';
import { getTranscodeCacheDir } from './settings.js';

const execFile = promisify(_execFile);

// =============================================================================
// 媒体文件与路径工具：扩展名判断、目录遍历、路径安全校验
// =============================================================================

// 支持的媒体文件扩展名
export const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp'];
export const VIDEO_EXTS = ['.mp4', '.avi', '.mov', '.mkv', '.flv', '.wmv', '.webm', '.ts', '.mts'];

export function isMediaFile(file) {
  const ext = path.extname(file).toLowerCase();
  return IMAGE_EXTS.includes(ext) || VIDEO_EXTS.includes(ext);
}

// 校验请求路径是否落在 MEDIA_PATHS 中（防止目录遍历）
// 加 '/' 是为了防止出现'/var/www/videos_fake'.startsWith('/var/www/videos') 为true的情况
export function isPathAllowed(filePath) {
  const normalizedPath = normalizePath(path.normalize(filePath));
  return config.mediaPaths.some(root =>
    normalizedPath === root || normalizedPath.startsWith(root + '/')
  );
}

// 异步遍历目录，返回所有媒体文件的 { name, path, stat }
// 跳过 . 开头的文件/目录和 $ 开头的系统目录（如 $Recycle.Bin）
export async function walkDirAsync(dir) {
  // 注意：不能给 fast-glob 传 stats: true。盘符根目录（如 D:\）下有
  // 「System Volume Information」这类无权限项时，suppressErrors + stats 会让
  // 整个遍历静默返回空列表（扫描器会误判整盘没有文件，进而清理掉该盘已有记录）。
  // 改成先只取路径，再对媒体文件逐个取 stat，实测耗时与 stats: true 相当
  // （只 stat 媒体文件，不是全部文件）。
  const entries = await fg('**/*', {
    cwd: dir,
    absolute: true,
    onlyFiles: true,
    suppressErrors: true,
  });

  const mediaPaths = entries.filter(filePath => {
    if (!isMediaFile(filePath)) return false;
    const rel = path.relative(dir, filePath); // 计算相对于根目录的路径
    if (rel.split(/[\\/]/).some(seg => seg.startsWith('$'))) return false; // 路径中任一级以 $ 开头则跳过
    return true;
  });

  const files = [];
  const statConcurrency = 64;
  for (let i = 0; i < mediaPaths.length; i += statConcurrency) {
    const statted = await Promise.all(mediaPaths.slice(i, i + statConcurrency).map(async filePath => {
      try {
        return { name: path.basename(filePath), path: filePath, stat: await fs.promises.stat(filePath) };
      } catch (err) {
        // 扫描期间文件被删除/移动属于预期内的并发情况，跳过；其余错误要露出
        if (err.code !== 'ENOENT') console.error('[Media] stat 失败:', filePath, err);
        return null;
      }
    }));
    files.push(...statted.filter(Boolean));
  }
  return files;
}

// -----------------------------------------------------------------------------
// 内部工具：稳定路径 hash、ffmpeg 单帧截图、按媒体类型划分的缓存目录
// -----------------------------------------------------------------------------

// 文件路径的稳定短 hash，用于缩略图 / 预览帧的命名与缓存目录
function fileHash(filePath) {
  return crypto.createHash('md5').update(filePath).digest('hex').substring(0, 12);
}

// ffmpeg 单帧截图：-ss 定位到 second，按 scale（如 "320:-2"）缩放后输出 JPEG
function captureFrame(filePath, outPath, { second, quality, scale, timeout }) {
  return execFile('ffmpeg', [
    '-ss', String(second), '-i', filePath,
    '-vframes', '1', '-q:v', String(quality), '-vf', `scale=${scale}`,
    '-y', outPath,
  ], { timeout });
}

// 媒体类型对应的缓存子目录名（视频 / 图片分开放）
function cacheKind(filePath) {
  return VIDEO_EXTS.includes(path.extname(filePath).toLowerCase()) ? 'videos' : 'images';
}

// 每个媒体文件的缓存目录（缩略图各尺寸 + 预览帧都收在这里）：
function cacheDirFor(filePath) {
  const dir = path.join(config.thumbnailImgDir, cacheKind(filePath), fileHash(filePath));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// 视频单帧截图核心：查缓存 → ffmpeg 截帧 → 返回 {kind}/{hash}/{cacheName}；失败返回 null
// generateThumbnail（视频分支）与 generateFrameAt 共用，仅截取秒数 / 质量 / 缩放 / 缓存名不同
async function renderVideoFrame(filePath, { second, quality, scale, cacheName, timeout }) {
  const name = `${cacheKind(filePath)}/${fileHash(filePath)}/${cacheName}`;
  const outPath = path.join(cacheDirFor(filePath), cacheName);
  try {
    await access(outPath);
    return name;
  } catch { }
  try {
    await captureFrame(filePath, outPath, { second, quality, scale, timeout });
    console.log(`[Thumbnail] Generated (video): ${outPath}`);
    return name;
  } catch (err) {
    console.error('[ffmpeg] Thumbnail error:', err.message);
    return null;
  }
}

// 缩略图是否已生成：检查缓存文件是否存在（默认尺寸与 /api/thumbnail 未带 size 时一致）
// 用直接拼路径而不是 cacheDirFor，避免读取列表时为缺失项创建空目录
export function hasThumbnail(filePath, size = config.thumbnailSize) {
  return fs.existsSync(path.join(config.thumbnailImgDir, cacheKind(filePath), fileHash(filePath), `w${size}.jpg`));
}

// =============================================================================
// 统一缩略图生成：图片用 sharp 处理，视频用 ffmpeg 取中间帧
// 缓存文件 {hash}/w{size}.jpg：THUMBNAIL_SIZE 变更或请求不同尺寸时
// 自动生成新尺寸，旧尺寸文件自然不再被请求（陈旧但无害）
// =============================================================================

// 模块内专用：实际生成缩略图（导出函数 generateThumbnail 负责单飞去重）
async function createThumbnail(filePath, size) {
  const cacheName = `w${size}.jpg`;
  const thumbnailName = `${cacheKind(filePath)}/${fileHash(filePath)}/${cacheName}`;
  const thumbnailPath = path.join(cacheDirFor(filePath), cacheName);
  try {
    await access(thumbnailPath);
    return thumbnailName;
  } catch { }

  const ext = path.extname(filePath).toLowerCase();
  if (VIDEO_EXTS.includes(ext)) {
    const metadata = await getVideoMetadata(filePath);
    // 取中间帧；metadata 缺失时退化为第 0 秒；scale 保证高度能被 2 整除
    return renderVideoFrame(filePath, {
      second: metadata && metadata.duration > 0 ? metadata.duration / 2 : 0,
      quality: config.thumbnailFfmpegQuality,
      scale: `${size}:-2`,
      cacheName,
      timeout: config.thumbnailTimeout,
    });
  }

  // 小图不放大（withoutEnlargement）； 失败时退化为直接拷贝原图（可能是非图片文件或 sharp 不支持的格式）
  try {
    await sharp(filePath)
      .resize(size, size, {
        fit: 'inside',           // 始终等比例，完整可见
        withoutEnlargement: true, // 不放大
      })
      .jpeg({
        quality: config.thumbnailJpegQuality,
        progressive: true
      })
      .toFile(thumbnailPath);
    console.log(`[Thumbnail] Generated (image): ${thumbnailPath}`);
  } catch (error) {
    console.error('[Thumbnail] Sharp failed:', error);
    try { fs.copyFileSync(filePath, thumbnailPath); } catch { }
  }
  return thumbnailName;
}

// 模块级：同一文件同一尺寸的缩略图只跑一份生成任务。
// 扫描后的后台增强与接口请求（/api/thumbnail、批量元数据）可能同时触发，
// 复用同一个 Promise，避免多个 ffmpeg/sharp 同时写同一个缓存文件
const thumbnailInflight = new Map();

export function generateThumbnail(filePath, size = config.thumbnailSize) {
  const key = `${filePath}|${size}`;
  let task = thumbnailInflight.get(key);
  if (!task) {
    task = createThumbnail(filePath, size).finally(() => thumbnailInflight.delete(key));
    thumbnailInflight.set(key, task);
  }
  return task;
}

// =============================================================================
// 视频元数据提取：ffprobe 读取时长与分辨率（宽高为 0 时表示未知）
// =============================================================================
export async function getVideoMetadata(filePath) {
  try {
    const { stdout } = await execFile('ffprobe', [
      '-v', 'quiet', '-print_format', 'json',
      '-show_format', '-show_streams', filePath
    ], { timeout: config.ffprobeTimeout });
    const probe = JSON.parse(stdout);
    const videoStream = (probe.streams || []).find(s => s.codec_type === 'video');
    const format = probe.format || {};
    return {
      duration: parseFloat(format.duration) || 0,
      width: videoStream ? videoStream.width : 0,
      height: videoStream ? videoStream.height : 0,
    };
  } catch (err) {
    console.error('[ffprobe] Error:', err.message);
    return null;
  }
}

// =============================================================================
// 进度条悬浮预览帧：按需截取指定秒数的帧，按秒缓存（首次请求生成，之后直接命中）
// =============================================================================
export async function generateFrameAt(filePath, second) {
  const t = Math.max(0, Math.floor(second));
  return renderVideoFrame(filePath, {
    second: t,
    quality: 5,
    scale: '320:-2',
    cacheName: `t${t}.jpg`,
    timeout: config.thumbnailTimeout,
  });
}

// =============================================================================
// 转码探测：ffprobe 读取视频编码 / 像素格式 / 时长，判断浏览器能否直解
// =============================================================================

// 模块级内存缓存：path → { mtimeMs, size, info }，命中前用 stat 对比防文件变更后用旧缓存
const codecInfoCache = new Map();

// 返回 { videoCodec, pixFmt, duration }；探测失败返回 null
export async function getCodecInfo(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const cached = codecInfoCache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.info;
    }
    const { stdout } = await execFile('ffprobe', [
      '-v', 'quiet', '-print_format', 'json',
      '-show_format', '-show_streams', filePath
    ], { timeout: config.ffprobeTimeout });
    const probe = JSON.parse(stdout);
    const videoStream = (probe.streams || []).find(s => s.codec_type === 'video');
    const info = {
      videoCodec: videoStream ? videoStream.codec_name : null,
      pixFmt: videoStream ? videoStream.pix_fmt : null,
      duration: parseFloat((probe.format || {}).duration) || 0,
    };
    codecInfoCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, info });
    return info;
  } catch (err) {
    console.error('[ffprobe] CodecInfo error:', err);
    return null;
  }
}

// 浏览器可直解白名单：h264/yuv420p 或 vp8/vp9/av1；探测失败（null）按可直解处理，维持原样直推
export function isBrowserPlayable(info) {
  if (!info) return true;
  if (info.videoCodec === 'h264' && info.pixFmt === 'yuv420p') return true;
  return ['vp8', 'vp9', 'av1'].includes(info.videoCodec);
}

// =============================================================================
// 转码缓存：浏览器不能直解的视频转码后落盘，下次直接 serve / stream-copy 切片。
// 文件名 {路径hash}-{mtimeMs}-{size}.mp4：源文件变动后旧缓存自然失效，由 prune 清理
// =============================================================================

// 模块内专用：缓存文件名前缀（同一路径的所有版本共享前缀）
function transcodeCachePrefix(filePath) {
  return fileHash(filePath);
}

// 当前源文件版本对应的缓存文件路径（调用方保证文件存在）
export function transcodeCachePathFor(filePath, stat) {
  return path.join(getTranscodeCacheDir(), `${transcodeCachePrefix(filePath)}-${stat.mtimeMs}-${stat.size}.mp4`);
}

// 命中检查：源文件当前版本已有落盘转码则返回缓存路径，否则 null
export function findCachedTranscode(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const hit = transcodeCachePathFor(filePath, stat);
    return fs.existsSync(hit) ? hit : null;
  } catch {
    return null;
  }
}

// 清理同一路径的过期版本（源文件变更后留下的旧缓存）
export function pruneStaleTranscodes(filePath, keepPath) {
  const dir = getTranscodeCacheDir();
  const prefix = transcodeCachePrefix(filePath) + '-';
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith(prefix) && path.join(dir, name) !== keepPath) {
      try { fs.unlinkSync(path.join(dir, name)); } catch { /* 占用中则跳过 */ }
    }
  }
}

// 缓存统计 / 清空（设置面板展示与管理）
export function getTranscodeCacheStats() {
  const dir = getTranscodeCacheDir();
  let totalBytes = 0, fileCount = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.mp4')) continue;
    try {
      totalBytes += fs.statSync(path.join(dir, name)).size;
      fileCount++;
    } catch { /* 文件可能刚被删 */ }
  }
  return { totalBytes, fileCount };
}

export function clearTranscodeCache() {
  const dir = getTranscodeCacheDir();
  let removedBytes = 0, removedCount = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.mp4')) continue;
    const p = path.join(dir, name);
    try {
      removedBytes += fs.statSync(p).size;
      fs.unlinkSync(p);
      removedCount++;
    } catch { /* 占用中则跳过 */ }
  }
  return { removedBytes, removedCount };
}
