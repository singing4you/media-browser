// =============================================================================
// 媒体处理服务：缩略图生成、视频元数据、预览帧
// =============================================================================

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { access } from 'fs/promises';
import { execFile as _execFile } from 'child_process';
import { promisify } from 'util';
import sharp from 'sharp';
import config from '../config.js';
import { VIDEO_EXTS } from '../utils/mediaFiles.js';

const execFile = promisify(_execFile);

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

// =============================================================================
// 统一缩略图生成：图片用 sharp 处理，视频用 ffmpeg 取中间帧
// 缓存文件名包含宽度（hash_w{size}.jpg）：THUMBNAIL_SIZE 变更或请求不同尺寸时
// 自动生成新尺寸，旧尺寸文件自然不再被请求（陈旧但无害）
// =============================================================================
export async function generateThumbnail(filePath, size = config.thumbnailSize) {
  const hash = fileHash(filePath);
  const thumbnailName = `${hash}_w${size}.jpg`;
  const thumbnailPath = path.join(config.thumbnailImgDir, thumbnailName);
  try {
    await access(thumbnailPath);
    return thumbnailName;
  } catch { }

  const ext = path.extname(filePath).toLowerCase();
  if (VIDEO_EXTS.includes(ext)) {
    try {
      const metadata = await getVideoMetadata(filePath);
      // 取中间帧；metadata 缺失时退化为第 0 秒；设置宽度 config.thumbnailSize 高度自动计算，并确保能被 2 整除
      await captureFrame(filePath, thumbnailPath, {
        second: metadata && metadata.duration > 0 ? metadata.duration / 2 : 0,
        quality: config.thumbnailFfmpegQuality,
        scale: `${size}:-2`,
        timeout: config.thumbnailTimeout,
      });
      console.log(`[Thumbnail] Generated (video): ${thumbnailPath}`);
      return thumbnailName;
    } catch (err) {
      console.error('[ffmpeg] Thumbnail error:', err.message);
      return null;
    }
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
// 获取视频元数据（时长、分辨率）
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
// 视频悬停预览帧：按配置数量等间隔截图，按 hash 分子目录
// =============================================================================
export async function generatePreviewFrames(filePath) {
  const hash = fileHash(filePath);
  const frameCount = config.previewFrameCount;
  const frameDir = path.join(config.thumbnailClipsDir, hash);
  const donePath = path.join(frameDir, '.done');
  if (fs.existsSync(donePath)) return `${hash}:${frameCount}`;

  try {
    const metadata = await getVideoMetadata(filePath);
    if (!metadata || metadata.duration <= 0) return null;
    const duration = metadata.duration;
    if (!fs.existsSync(frameDir)) fs.mkdirSync(frameDir, { recursive: true });

    const batchSize = config.previewFrameBatchSize;
    for (let batch = 0; batch < frameCount; batch += batchSize) {
      const tasks = [];
      for (let i = batch; i < Math.min(batch + batchSize, frameCount); i++) {
        const t = Math.min((i / frameCount) * duration, duration - 0.1);
        const framePath = path.join(frameDir, `${i}.jpg`);
        if (fs.existsSync(framePath)) continue;
        tasks.push(
          captureFrame(filePath, framePath, {
            second: t.toFixed(1),
            quality: config.previewFrameQuality,
            scale: `${config.previewFrameWidth}:-2`,
            timeout: config.thumbnailTimeout,
          }).catch(() => { })
        );
      }
      if (tasks.length > 0) await Promise.all(tasks);
    }
    fs.writeFileSync(donePath, '');
    return `${hash}:${frameCount}`;
  } catch (err) {
    console.error('[PreviewFrames] Error:', err.message);
    return null;
  }
}
