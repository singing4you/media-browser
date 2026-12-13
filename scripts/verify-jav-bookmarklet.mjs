// 书签脚本「存到 MediaTube」验证：在本地假作品页（另一个端口，模拟跨源）里运行书签脚本，
// 检查 ① 页面上的链接 ② 页面自己「复制」到剪贴板的链接 是否都存进了 JAV 资源库。
// 不访问任何真实站点；用临时 DB_PATH，不碰真实数据。
// 用法：node scripts/verify-jav-bookmarklet.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = path.join(os.tmpdir(), `jav-bm-${Date.now()}`)
fs.mkdirSync(tmp, { recursive: true })
process.env.DB_PATH = path.join(tmp, 'test.db')

const express = (await import('express')).default
const cors = (await import('cors')).default
const { default: javLibraryRoutes } = await import(pathToFileURL(path.join(root, 'server/src/routes/jav-library.js')).href)
const { updateSettings } = await import(pathToFileURL(path.join(root, 'server/src/lib/settings.js')).href)
const bookmarkletSource = fs.readFileSync(path.join(root, 'server/src/assets/ltxlib-bookmarklet.js'), 'utf8')

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const DEBUG_PORT = 9238
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let pass = 0
let fail = 0
function check(name, cond, extra = '') {
  if (cond) {
    console.log('PASS ', name, extra)
    pass++
  } else {
    console.log('FAIL ', name, extra)
    fail++
  }
}

// ---------------- API 服务（与 app.js 相同的中间件顺序）----------------
const api = express()
api.use('/api/jav/import', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Private-Network', 'true')
  next()
})
api.use('/api/jav/import', express.text({ type: 'text/plain', limit: '5mb' }))
api.use(cors({ origin: '*', methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'Range'] }))
api.use(express.json())
javLibraryRoutes(api)
const apiServer = api.listen(0, '127.0.0.1')
await new Promise((resolve) => apiServer.once('listening', resolve))
const apiBase = `http://127.0.0.1:${apiServer.address().port}`

// ---------------- 假作品页 ----------------
const ED2K_A = 'ed2k://|file|TEST-001.avi|1073741824|0123456789abcdef0123456789abcdef|/'
const ED2K_B = 'ed2k://|file|TEST-001-CD2.avi|2147483648|abcdef0123456789abcdef0123456789|/'
const MAGNET_B = 'magnet:?xt=urn:btih:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA&dn=TEST-001.mp4'
const page = (code, withLinks) => `<!doctype html><html><head><meta charset="utf-8">
<title>${code} 测试作品 - Jasna-LTX 资源库</title>
<meta property="og:image" content="http://127.0.0.1/cover-${code}.jpg">
</head><body>
<h1>${code} 测试作品</h1>
${withLinks ? `<div class="links"><a id="dom-link" href="${ED2K_A}">复制 ed2k</a></div>` : '<div class="links">待确认</div>'}
<button id="copy-btn">复制 ed2k</button>
<script>
document.getElementById('copy-btn').addEventListener('click', function () {
  navigator.clipboard.writeText(${JSON.stringify(`${ED2K_B}\n${MAGNET_B}`)}).catch(function () {})
})
</script>
</body></html>`

const pageServer = http.createServer((req, res) => {
  const code = decodeURIComponent(req.url.split('/').pop() || 'TEST-001')
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(page(code, code !== 'EMPTY-002'))
})
pageServer.listen(0, '127.0.0.1')
await new Promise((resolve) => pageServer.once('listening', resolve))
const pageBase = `http://127.0.0.1:${pageServer.address().port}`
updateSettings({ javImportOrigins: pageBase })

// ---------------- 浏览器 ----------------
async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      const target = (await res.json()).find((t) => t.type === 'page')
      if (target) return target.webSocketDebuggerUrl
    } catch {
      /* CDP 还没起来 */
    }
    await sleep(500)
  }
  throw new Error('CDP not ready')
}

const chrome = spawn(
  CHROME,
  ['--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, '--window-size=1280,800', '--mute-audio', '--user-data-dir=' + path.join(os.tmpdir(), `cdp-jav-${Date.now()}`), 'about:blank'],
  { stdio: 'ignore' },
)

try {
  const ws = new WebSocket(await getWsUrl())
  await new Promise((resolve, reject) => {
    ws.onopen = resolve
    ws.onerror = reject
  })
  let msgId = 0
  const pending = new Map()
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++msgId
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
      return
    }
    // 书签脚本里写死的是本机 3002 端口；测试用的 API 在随机端口上，这里把请求改写过去
    // （不改书签脚本本身，避免给线上代码留测试钩子）
    if (msg.method === 'Fetch.requestPaused') {
      void send('Fetch.continueRequest', {
        requestId: msg.params.requestId,
        url: msg.params.request.url.replace('http://127.0.0.1:3002', apiBase),
      })
    }
  }
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400))
    return r.result?.result?.value
  }
  const waitFor = async (expression, timeoutMs, label) => {
    const started = Date.now()
    while (Date.now() - started < timeoutMs) {
      if (await evaluate(expression)) return true
      await sleep(200)
    }
    console.log(`TIMEOUT waiting: ${label}`)
    return false
  }
  const click = async (selector) => {
    const point = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    if (!point) throw new Error(`click target not found: ${selector}`)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 })
  }
  const library = async () => (await (await fetch(`${apiBase}/api/jav/videos`)).json()).items

  await send('Page.enable')
  await send('Runtime.enable')
  await send('Fetch.enable', { patterns: [{ urlPattern: 'http://127.0.0.1:3002/api/jav/import' }] })

  // ---- 1) 页面上已有链接：运行书签后直接入库 ----
  await send('Page.navigate', { url: `${pageBase}/movie/TEST-001` })
  await waitFor(`document.readyState === 'complete'`, 10000, 'page loaded')
  await evaluate(bookmarkletSource)
  const saved = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('已保存')`, 10000, 'saved note')
  check('运行书签后页面上的链接已保存', saved, await evaluate(`document.getElementById('__ltx_save_note')?.textContent || ''`))
  let items = await library()
  check('库里有 TEST-001，番号 / 标题 / 封面正确', items.length === 1 && items[0].code === 'TEST-001' && items[0].title === 'TEST-001 测试作品' && items[0].cover.endsWith('cover-TEST-001.jpg'), JSON.stringify(items[0] && { code: items[0].code, title: items[0].title, links: items[0].links.length }))
  check('ed2k 链接解析出名称与大小', items[0]?.links[0]?.type === 'ed2k' && items[0].links[0].label === 'TEST-001.avi' && items[0].links[0].size === 1073741824)

  // ---- 2) 页面自己的「复制」按钮：点一下就入库 ----
  await click('#copy-btn')
  const afterCopy = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('库内共 1 部 / 3 条')`, 10000, 'copy saved')
  check('点「复制 ed2k」后复制的内容自动入库', afterCopy, await evaluate(`document.getElementById('__ltx_save_note')?.textContent || ''`))
  items = await library()
  const kinds = (items[0]?.links || []).map((l) => l.type).sort().join()
  check('共 3 条链接（1 条来自页面、2 条来自复制）', items[0]?.links.length === 3 && kinds === 'ed2k,ed2k,magnet', kinds)
  const magnet = items[0]?.links.find((l) => l.type === 'magnet')
  check('磁力解析出 InfoHash 与名称', magnet?.infoHash === 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' && magnet?.label === 'TEST-001.mp4')

  // ---- 3) 页面没有明文链接：书签提示「已就绪」，复制后照常入库 ----
  await send('Page.navigate', { url: `${pageBase}/movie/EMPTY-002` })
  await waitFor(`document.readyState === 'complete'`, 10000, 'page 2 loaded')
  await evaluate(bookmarkletSource)
  const ready = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('已就绪')`, 10000, 'ready note')
  check('没有明文链接时提示「已就绪」', ready, await evaluate(`document.getElementById('__ltx_save_note')?.textContent || ''`))
  check('此时库里没有新增', (await library()).length === 1)
  await click('#copy-btn')
  const second = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('库内共 2 部')`, 10000, 'second saved')
  check('复制后第二部作品入库', second, await evaluate(`document.getElementById('__ltx_save_note')?.textContent || ''`))
  items = await library()
  check('第二部按番号归类', items.some((item) => item.code === 'EMPTY-002'), items.map((i) => i.code).join())
} finally {
  chrome.kill()
  apiServer.close()
  pageServer.close()
}

console.log(`\nRESULT pass=${pass} fail=${fail}`)
fs.rmSync(tmp, { recursive: true, force: true })
process.exit(fail > 0 ? 1 : 0)
