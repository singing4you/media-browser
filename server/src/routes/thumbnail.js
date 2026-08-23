// =============================================================================
// 路由：媒体预览（缩略图 + 视频进度条悬浮预览帧）
// =============================================================================

import fs from 'fs';
import path from 'path';
import config from '../config.js';
import * as db from '../db/index.js';
import { isPathAllowed, generateThumbnail, generateFrameAt, getVideoMetadata } from '../lib/media.js';

// 模块内专用：校验并解析 ?path 参数。非法时已写入错误响应并返回 null；合法时返回解码后的绝对路径
function resolveMediaPath(req, res) {
  const filePath = req.query.path;
  if (!filePath) { res.status(400).json({ error: 'Missing path' }); return null; }
  const decodedPath = decodeURIComponent(filePath);
  if (!isPathAllowed(decodedPath)) { res.status(403).json({ error: 'Access denied' }); return null; }
  if (!fs.existsSync(decodedPath)) { res.status(404).json({ error: 'File not found' }); return null; }
  return decodedPath;
}

// 模块内专用：以 JPEG 响应缩略图目录下的缓存文件（缩略图 / 预览帧共用）
function sendGeneratedImage(res, name) {
  res.set({
    'Cache-Control': `public, max-age=${config.cacheMaxAge}`,
    'Content-Type': 'image/jpeg',
  });
  res.sendFile(path.join(config.thumbnailImgDir, name));
}

export default function (app) {
  // 视频或图片缩略图：?path=<文件路径>&size=<宽度>（默认 thumbnailSize；缓存按宽度区分）
  app.get('/api/thumbnail', async (req, res) => {
    try {
      const decodedPath = resolveMediaPath(req, res);
      if (!decodedPath) return;

      const parsed = parseInt(req.query.size, 10);
      const size = Number.isNaN(parsed) ? config.thumbnailSize : Math.max(16, Math.min(parsed, 4096));

      const thumbnailName = await generateThumbnail(decodedPath, size);
      if (!thumbnailName) return res.status(500).json({ error: 'Thumbnail generation failed' });

      sendGeneratedImage(res, thumbnailName);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  });

  // 视频进度条悬浮预览帧：?path=<视频>&t=<秒>（缓存命中后重复请求直接返回）
  app.get('/api/frame', async (req, res) => {
    try {
      const decodedPath = resolveMediaPath(req, res);
      if (!decodedPath) return;

      const t = parseFloat(req.query.t);
      if (!Number.isFinite(t) || t < 0) return res.status(400).json({ error: 'Invalid t' });

      // 时长钳制：优先 DB 记录（扫描时已提取），缺失才现场 ffprobe
      let duration = db.getVideoByPath(decodedPath)?.duration || 0;
      if (!duration) duration = (await getVideoMetadata(decodedPath))?.duration || 0;
      const second = Math.min(t, Math.max(0, duration - 0.1));

      const frameName = await generateFrameAt(decodedPath, second);
      if (!frameName) return res.status(500).json({ error: 'Frame generation failed' });

      sendGeneratedImage(res, frameName);
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  });
}
