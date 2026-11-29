// =============================================================================
// 视频列表、标签、元数据（搜索已改为前端本地过滤，无后端接口）
// =============================================================================

import config from '../config.js';
import * as db from '../db/index.js';
import normalizePath from 'normalize-path';
import { asyncHandler, buildVideoItem, buildMetadataItem } from '../lib/http.js';
import { hasThumbnail, isPathAllowed } from '../lib/media.js';
import { ensureVideoMetadata } from '../lib/video-metadata.js';
import { cleanAssignmentTags } from '../lib/tag-input.js';

export default function (app) {
  // 视频列表：全量返回（前端一次拿全量，筛选/排序在前端做）
  app.get('/api/videos', asyncHandler(async (req, res) => {
    const rows = db.getVideos();
    res.json({ files: rows.map(buildVideoItem), total: rows.length });
  }));

  // 读取某视频的播放进度（用于打开时「接着播」）
  app.get('/api/videos/progress', asyncHandler(async (req, res) => {
    const filePath = req.query.path;
    if (!filePath) return res.status(400).json({ success: false, error: 'Missing path parameter' });
    const decodedPath = decodeURIComponent(filePath);
    if (!isPathAllowed(decodedPath)) return res.status(403).json({ success: false, error: 'Access denied' });
    const row = db.getVideoByPath(decodedPath);
    if (!row) return res.status(404).json({ success: false, error: 'Video not found' });
    res.json({
      path: row.path,
      position: row.last_position || 0,
      duration: row.duration || 0,
      hasProgress: (row.last_position || 0) > 0,
    });
  }));

  // 保存某视频的播放进度
  app.put('/api/videos/progress', asyncHandler(async (req, res) => {
    const { path: filePath, position } = req.body || {};
    if (!filePath) return res.status(400).json({ success: false, error: 'Missing path' });
    const decodedPath = decodeURIComponent(filePath);
    if (!isPathAllowed(decodedPath)) return res.status(403).json({ success: false, error: 'Access denied' });
    if (!Number.isFinite(position) || position < 0) return res.status(400).json({ success: false, error: 'Invalid position' });
    db.updateVideoProgress(decodedPath, position);
    res.json({ success: true });
  }));

  // 批量设置收藏状态（单条也走同一接口）：一个事务内完成，非法/不存在的路径跳过
  app.put('/api/videos/favorite', asyncHandler(async (req, res) => {
    const { paths, favorite } = req.body || {};
    if (!Array.isArray(paths) || paths.length === 0) {
      return res.status(400).json({ success: false, error: 'paths 必须是非空数组' });
    }
    if (paths.length > 1000) {
      return res.status(400).json({ success: false, error: 'paths 最多 1000 条' });
    }
    if (typeof favorite !== 'boolean') {
      return res.status(400).json({ success: false, error: 'favorite 必须是布尔值' });
    }

    const valid = [];
    const seen = new Set();
    for (const filePath of paths) {
      if (typeof filePath !== 'string' || !filePath || seen.has(filePath)) continue;
      if (!isPathAllowed(filePath)) continue;
      seen.add(filePath);
      valid.push(filePath);
    }
    if (valid.length === 0) {
      return res.status(400).json({ success: false, error: '没有有效的视频路径' });
    }

    res.json({ success: true, updated: db.setVideoFavorites(valid, favorite) });
  }));

  // 批量追加标签（AI 自动打标签确认后落库）：一个事务内完成，非法/不存在的路径跳过
  app.post('/api/videos/tags/batch-add', asyncHandler(async (req, res) => {
    const { assignments } = req.body || {};
    if (!Array.isArray(assignments) || assignments.length === 0) {
      return res.status(400).json({ success: false, error: 'assignments 必须是非空数组' });
    }
    if (assignments.length > 1000) {
      return res.status(400).json({ success: false, error: 'assignments 最多 1000 条' });
    }

    const cleaned = [];
    for (const item of assignments) {
      const filePath = item && typeof item.path === 'string' ? item.path : '';
      if (!filePath || !isPathAllowed(filePath)) continue;
      const row = db.getVideoByPath(filePath);
      if (!row) continue;
      const tags = cleanAssignmentTags(item.tags);
      if (tags.length === 0) continue;
      cleaned.push({ path: row.path, tags });
    }
    if (cleaned.length === 0) {
      return res.status(400).json({ success: false, error: '没有有效的标签分配' });
    }

    res.json({ success: true, updated: db.addVideoTagsBatch(cleaned) });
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

  // 批量获取视频元数据；时长或封面任一缺失的顺带补读（ffprobe 探测 + 封面截图）
  app.post('/api/video-metadata/batch', asyncHandler(async (req, res) => {
    const { paths } = req.body;
    if (!Array.isArray(paths)) return res.status(400).json({ success: false, error: 'paths array is required' });

    const results = {};
    const pending = [];
    for (const p of paths) {
      const row = db.getVideoByPath(p);
      // 时长与封面都就绪才直接返回缓存结果；缺任一项都要补读（刷新主页时补全未读取的视频）
      if (row && row.duration > 0 && hasThumbnail(p)) results[p] = buildMetadataItem(row);
      else pending.push(p);
    }

    const limit = config.metadataExtractionConcurrency;
    for (let i = 0; i < pending.length; i += limit) {
      await Promise.all(pending.slice(i, i + limit).map(async (p) => {
        const result = await ensureVideoMetadata(p);
        // 探测失败的损坏文件不返回结果（前端保持占位），下次刷新会再试
        if (result?.row && (result.row.duration > 0 || hasThumbnail(p))) {
          results[p] = buildMetadataItem(result.row);
        }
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
