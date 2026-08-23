// =============================================================================
// 按媒体类型的标签聚合与管理（视频标签 ↔ video_files，图片标签 ↔ image_folders）
// =============================================================================

import * as db from '../db/index.js';
import { asyncHandler } from '../lib/http.js';

// type 参数 → 该类型的标签操作集；非法类型返回 null（调用方 400）
function tagOps(type) {
  if (type === 'video') return { get: db.getVideoTags, rename: db.renameVideoTag, del: db.deleteVideoTag };
  if (type === 'image') return { get: db.getFolderTags, rename: db.renameFolderTag, del: db.deleteFolderTag };
  return null;
}

export default function (app) {
  // 某类型的所有标签
  app.get('/api/tags', asyncHandler(async (req, res) => {
    const ops = tagOps(req.query.type);
    if (!ops) return res.status(400).json({ success: false, error: 'type must be video or image' });
    res.json({ success: true, tags: ops.get() });
  }));

  // 重命名某类型下的标签
  app.post('/api/tags/rename', asyncHandler(async (req, res) => {
    const { from, to, type } = req.body;
    const ops = tagOps(type);
    if (!ops) return res.status(400).json({ success: false, error: 'type must be video or image' });
    if (!from || !to) return res.status(400).json({ success: false, error: 'from and to required' });
    ops.rename(from, to);
    res.json({ success: true });
  }));

  // 删除某类型下的标签
  app.delete('/api/tags/:tagName', asyncHandler(async (req, res) => {
    const ops = tagOps(req.query.type);
    if (!ops) return res.status(400).json({ success: false, error: 'type must be video or image' });
    ops.del(decodeURIComponent(req.params.tagName));
    res.json({ success: true });
  }));
}
