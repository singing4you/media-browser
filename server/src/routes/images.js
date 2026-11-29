// =============================================================================
// 路由：图片文件夹（聚合列表、目录内图片、文件夹标签）
// =============================================================================

import * as db from '../db/index.js';
import { asyncHandler, buildImageItem, coverUrl } from '../lib/http.js';
import { isPathAllowed } from '../lib/media.js';
import { cleanAssignmentTags } from '../lib/tag-input.js';

export default function (app) {
  // 图片文件夹列表
  app.get('/api/image-folders', asyncHandler(async (req, res) => {
    const folders = db.getImageFolders();
    res.json({
      folders: folders.map(
        (f) => ({
          path: f.path,
          name: f.name,
          count: f.count,
          thumbnail: f.coverPath ? coverUrl(f.coverPath) : null,
          tags: f.tags || [],
          isFavorite: !!f.isFavorite,
          favoritedAt: f.favoritedAt || 0,
        })
      )
    });
  }));

  // 批量设置收藏状态（单条也走同一接口）：一个事务内完成，非法/不存在的目录跳过。
  // 注意：3 段路径且为 PUT，与下方 GET/POST/DELETE 路由不冲突
  app.put('/api/image-folders/favorite', asyncHandler(async (req, res) => {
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

    // 只允许操作「库里确实有图片的目录」，防止给任意路径写入 image_folders（与 batch-add 一致）
    const folderPaths = new Set(db.getImageFolders().map(f => f.path));
    const valid = [];
    const seen = new Set();
    for (const dirPath of paths) {
      if (typeof dirPath !== 'string' || !dirPath || seen.has(dirPath)) continue;
      if (!isPathAllowed(dirPath)) continue;
      if (!folderPaths.has(dirPath)) continue;
      seen.add(dirPath);
      valid.push(dirPath);
    }
    if (valid.length === 0) {
      return res.status(400).json({ success: false, error: '没有有效的图片文件夹路径' });
    }

    res.json({ success: true, updated: db.setFolderFavorites(valid, favorite) });
  }));

  // 批量追加文件夹标签（AI 自动打标签确认后落库）：一个事务内完成，非法/不存在的目录跳过。
  // 注意：4 段路径，与下方 `/:dirPath/tags/:tag`（5 段）不冲突；路由注册顺序不影响匹配
  app.post('/api/image-folders/tags/batch-add', asyncHandler(async (req, res) => {
    const { assignments } = req.body || {};
    if (!Array.isArray(assignments) || assignments.length === 0) {
      return res.status(400).json({ success: false, error: 'assignments 必须是非空数组' });
    }
    if (assignments.length > 1000) {
      return res.status(400).json({ success: false, error: 'assignments 最多 1000 条' });
    }

    const cleaned = [];
    for (const item of assignments) {
      const dirPath = item && typeof item.path === 'string' ? item.path : '';
      if (!dirPath || !isPathAllowed(dirPath)) continue;
      // 只允许给「库里确实有图片的目录」建元数据，防止给任意路径写入 image_folders
      if (db.getImagesByFolder(dirPath).length === 0) continue;
      const tags = cleanAssignmentTags(item.tags);
      if (tags.length === 0) continue;
      cleaned.push({ path: dirPath, tags });
    }
    if (cleaned.length === 0) {
      return res.status(400).json({ success: false, error: '没有有效的标签分配' });
    }

    res.json({ success: true, updated: db.addFolderTagsBatch(cleaned) });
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

  app.post('/api/image-folders/:dirPath/tags/:tag', asyncHandler(async (req, res) => {
    db.addFolderTag(decodeURIComponent(req.params.dirPath), decodeURIComponent(req.params.tag));
    res.json({ success: true });
  }));

  app.delete('/api/image-folders/:dirPath/tags/:tag', asyncHandler(async (req, res) => {
    db.removeFolderTag(decodeURIComponent(req.params.dirPath), decodeURIComponent(req.params.tag));
    res.json({ success: true });
  }));
}
