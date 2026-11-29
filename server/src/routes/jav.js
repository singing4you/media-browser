// =============================================================================
// JAV 元数据路由：状态 / 手动触发 / 重试 / 单个视频的元数据
// =============================================================================

import normalizePath from 'normalize-path'
import { asyncHandler } from '../lib/http.js'
import { isPathAllowed } from '../lib/media.js'
import * as db from '../db/index.js'
import {
  getJavServiceStatus,
  enqueueUnscrapedVideos,
  retryFailedJav,
  rescrapeJavCode,
  rescrapeVideoPath,
} from '../lib/jav.js'

export default function (app) {
  // 队列 / 统计状态（设置面板与调试用）
  app.get('/api/jav/status', asyncHandler(async (req, res) => {
    res.json({ success: true, ...getJavServiceStatus() })
  }))

  // 立刻识别 + 重新排队（扫描后也会自动调用）
  app.post('/api/jav/scan', asyncHandler(async (req, res) => {
    const result = enqueueUnscrapedVideos()
    res.json({ success: true, ...result, status: getJavServiceStatus() })
  }))

  // 重试所有失败番号
  app.post('/api/jav/retry', asyncHandler(async (req, res) => {
    const result = retryFailedJav()
    res.json({ success: true, ...result, status: getJavServiceStatus() })
  }))

  // 重新抓取指定番号
  app.post('/api/jav/rescrape-code', asyncHandler(async (req, res) => {
    const code = String(req.body?.code || '').trim()
    if (!code) return res.status(400).json({ success: false, error: '缺少 code' })
    const result = rescrapeJavCode(code)
    res.json({ success: true, ...result, status: getJavServiceStatus() })
  }))

  // 重新抓取某个视频（按路径；文件名识别不出番号时返回可读错误）
  app.post('/api/jav/rescrape', asyncHandler(async (req, res) => {
    const filePath = normalizePath(String(req.body?.path || '').trim())
    if (!filePath) return res.status(400).json({ success: false, error: '缺少 path' })
    if (!isPathAllowed(filePath)) return res.status(403).json({ success: false, error: 'Access denied' })
    const result = rescrapeVideoPath(filePath)
    res.json({ success: true, ...result, status: getJavServiceStatus() })
  }))

  // 单个视频的 JAV 元数据（右键「JAV 信息」弹窗用）
  app.get('/api/jav/info', asyncHandler(async (req, res) => {
    const filePath = normalizePath(String(req.query.path || '').trim())
    if (!filePath) return res.status(400).json({ success: false, error: '缺少 path' })
    if (!isPathAllowed(filePath)) return res.status(403).json({ success: false, error: 'Access denied' })
    const info = db.getVideoJavInfo(filePath)
    if (!info) return res.status(404).json({ success: false, error: '视频不存在' })
    res.json({ success: true, ...info })
  }))
}
