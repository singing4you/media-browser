// =============================================================================
// 麻豆削刮路由：本地视频 ↔ 资源站作品 / 模特的匹配结果。
// 只在本地做字符串匹配，不访问资源站；作品数据来自已抓取的资源库。
// =============================================================================

import { asyncHandler } from '../lib/http.js'
import { listModels, listWorks, listMatches, scanVideos } from '../lib/madou-library.js'

export default function (app) {
  // 模特列表（可按名字 / 女优过滤）
  app.get('/api/madou/models', asyncHandler(async (req, res) => {
    const models = listModels(req.query.q || '')
    res.json({ success: true, models, total: models.length })
  }))

  // 某模特的作品（带本地已匹配文件）
  app.get('/api/madou/works', asyncHandler(async (req, res) => {
    const works = listWorks({
      role: req.query.role || '',
      query: req.query.q || '',
      limit: Number(req.query.limit) || 200,
    })
    res.json({ success: true, works, total: works.length })
  }))

  // 本地视频的削刮结果
  app.get('/api/madou/matches', asyncHandler(async (req, res) => {
    const result = listMatches({
      filter: req.query.filter || 'all',
      query: req.query.q || '',
      limit: Number(req.query.limit) || 500,
    })
    res.json({ success: true, ...result })
  }))

  // 削刮：把本地全部视频和资源站作品重新对一遍
  app.post('/api/madou/scan', asyncHandler(async (req, res) => {
    const stats = scanVideos()
    res.json({ success: true, ...stats })
  }))
}
