// 探测脚本：打开真实的 Chrome 窗口（独立资料目录，不碰你平时的浏览器），由你自己浏览到 ltxlib 的女优列表页，
// 把当前页面的结构（女优链接、按钮文字、分页控件、页面自带数据的字段）导出成 JSON，供写自动化脚本用。
//
// 用法：
//   node scripts/jav-browser-probe.mjs               交互模式：每按一次回车导出当前页面，输入 q 回车结束
//   node scripts/jav-browser-probe.mjs --auto 10     自动模式：每 10 秒导出一次当前页面（同一个地址只留最新一份）
//   可选：起始地址（默认 https://ltxlib.dpdns.org/）；环境变量 CHROME_PATH / JAV_PROBE_PORT
//
// 边界：只读当前页面的 DOM；不访问站点的任何接口；不伪装 UA、不做反检测处理；不点击、不翻页。
// 登录 / Cloudflare 验证都由你自己在窗口里完成；资料目录保留在 server/data/jav-browser-profile，下次复用登录态。
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const DEBUG_PORT = Number(process.env.JAV_PROBE_PORT) || 9333
const PROFILE_DIR = path.resolve('server/data/jav-browser-profile')
const OUT_FILE = path.resolve('logs/jav-probe.json')
const AUTO_MAX_MS = 30 * 60 * 1000

const args = process.argv.slice(2)
const autoIndex = args.indexOf('--auto')
const AUTO_SECONDS = autoIndex >= 0 ? Math.max(3, Number(args[autoIndex + 1]) || 10) : 0
const START_URL =
  args.find((arg, index) => !arg.startsWith('--') && (autoIndex < 0 || index !== autoIndex + 1)) ||
  'https://ltxlib.dpdns.org/'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function getPageWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      const page = (await res.json()).find((target) => target.type === 'page')
      if (page) return page.webSocketDebuggerUrl
    } catch {
      /* CDP 还没起来 */
    }
    await sleep(500)
  }
  throw new Error(`CDP 没起来（端口 ${DEBUG_PORT}）：确认没有别的 Chrome 占用，或换 JAV_PROBE_PORT`)
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl)
    ws.onopen = () => resolve(ws)
    ws.onerror = reject
  })
}

function createSender(ws) {
  let msgId = 0
  const pending = new Map()
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  }
  return (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++msgId
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
}

// 在页面里执行：把当前页面的结构整理成对象（函数体会被原样注入页面）
function dumpPage() {
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
  const cls = (el) => String(el.className || '').slice(0, 80)
  const anchors = [...document.querySelectorAll('a[href]')].map((a) => ({
    href: a.getAttribute('href'),
    text: text(a).slice(0, 60),
    cls: cls(a),
  }))
  const clickable = [
    ...document.querySelectorAll('button, [role="button"], summary, [onclick], input[type="button"], input[type="submit"]'),
  ].map((el) => ({
    tag: el.tagName.toLowerCase(),
    text: String(el.value || text(el)).slice(0, 40),
    aria: el.getAttribute('aria-label') || '',
    cls: cls(el),
    disabled: Boolean(el.disabled),
  }))
  // 带这些字样的叶子节点：批量 / 复制 / 翻页 / 女优列表入口
  const keyword = /批量|复制|下一页|下一頁|上一页|上一頁|更多|加载|全部|女优|演员|演員|分页|頁|page|next/i
  const hits = [...document.querySelectorAll('body *')]
    .filter((el) => el.children.length === 0 && keyword.test(text(el)))
    .map((el) => ({
      tag: el.tagName.toLowerCase(),
      text: text(el).slice(0, 60),
      cls: cls(el),
      parent: `${el.parentElement ? el.parentElement.tagName.toLowerCase() : ''}.${el.parentElement ? cls(el.parentElement) : ''}`,
    }))
    .slice(0, 200)
  let init = null
  const initEl = document.getElementById('__LTX_INIT__')
  if (initEl) {
    try {
      const data = JSON.parse(initEl.textContent || initEl.innerText || '')
      const items = (data.firstPage && data.firstPage.items) || []
      init = {
        keys: Object.keys(data),
        firstPageKeys: data.firstPage ? Object.keys(data.firstPage) : null,
        itemCount: items.length,
        sampleItems: items.slice(0, 2).map((item) => ({ ...item })),
      }
    } catch (error) {
      init = { parseError: String(error) }
    }
  }
  return {
    url: location.href,
    title: document.title,
    anchorCount: anchors.length,
    actorAnchors: anchors.filter((a) => /actor=/.test(a.href)).slice(0, 400),
    movieAnchors: anchors.filter((a) => /\/movie\//.test(a.href)).slice(0, 60),
    otherAnchors: anchors.filter((a) => !/actor=|\/movie\//.test(a.href)).slice(0, 150),
    clickable: clickable.slice(0, 300),
    keywordHits: hits,
    init,
  }
}

async function main() {
  if (!fs.existsSync(CHROME)) throw new Error(`找不到 Chrome：${CHROME}（用环境变量 CHROME_PATH 指定）`)
  fs.mkdirSync(PROFILE_DIR, { recursive: true })
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })

  const chrome = spawn(
    CHROME,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1500,950',
      START_URL,
    ],
    { stdio: 'ignore' },
  )

  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    try {
      // 让 Chrome 正常退出，资料目录里的登录态才会落盘
      const version = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json()
      const browser = await connect(version.webSocketDebuggerUrl)
      browser.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
    } catch {
      chrome.kill()
    }
    setTimeout(() => process.exit(0), 1500)
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())

  const ws = await connect(await getPageWsUrl())
  const send = createSender(ws)

  const dumps = new Map() // 地址 → 最近一次导出
  const dumpOnce = async () => {
    const response = await send('Runtime.evaluate', {
      expression: `(${dumpPage.toString()})()`,
      returnByValue: true,
    })
    if (response.result?.exceptionDetails) {
      console.log('导出失败：', JSON.stringify(response.result.exceptionDetails).slice(0, 300))
      return
    }
    const dump = { at: new Date().toISOString(), ...response.result.result.value }
    dumps.set(dump.url, dump)
    const tmp = `${OUT_FILE}.tmp`
    fs.writeFileSync(tmp, JSON.stringify([...dumps.values()], null, 2))
    fs.renameSync(tmp, OUT_FILE)
    console.log(
      `[${dump.at}] ${dump.url} | 女优链接 ${dump.actorAnchors.length} | 作品链接 ${dump.movieAnchors.length} | 可点击 ${dump.clickable.length} | 已存 ${dumps.size} 个页面`,
    )
  }

  console.log('Chrome 窗口已打开。请在那个标签页里正常浏览（登录 / 过验证由你自己完成）。')
  console.log(`导出文件：${OUT_FILE}`)

  if (AUTO_SECONDS > 0) {
    const started = Date.now()
    while (!closing && Date.now() - started < AUTO_MAX_MS) {
      await dumpOnce()
      await sleep(AUTO_SECONDS * 1000)
    }
  } else {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
    for (;;) {
      const answer = (await new Promise((resolve) => rl.question('回车 = 导出当前页面；q 回车 = 结束：', resolve))).trim().toLowerCase()
      if (answer === 'q') break
      await dumpOnce()
    }
    rl.close()
  }
  ws.close()
  await shutdown()
}

main().catch((error) => {
  console.error('[jav-probe] Error:', error)
  process.exit(1)
})
