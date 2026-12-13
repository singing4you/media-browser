// =============================================================================
// JAV 资源库路由：列出 / 导入 / 删除本地保存的 JAV 作品与链接。
// 导入来源只有两种：① 用户在浏览器里运行的书签脚本（把页面上已显示的链接发过来）；
// ② 在资源页里粘贴文本。后端不主动访问任何 JAV 站点。
// =============================================================================

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { asyncHandler } from '../lib/http.js'
import {
  importItems,
  importText,
  listItems,
  removeItem,
  clearItems,
  getStats,
  MAX_LINKS_PER_REQUEST,
} from '../lib/jav-library.js'
import { getSettings } from '../lib/settings.js'

// 只接受白名单站点的跨站导入（无 Origin 的本机请求放行：curl / 本地脚本）
function checkOrigin(req, res, next) {
  const origin = req.headers.origin
  if (!origin) return next()
  const allowed = String(getSettings().javImportOrigins || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
  if (allowed.includes('*') || allowed.includes(origin)) return next()
  res.status(403).json({
    success: false,
    error: `不允许来自 ${origin} 的导入（可在 server/data/settings.json 的 javImportOrigins 里加入该站点）`,
  })
}

// 请求体：application/json（走全局解析，100KB 上限）或 text/plain（app.js 里单独放开到 5MB）
function readBody(req) {
  if (typeof req.body === 'string') {
    const text = req.body.trim()
    if (text.startsWith('{')) {
      try {
        return JSON.parse(text)
      } catch {
        return { text }
      }
    }
    return { text }
  }
  return req.body && typeof req.body === 'object' ? req.body : {}
}

export default function (app) {
  // 全部作品（可带 q= 关键词）
  app.get('/api/jav/videos', asyncHandler(async (req, res) => {
    const items = listItems(req.query.q || '')
    res.json({ success: true, items, ...getStats() })
  }))

  // 导入：body { items: [{ code, title, cover, actors, date, source, links }] } 或 { text: '链接文本' }
  app.post('/api/jav/import', checkOrigin, asyncHandler(async (req, res) => {
    const body = readBody(req)
    if (typeof body.text === 'string') {
      res.json({ success: true, ...importText(body.text, { source: body.source || '' }) })
      return
    }
    if (!Array.isArray(body.items)) {
      res.status(400).json({ success: false, error: '请求体需要是 { items: [...] } 或 { text: "..." }' })
      return
    }
    if (body.items.length > MAX_LINKS_PER_REQUEST) {
      res.status(413).json({ success: false, error: `一次最多导入 ${MAX_LINKS_PER_REQUEST} 条记录` })
      return
    }
    res.json({ success: true, ...importItems(body.items, { source: body.source || '' }) })
  }))

  // 删除一部作品（返回删除的作品数：1 或 0）
  app.delete('/api/jav/videos/:key', asyncHandler(async (req, res) => {
    const removed = removeItem(req.params.key)
    res.json({ success: removed > 0, removed, ...getStats() })
  }))

  // 清空全部
  app.delete('/api/jav/videos', asyncHandler(async (req, res) => {
    res.json({ success: true, removed: clearItems(), ...getStats() })
  }))

  // 书签脚本源码（资源页里展示给用户复制成书签）
  app.get('/api/jav/bookmarklet', (req, res) => {
    const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'ltxlib-bookmarklet.js')
    res.type('text/plain; charset=utf-8').send(fs.readFileSync(file, 'utf8'))
  })
}
