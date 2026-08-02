// =============================================================================
// 路由：全局标签（视频 + 图片文件夹聚合；标签是自由字符串，无需创建）
// =============================================================================

import * as db from '../db/index.js';
import { asyncHandler } from '../utils/http.js';

export default function (app) {
  // 所有标签及使用次数
  app.get('/api/tags', asyncHandler(async (req, res) => {
    res.json({ success: true, tags: db.getAllTags() });
  }));

  // 全局重命名标签（仅精确匹配该元素，"父-子" 子标签不受影响）
  app.post('/api/tags/rename', asyncHandler(async (req, res) => {
    const { from, to } = req.body;
    if (!from || !to) return res.status(400).json({ success: false, error: 'from and to required' });
    db.renameTagEverywhere(from, to);
    res.json({ success: true });
  }));

  // 全局删除标签
  app.delete('/api/tags/:tagName', asyncHandler(async (req, res) => {
    db.deleteTagEverywhere(decodeURIComponent(req.params.tagName));
    res.json({ success: true });
  }));
}
