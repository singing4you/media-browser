// =============================================================================
// 路由：图片列表、图片文件夹（聚合 + 元数据：标签）
// =============================================================================

import * as db from '../db/index.js';
import { asyncHandler, buildImageItem, coverUrl } from '../utils/http.js';

// 目录记录 → 前端文件夹卡片项
function buildFolderItem(f) {
  return {
    path: f.path,
    name: f.name,
    count: f.count,
    thumbnail: f.coverPath ? coverUrl(f.coverPath) : null,
    tags: f.tags || [],
  };
}

export default function (app) {
  // 图片平铺列表：全量返回（前端一次拿全量，筛选/排序在前端做）
  app.get('/api/images', asyncHandler(async (req, res) => {
    const rows = db.getImages();
    res.json({ files: rows.map(buildImageItem), total: rows.length });
  }));

  // 图片文件夹列表（可按标签过滤）
  app.get('/api/image-folders', asyncHandler(async (req, res) => {
    const folders = db.getImageFolders({
      tag: req.query.tag || undefined,
    });
    res.json({ folders: folders.map(buildFolderItem) });
  }));

  // 某个文件夹下的图片（直接子级，按文件名排序）
  app.get('/api/image-folders/:dirPath/images', asyncHandler(async (req, res) => {
    const files = db.getImagesByFolder(decodeURIComponent(req.params.dirPath));
    res.json({ files: files.map(buildImageItem), total: files.length });
  }));

  // 文件夹标签
  app.get('/api/image-folders/:dirPath/tags', asyncHandler(async (req, res) => {
    const meta = db.getFolderMeta(decodeURIComponent(req.params.dirPath));
    res.json({ success: true, tags: meta ? meta.tags : [] });
  }));

  app.post('/api/image-folders/:dirPath/tags', asyncHandler(async (req, res) => {
    const { tag } = req.body;
    if (!tag) return res.status(400).json({ success: false, error: 'tag required' });
    db.addFolderTag(decodeURIComponent(req.params.dirPath), tag);
    res.json({ success: true });
  }));

  app.delete('/api/image-folders/:dirPath/tags/:tag', asyncHandler(async (req, res) => {
    db.removeFolderTag(decodeURIComponent(req.params.dirPath), decodeURIComponent(req.params.tag));
    res.json({ success: true });
  }));
}
