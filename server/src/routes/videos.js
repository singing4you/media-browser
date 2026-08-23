// =============================================================================
// 视频列表、标签、元数据（搜索已改为前端本地过滤，无后端接口）
// =============================================================================

import config from '../config.js';
import * as db from '../db/index.js';
import normalizePath from 'normalize-path';
import { asyncHandler, buildVideoItem, buildMetadataItem } from '../lib/http.js';
import { getVideoMetadata, generateThumbnail } from '../lib/media.js';

export default function (app) {
  // 视频列表：全量返回（前端一次拿全量，筛选/排序在前端做）
  app.get('/api/videos', asyncHandler(async (req, res) => {
    const rows = db.getVideos();
    res.json({ files: rows.map(buildVideoItem), total: rows.length });
  }));

  // 视频标签
  app.get('/api/videos/:videoPath/tags', asyncHandler(async (req, res) => {
    const row = db.getVideoByPath(decodeURIComponent(req.params.videoPath));
    res.json({ success: true, tags: row ? row.tags : [] });
  }));

  app.post('/api/videos/:videoPath/tags/:tag', asyncHandler(async (req, res) => {
    db.addVideoTag(decodeURIComponent(req.params.videoPath), decodeURIComponent(req.params.tag));
    res.json({ success: true });
  }));

  app.delete('/api/videos/:videoPath/tags/:tag', asyncHandler(async (req, res) => {
    db.removeVideoTag(decodeURIComponent(req.params.videoPath), decodeURIComponent(req.params.tag));
    res.json({ success: true });
  }));

  // 批量获取视频元数据；缺失的顺带提取元数据并生成缩略图/预览帧
  app.post('/api/video-metadata/batch', asyncHandler(async (req, res) => {
    const { paths } = req.body;
    if (!Array.isArray(paths)) return res.status(400).json({ success: false, error: 'paths array is required' });

    const results = {};
    const uncached = [];
    for (const p of paths) {
      const row = db.getVideoByPath(p);
      if (row && row.duration > 0) results[p] = buildMetadataItem(row);
      else uncached.push(p);
    }

    const limit = config.metadataExtractionConcurrency;
    for (let i = 0; i < uncached.length; i += limit) {
      const batch = uncached.slice(i, i + limit);
      await Promise.all(batch.map(async (p) => {
        const metadata = await getVideoMetadata(p);
        if (!metadata) return;
        db.updateVideo(p, { duration: metadata.duration, width: metadata.width, height: metadata.height });
        // 预生成缩略图（写缓存，生成后下次请求直接命中）
        generateThumbnail(p).catch(() => { });
        const row = db.getVideoByPath(p);
        results[p] = row ? buildMetadataItem(row) : metadata;
      }));
    }
    res.json(results);
  }));

  // 每个目录下的视频数量统计（前端"视频源"对话框）
  app.get('/api/video-folders/summary', asyncHandler(async (req, res) => {
    const videos = db.getVideos();
    const counts = new Map();
    for (const v of videos) {
      const p = normalizePath(v.path);
      const dir = p.includes('/') ? p.substring(0, p.lastIndexOf('/')) : '';
      counts.set(dir, (counts.get(dir) || 0) + 1);
    }
    const folders = [...counts.entries()]
      .map(([folder, count]) => ({ folder, count }))
      .sort((a, b) => a.folder.localeCompare(b.folder));
    res.json({ folders, totalFolders: folders.length, totalVideos: videos.length });
  }));
}
