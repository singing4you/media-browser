// 书签脚本「存到 MediaTube」验证：在本地假作品页上运行书签脚本，检查
//   ① 页面上的链接 ② 页面自己「复制」到剪贴板的链接（三种复制方式）是否都存进了 JAV 资源库，
//   ③ 站点 CSP 禁止 fetch 发到本机时，是否能通过「新窗口桥接页」把数据送到。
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

// 动态导入：必须在设置 DB_PATH 之后再加载（配置与存储目录都跟着 DB_PATH 走）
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
const apiPort = apiServer.address().port
const apiBase = `http://127.0.0.1:${apiPort}`

// ---------------- 假作品页 ----------------
// 页面提供三种「复制」方式（真实站点用的是其中一种或几种）：writeText / write(ClipboardItem) / execCommand
const link = (code) => ({
  dom: `ed2k://|file|${code}.avi|1073741824|0123456789abcdef0123456789abcdef|/`,
  text: `ed2k://|file|${code}-CD2.avi|2147483648|abcdef0123456789abcdef0123456789|/\nmagnet:?xt=urn:btih:${'A'.repeat(40)}&dn=${code}.mp4`,
  item: `ed2k://|file|${code}-CD3.avi|3221225472|fedcba9876543210fedcba9876543210|/`,
  exec: `magnet:?xt=urn:btih:${'B'.repeat(40)}&dn=${code}-CD4.mp4`,
})
const page = (code, withLinks) => {
  const l = link(code)
  // 第一个页面带页面自带的初始数据（真实站点是 <script id="__LTX_INIT__">），第二个页面不带（测退回标题 / og:image）
  const init = withLinks
    ? `<script id="__LTX_INIT__" type="application/json">${JSON.stringify({
        code,
        firstPage: {
          items: [
            {
              code,
              title: 'テスト作品',
              title_zh: '测试作品（中文标题）',
              actors: ['演员A', '演员B'],
              date: '2025-04-16',
              maker: 'MOODYZ',
              cover: `http://127.0.0.1/init-cover-${code}.jpg`,
              link: '',
            },
          ],
        },
      })}</script>`
    : ''
  return `<!doctype html><html><head><meta charset="utf-8">
<title>${code} 测试作品 - Jasna-LTX 资源库</title>
<meta property="og:image" content="http://127.0.0.1/cover-${code}.jpg">
${init}
</head><body>
<h1>${code} 测试作品</h1>
${withLinks ? `<div class="links"><a id="dom-link" href="${l.dom}">复制 ed2k</a></div>` : '<div class="links">待确认</div>'}
<button id="copy-btn">复制 ed2k</button>
<button id="copy-item-btn">复制链接</button>
<button id="copy-exec-btn">复制磁力</button>
<button id="run-bm">运行书签</button>
<script>
// 用真实鼠标点这个按钮来运行书签脚本：和用户点书签一样带「用户手势」，弹窗才不会被拦
document.getElementById('run-bm').addEventListener('click', function () {
  ;(0, eval)(${JSON.stringify(bookmarkletSource)})
})
document.getElementById('copy-btn').addEventListener('click', function () {
  navigator.clipboard.writeText(${JSON.stringify(l.text)}).catch(function () {})
})
document.getElementById('copy-item-btn').addEventListener('click', function () {
  var blob = new Blob([${JSON.stringify(l.item)}], { type: 'text/plain' })
  navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]).catch(function () {})
})
document.getElementById('copy-exec-btn').addEventListener('click', function () {
  var area = document.createElement('textarea')
  area.value = ${JSON.stringify(l.exec)}
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  area.remove()
})
</script>
</body></html>`
}

// 列表页（女优页）：页面自带一批作品目录，页面上的「复制全部链接」一次复制多部作品的链接
const listPage = () => {
  // 链接名故意不带番号：每部作品前面有一行「番号 + 标题」，靠它归类（和真实站点的批量复制格式未知时一样测）
  const batch = [
    'AAA-001 作品A',
    `ed2k://|file|作品A-正片.avi|1073741824|0123456789abcdef0123456789abcdef|/`,
    `ed2k://|file|作品A-花絮.avi|2147483648|abcdef0123456789abcdef0123456789|/`,
    'BBB-002 作品B',
    `magnet:?xt=urn:btih:${'C'.repeat(40)}&dn=作品B.mp4`,
  ].join('\n')
  const catalog = [
    { code: 'AAA-001', title: '作品A', title_zh: '作品A（中文）', actors: ['三上悠亞'], date: '2020-12-04', cover: 'http://127.0.0.1/init-cover-AAA-001.jpg' },
    { code: 'BBB-002', title: '作品B', title_zh: '作品B（中文）', actors: ['三上悠亞'], date: '2021-01-05', cover: 'http://127.0.0.1/init-cover-BBB-002.jpg' },
  ]
  return `<!doctype html><html><head><meta charset="utf-8">
<title>三上悠亞 - Jasna-LTX 资源库</title>
<script id="__LTX_INIT__" type="application/json">${JSON.stringify({ actor: '三上悠亞', firstPage: { items: catalog } })}</script>
</head><body>
<h1>三上悠亞</h1>
<button id="batch-btn">复制全部链接</button>
<button id="run-bm">运行书签</button>
<script>
document.getElementById('run-bm').addEventListener('click', function () {
  ;(0, eval)(${JSON.stringify(bookmarkletSource)})
})
document.getElementById('batch-btn').addEventListener('click', function () {
  navigator.clipboard.writeText(${JSON.stringify(batch)}).catch(function () {})
})
</script>
</body></html>`
}

const pageServer = http.createServer((req, res) => {
  if (req.url.startsWith('/list/')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    res.end(listPage())
    return
  }
  const code = decodeURIComponent(req.url.split('/').pop() || 'TEST-001')
  // 模拟 ltxlib 的 CSP：connect-src 只允许自己 → 书签脚本的 fetch 会被页面拦掉，必须走「新窗口桥接页」。
  // （'unsafe-eval' 只是因为测试页用 eval 模拟「点书签」；用户点的书签不受页面 script-src 限制）
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy':
      "default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; connect-src 'self'; form-action 'self'; frame-src 'self'",
  })
  res.end(page(code, code !== 'EMPTY-002'))
})
pageServer.listen(0, '127.0.0.1')
await new Promise((resolve) => pageServer.once('listening', resolve))
const pagePort = pageServer.address().port
const pageBase = `http://127.0.0.1:${pagePort}`
updateSettings({ javImportOrigins: pageBase })

// ---------------- 转发代理：把书签脚本里写死的 127.0.0.1:3002 指到测试端口 ----------------
// （不改书签脚本本身，避免给线上代码留测试钩子；桥接页新窗口的请求也会经过这里）
const proxyServer = http.createServer((req, res) => {
  let target
  try {
    target = new URL(req.url)
  } catch {
    res.writeHead(400)
    res.end('bad request')
    return
  }
  const port = target.port === '3002' ? apiPort : Number(target.port) || 80
  const upstream = http.request(
    { host: target.hostname, port, path: target.pathname + target.search, method: req.method, headers: { ...req.headers, host: target.host } },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers)
      up.pipe(res)
    },
  )
  upstream.on('error', (error) => {
    res.writeHead(502)
    res.end(String(error.message))
  })
  req.pipe(upstream)
})
proxyServer.listen(0, '127.0.0.1')
await new Promise((resolve) => proxyServer.once('listening', resolve))
const proxyPort = proxyServer.address().port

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
  [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--window-size=1280,800',
    '--mute-audio',
    // 本机地址也走测试代理（默认 Chrome 会绕过代理直连本机）
    `--proxy-server=http://127.0.0.1:${proxyPort}`,
    '--proxy-bypass-list=<-loopback>',
    '--user-data-dir=' + path.join(os.tmpdir(), `cdp-jav-${Date.now()}`),
    'about:blank',
  ],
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
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  }
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++msgId
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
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
  const noteText = () => evaluate(`document.getElementById('__ltx_save_note')?.textContent || ''`)
  const library = async () => (await (await fetch(`${apiBase}/api/jav/videos`)).json()).items
  // 桥接页窗口是否还开着（保存完成后应自动关闭）
  const bridgeWindows = async () => (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json()).filter((t) => t.type === 'page' && t.url.includes('/api/jav/bridge')).length

  await send('Page.enable')
  await send('Runtime.enable')

  // ---- 1) 页面上已有链接：点书签后经桥接页入库（页面 CSP 拦掉了 fetch）----
  await send('Page.navigate', { url: `${pageBase}/movie/TEST-001` })
  await waitFor(`document.readyState === 'complete'`, 10000, 'page loaded')
  await click('#run-bm')
  const saved = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('已保存')`, 15000, 'saved note')
  check('页面 CSP 拦掉 fetch 后，经桥接页保存成功', saved, await noteText())
  let closed = false
  for (let i = 0; i < 25 && !closed; i++) {
    closed = (await bridgeWindows()) === 0
    if (!closed) await sleep(200)
  }
  check('桥接页保存后弹窗自动关闭', closed, `open=${await bridgeWindows()}`)
  let items = await library()
  check(
    '库里有 TEST-001，番号 / 标题 / 女优 / 日期 / 封面取自页面初始数据',
    items.length === 1 &&
      items[0].code === 'TEST-001' &&
      items[0].title === '测试作品（中文标题）' &&
      items[0].actors.join() === '演员A,演员B' &&
      items[0].date === '2025-04-16' &&
      items[0].cover.endsWith('init-cover-TEST-001.jpg'),
    JSON.stringify(items[0] && { code: items[0].code, title: items[0].title, actors: items[0].actors, date: items[0].date, cover: items[0].cover, links: items[0].links.length }),
  )
  check('ed2k 链接解析出名称与大小', items[0]?.links[0]?.type === 'ed2k' && items[0].links[0].label === 'TEST-001.avi' && items[0].links[0].size === 1073741824)

  // ---- 2) 页面自己的「复制」按钮：点一下就入库（三种复制方式都覆盖）----
  await click('#copy-btn')
  const afterCopy = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('库内共 1 部 / 3 条')`, 15000, 'copy saved')
  check('writeText 复制的内容自动入库', afterCopy, await noteText())
  await click('#copy-item-btn')
  const afterItem = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('库内共 1 部 / 4 条')`, 15000, 'clipboard item saved')
  check('write(ClipboardItem) 复制的内容自动入库', afterItem, await noteText())
  await click('#copy-exec-btn')
  const afterExec = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('库内共 1 部 / 5 条')`, 15000, 'execCommand saved')
  check('execCommand 复制的内容自动入库', afterExec, await noteText())
  items = await library()
  const kinds = (items[0]?.links || []).map((l) => l.type).sort().join()
  check('共 5 条链接（1 条来自页面、4 条来自三种复制）', items[0]?.links.length === 5 && kinds === 'ed2k,ed2k,ed2k,magnet,magnet', kinds)
  const magnets = (items[0]?.links || []).filter((l) => l.type === 'magnet').map((l) => l.label).sort().join()
  check('磁力解析出 InfoHash 与名称', magnets === 'TEST-001-CD4.mp4,TEST-001.mp4', magnets)

  // ---- 3) 页面没有明文链接：书签提示「已就绪」，复制后照常入库 ----
  await send('Page.navigate', { url: `${pageBase}/movie/EMPTY-002` })
  await waitFor(`document.readyState === 'complete'`, 10000, 'page 2 loaded')
  await click('#run-bm')
  const ready = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('已就绪')`, 10000, 'ready note')
  check('没有明文链接时提示「已就绪」', ready, await noteText())
  check('此时库里没有新增', (await library()).length === 1)
  await click('#copy-btn')
  const second = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('库内共 2 部 / 7 条')`, 15000, 'second saved')
  check('复制后第二部作品入库', second, await noteText())
  items = await library()
  const empty = items.find((item) => item.code === 'EMPTY-002')
  check(
    '没有初始数据时退回页面标题 / og:image',
    Boolean(empty) && empty.links.length === 2 && empty.title === 'EMPTY-002 测试作品' && empty.cover.endsWith('cover-EMPTY-002.jpg') && empty.source.endsWith('/movie/EMPTY-002'),
    JSON.stringify(empty && { code: empty.code, title: empty.title, cover: empty.cover, links: empty.links.length }),
  )

  // ---- 4) 列表页「复制全部链接」：一次复制多部作品的链接 → 按番号拆成多条，并用页面目录补全信息 ----
  await send('Page.navigate', { url: `${pageBase}/list/actress` })
  await waitFor(`document.readyState === 'complete'`, 10000, 'list page loaded')
  await click('#run-bm')
  const readyList = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('已就绪')`, 10000, 'ready note (list)')
  check('列表页没有明文链接时提示「已就绪」', readyList, await noteText())
  await click('#batch-btn')
  const batchSaved = await waitFor(`document.getElementById('__ltx_save_note')?.textContent.includes('库内共 4 部 / 10 条链接')`, 15000, 'batch saved')
  check('「复制全部链接」后按番号拆成 2 部作品入库', batchSaved, await noteText())
  items = await library()
  const aaa = items.find((item) => item.code === 'AAA-001')
  const bbb = items.find((item) => item.code === 'BBB-002')
  check(
    '批量导入：每部作品的链接数正确，标题 / 封面 / 女优来自页面目录',
    Boolean(aaa) &&
      Boolean(bbb) &&
      aaa.links.length === 2 &&
      bbb.links.length === 1 &&
      aaa.title === '作品A（中文）' &&
      bbb.title === '作品B（中文）' &&
      aaa.cover.endsWith('init-cover-AAA-001.jpg') &&
      aaa.actors.join() === '三上悠亞',
    JSON.stringify({ aaa: aaa && { title: aaa.title, cover: aaa.cover, actors: aaa.actors, links: aaa.links.length }, bbb: bbb && { title: bbb.title, links: bbb.links.length } }),
  )
  check('列表页自身的标题不会被当成作品标题', items.every((item) => item.title !== '三上悠亞'))
} finally {
  chrome.kill()
  apiServer.close()
  pageServer.close()
  proxyServer.close()
}

console.log(`\nRESULT pass=${pass} fail=${fail}`)
fs.rmSync(tmp, { recursive: true, force: true })
process.exit(fail > 0 ? 1 : 0)
