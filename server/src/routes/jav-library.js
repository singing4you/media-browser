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
import { allowJavCoverUrls } from '../lib/madouqu.js'
import { getCollectStatus, startCollect, stopCollect } from '../lib/jav-collect.js'

// 本机前端（开发服务器 localhost:5173 等）与本机脚本发出的请求一律放行
function isLocalOrigin(origin) {
  try {
    const { hostname } = new URL(origin)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]'
  } catch {
    return false
  }
}

// 只接受白名单站点的跨站导入（无 Origin 的本机请求放行：curl / 本地脚本）
function checkOrigin(req, res, next) {
  const origin = req.headers.origin
  if (!origin || isLocalOrigin(origin)) return next()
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

// 允许用书签脚本导入的站点来源（与 checkOrigin 同一份白名单）
function allowedOrigins() {
  return String(getSettings().javImportOrigins || '')
    .split(/[,，\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

// 桥接页：书签脚本在 ltxlib 这类站点上不能用 fetch 发到本机（站点的 CSP `connect-src` 只允许它自己），
// 但可以开一个新窗口打开本机的这个页面，再由书签脚本用 postMessage 把数据交给它；
// 桥接页与后端同源，由它把数据 POST 给导入接口，结果再通过 postMessage 回传给书签脚本。
// 页面本身不发起任何外部请求，只接受白名单来源发来的消息。
function bridgePage() {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>存到 MediaTube</title>
<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#161823;color:#e8e8ec;font:14px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}
#box{max-width:320px;padding:16px 20px;border-radius:12px;background:#1e1f29;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,.4)}</style>
</head><body><div id="box">正在保存到 MediaTube…</div>
<script>
(function () {
  var box = document.getElementById('box');
  var allowed = ${JSON.stringify(allowedOrigins())};
  function reply(data) { try { if (window.opener) window.opener.postMessage(data, '*'); } catch (error) { /* 忽略 */ } }
  window.addEventListener('message', function (event) {
    if (allowed.indexOf('*') === -1 && allowed.indexOf(event.origin) === -1) return;
    var data = event.data;
    if (!data || data.type !== 'jav-import') return;
    var count = data.payload && data.payload.items ? data.payload.items.length : 0;
    fetch('/api/jav/import', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(data.payload) })
      .then(function (res) { return res.json().then(function (body) { return { ok: res.ok, status: res.status, body: body }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error(res.body.error || 'HTTP ' + res.status);
        var added = (res.body.imported || 0) + (res.body.updated || 0);
        box.textContent = '已保存 ' + added + ' 部作品到 MediaTube（库内共 ' + res.body.total + ' 部 / ' + res.body.links + ' 条链接）';
        reply({ type: 'jav-import-result', ok: true, added: added, total: res.body.total, links: res.body.links });
        setTimeout(function () { window.close(); }, 1500);
      })
      .catch(function (error) {
        box.textContent = '保存失败：' + error.message;
        reply({ type: 'jav-import-result', ok: false, error: String(error.message) });
      });
  });
  reply({ type: 'jav-bridge-ready' });
})();
</script></body></html>`
}

export default function (app) {
  // 全部作品（可带 q= 关键词）
  app.get('/api/jav/videos', asyncHandler(async (req, res) => {
    const items = listItems(req.query.q || '')
    // 封面走共用的图片代理：把库里封面用到的图床域名放行（本机 / 内网地址除外）
    allowJavCoverUrls(items.map((item) => item.cover))
    res.json({ success: true, items, ...getStats() })
  }))

  // 导入：body { items: [{ code, title, cover, actors, date, source, links }] } 或 { text: '链接文本' }
  app.post('/api/jav/import', checkOrigin, asyncHandler(async (req, res) => {
    const body = readBody(req)
    if (typeof body.text === 'string') {
      const result = importText(body.text, { source: body.source || '' })
      allowJavCoverUrls(listItems().map((item) => item.cover))
      res.json({ success: true, ...result })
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
    const result = importItems(body.items, { source: body.source || '', catalog: body.catalog })
    allowJavCoverUrls(listItems().map((item) => item.cover))
    res.json({ success: true, ...result })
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

  // 一键采集（界面触发浏览器自动化脚本；后端自己不访问 JAV 站点）
  app.get('/api/jav/collect/status', asyncHandler(async (req, res) => {
    res.json({ success: true, ...getCollectStatus() })
  }))

  // 启动：已在跑就原样返回状态（同一时间只允许一个采集进程）
  app.post('/api/jav/collect/start', checkOrigin, asyncHandler(async (req, res) => {
    const result = startCollect()
    res.json({ success: true, started: result.started, reason: result.reason || '', ...result.status })
  }))

  // 停止：结束采集进程并让 Chrome 正常退出（进度按女优落盘，不会丢）
  app.post('/api/jav/collect/stop', checkOrigin, asyncHandler(async (req, res) => {
    res.json({ success: true, ...(await stopCollect()) })
  }))

  // 书签脚本源码（资源页里展示给用户复制成书签）
  app.get('/api/jav/bookmarklet', (req, res) => {
    const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'ltxlib-bookmarklet.js')
    res.type('text/plain; charset=utf-8').send(fs.readFileSync(file, 'utf8'))
  })

  // 桥接页（见 bridgePage 的说明）
  app.get('/api/jav/bridge', (req, res) => {
    res.type('text/html; charset=utf-8').send(bridgePage())
  })
}
