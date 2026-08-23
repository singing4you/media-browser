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
  const entries = await fg('**/*', {
    cwd: dir,
    absolute: true,
    onlyFiles: true,
    suppressErrors: true,
    stats: true,
  });

  return entries
    .filter(entry => {
      if (!isMediaFile(entry.path)) return false;
      const rel = path.relative(dir, entry.path); // 计算相对于根目录的路径
      if (rel.split(/[\\/]/).some(seg => seg.startsWith('$'))) return false; // 路径中任一级以 $ 开头则跳过
      return true;
    })
    .map(entry => ({
      name: path.basename(entry.path),
      path: entry.path,
      stat: entry.stats,
    }));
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

// =============================================================================
// 统一缩略图生成：图片用 sharp 处理，视频用 ffmpeg 取中间帧
// 缓存文件 {hash}/w{size}.jpg：THUMBNAIL_SIZE 变更或请求不同尺寸时
// 自动生成新尺寸，旧尺寸文件自然不再被请求（陈旧但无害）
// =============================================================================
export async function generateThumbnail(filePath, size = config.thumbnailSize) {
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
