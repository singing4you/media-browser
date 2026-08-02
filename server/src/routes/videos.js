// =============================================================================
// 路由：视频列表、标签、元数据、搜索
// =============================================================================

import config from '../config.js';
import * as db from '../db/index.js';
import { asyncHandler, buildVideoItem, buildImageItem, buildMetadataItem } from '../utils/http.js';
import { getVideoMetadata, generateThumbnail, generatePreviewFrames } from '../services/media.js';

export default function (app) {
  // 视频列表：全量返回（前端一次拿全量，筛选/排序在前端做）
  app.get('/api/videos', asyncHandler(async (req, res) => {
    const rows = db.getVideos();
    res.json({ files: rows.map(buildVideoItem), total: rows.length });
  }));

  // 全局搜索（视频 + 图片）
  app.get('/api/search', asyncHandler(async (req, res) => {
    const keyword = (req.query.q || '').trim();
    if (!keyword) {
      return res.json({ files: [], total: 0 });
    }
    const videos = db.getVideos({ query: keyword })
      .map(f => ({ ...buildVideoItem(f), kind: 'video' }));
    const images = db.getImages({ query: keyword })
      .map(f => ({ ...buildImageItem(f), kind: 'image' }));
    res.json({ files: [...videos, ...images], total: videos.length + images.length });
  }));

  // 视频标签（字符串标签，支持 "父-子" 层级写法）
  app.get('/api/videos/:videoPath/tags', asyncHandler(async (req, res) => {
    const row = db.getVideoByPath(decodeURIComponent(req.params.videoPath));
    res.json({ success: true, tags: row ? row.tags : [] });
  }));

  app.post('/api/videos/:videoPath/tags', asyncHandler(async (req, res) => {
    const { tag } = req.body;
    if (!tag) return res.status(400).json({ success: false, error: 'tag required' });
    db.addVideoTag(decodeURIComponent(req.params.videoPath), tag);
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
        // 预生成缩略图/预览帧（写缓存，生成后下次请求直接命中）
        generateThumbnail(p).catch(() => { });
        generatePreviewFrames(p).then(frames => frames && db.updateVideo(p, { preview_frames: frames })).catch(() => { });
        const row = db.getVideoByPath(p);
        results[p] = row ? buildMetadataItem(row) : metadata;
      }));
    }
    res.json(results);
  }));

  // 按媒体根目录分组的视频目录统计（前端"视频源"对话框）
  app.get('/api/video-folders/summary', asyncHandler(async (req, res) => {
    const videos = db.getVideos();
    const byDir = new Map();
    for (const v of videos) {
      const p = v.path.replace(/\\/g, '/');
      const dir = p.includes('/') ? p.substring(0, p.lastIndexOf('/')) : '';
      if (!byDir.has(dir)) byDir.set(dir, []);
      byDir.get(dir).push(v.path);
    }
    const summary = config.mediaPaths.map(rootPath => {
      const root = rootPath.replace(/\\/g, '/').replace(/\/+$/, '');
      const folders = [...byDir.entries()]
        .filter(([dir]) => dir === root || dir.startsWith(root + '/'))
        .map(([folder, paths]) => ({ folder, count: paths.length, paths }))
        .sort((a, b) => a.folder.localeCompare(b.folder));
      return { root, totalCount: folders.reduce((s, f) => s + f.count, 0), folders };
    });
    res.json({
      summary,
      totalFolders: summary.reduce((s, r) => s + r.folders.length, 0),
      totalVideos: summary.reduce((s, r) => s + r.totalCount, 0),
    });
  }));
}
