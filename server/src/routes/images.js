// =============================================================================
// 路由：图片文件夹（聚合列表、目录内图片、文件夹标签）
// =============================================================================

import * as db from '../db/index.js';
import { asyncHandler, buildImageItem, coverUrl } from '../lib/http.js';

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
        })
      )
    });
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
