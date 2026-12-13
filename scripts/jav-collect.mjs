// =============================================================================
// JAV 链接采集：在你自己的 Chrome 窗口里逐个女优点「批量操作 → 复制全部链接」，把链接存到本机。
//
// 用法：
//   node scripts/jav-collect.mjs                  采集全部女优（采过的跳过，可随时中断后重跑续采）
//   node scripts/jav-collect.mjs --limit 20       只采前 20 个还没采过的女优
//   node scripts/jav-collect.mjs --gap 5,9        每个女优之间随机等 5~9 秒（默认 4,7）
//   node scripts/jav-collect.mjs --redo 三上悠亞   重采指定女优（可写多个名字）
//   node scripts/jav-collect.mjs --tail 20        只采列表最后 20 个女优（作品最少的那些）
//   node scripts/jav-collect.mjs --no-import      只写本地文件，不往后端资源库导入
//
// 产出：
//   jav-library/actresses/<女优>.txt    每个女优一个文件，一行一条链接
//   jav-library/index.json              女优清单与统计
//   server/data/jav-collect-state.json  断点续跑用
//   logs/jav-collect.log                运行日志
//
// 边界：
//   - 真实 Chrome 有头窗口 + 独立资料目录（server/data/jav-browser-profile）；不伪装 UA、不做反检测、不绕验证码。
//   - 只点「批量操作」和「复制全部链接」；绝不点「全部添加到下载」「批量设为已下载」（那会改动站点上的账号数据）。
//   - 不访问站点的任何接口、不解密任何东西；只读页面已经显示的内容和页面自己复制出来的文本。
//   - 遇到 Cloudflare 验证 / 年龄确认页就停下来等你处理，重跑时从断点继续。
// =============================================================================

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const DEBUG_PORT = Number(process.env.JAV_COLLECT_PORT) || 9334
const SITE = 'https://ltxlib.dpdns.org'
const PROFILE_DIR = path.resolve('server/data/jav-browser-profile')
const OUT_DIR = path.resolve('jav-library')
const ACTRESS_DIR = path.join(OUT_DIR, 'actresses')
const INDEX_FILE = path.join(OUT_DIR, 'index.json')
const STATE_FILE = path.resolve('server/data/jav-collect-state.json')
const LOG_FILE = path.resolve('logs/jav-collect.log')
const PID_FILE = path.resolve('logs/jav-collect.pid')
const IMPORT_URL = process.env.JAV_IMPORT_URL || 'http://127.0.0.1:3002/api/jav/import'

// ---- 参数 ----
const argv = process.argv.slice(2)
const flagIndex = (name) => argv.indexOf(name)
const LIMIT = flagIndex('--limit') >= 0 ? Math.max(1, Number(argv[flagIndex('--limit') + 1]) || 0) : 0
const GAP = (flagIndex('--gap') >= 0 ? String(argv[flagIndex('--gap') + 1]) : '4,7').split(',').map(Number)
const GAP_MIN = Math.max(1, GAP[0] || 4)
const GAP_MAX = Math.max(GAP_MIN, GAP[1] || GAP_MIN)
const NO_IMPORT = argv.includes('--no-import')
const TAIL = flagIndex('--tail') >= 0 ? Math.max(1, Number(argv[flagIndex('--tail') + 1]) || 0) : 0
const REDO = new Set()
if (flagIndex('--redo') >= 0) {
  for (let i = flagIndex('--redo') + 1; i < argv.length && !argv[i].startsWith('--'); i++) REDO.add(argv[i])
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const log = (line) => {
  const text = `[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${line}`
  console.log(text)
  try {
    fs.appendFileSync(LOG_FILE, `${text}\n`)
  } catch {
    /* 日志写不进去不影响采集 */
  }
}
const writeAtomic = (file, content) => {
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, content)
  fs.renameSync(tmp, file)
}
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

// 记下自己的 PID：界面里的「一键爬取 / 停止」和 scripts/jav-collect-stop.mjs 都靠它找到本进程
try {
  fs.mkdirSync(path.dirname(PID_FILE), { recursive: true })
  fs.writeFileSync(PID_FILE, String(process.pid))
} catch {
  /* 写不了不影响采集 */
}

// ---- 链接解析 ----
const LINK_RE = /magnet:\?[^\s"'<>]+|ed2k:\/\/[^\s"'<>]+/gi

function parseLinks(text) {
  const out = []
  for (const line of String(text || '').split(/\r?\n/)) {
    const matched = line.match(LINK_RE)
    if (matched && !out.includes(matched[0])) out.push(matched[0])
  }
  return out
}

function linkName(url) {
  if (/^magnet:/i.test(url)) {
    try {
      return new URL(url).searchParams.get('dn') || ''
    } catch {
      return ''
    }
  }
  const parts = url.split('|')
  try {
    return decodeURIComponent(parts[2] || '')
  } catch {
    return parts[2] || ''
  }
}

// 链接名里的番号：比后端自己的规则宽松一点（允许数字前缀，如 S2MBD-001）
function codeOf(url) {
  const matched = /([A-Za-z0-9]{2,12}-\d{2,6})(?!\d)/.exec(linkName(url))
  return matched ? matched[1].toUpperCase() : ''
}

function safeFileName(name, used) {
  const base = name.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || '未命名'
  let file = base
  for (let n = 2; used.has(file.toLowerCase()); n++) file = `${base} (${n})`
  used.add(file.toLowerCase())
  return file
}

// ---- 注入页面的辅助函数（只读 DOM + 挂钩剪贴板写入）----
function pageHelpers() {
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
  const rectOf = (el) => {
    const r = el.getBoundingClientRect()
    return {
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      visible: r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth,
    }
  }
  window.__copied = window.__copied || []
  if (!window.__javHook) {
    window.__javHook = true
    const clip = navigator.clipboard
    if (clip && clip.writeText) {
      const writeText = clip.writeText.bind(clip)
      clip.writeText = (value) => {
        window.__copied.push(String(value))
        return writeText(value)
      }
    }
    if (clip && clip.write) {
      const write = clip.write.bind(clip)
      clip.write = (items) => {
        for (const item of items) {
          for (const type of item.types || []) {
            if (/^text\//.test(type)) item.getType(type).then((blob) => blob.text().then((value) => window.__copied.push(String(value))))
          }
        }
        return write(items)
      }
    }
    const execCommand = document.execCommand
    document.execCommand = function (command) {
      if (String(command).toLowerCase() === 'copy') {
        const active = document.activeElement
        window.__copied.push(`${String((active && (active.value || active.textContent)) || '')}\n${String(window.getSelection())}`)
      }
      return execCommand.apply(this, arguments)
    }
  }
  window.__jav = {
    status() {
      const gate = [...document.querySelectorAll('button')].find((button) => /已满 18 岁/.test(text(button)))
      const frame = document.querySelector('iframe[src*="challenges.cloudflare.com"]')
      const side = document.querySelector('aside.side')
      const toggle = document.querySelector('button.side-toggle')
      return {
        url: location.href,
        title: document.title,
        gate: gate ? rectOf(gate).visible : false,
        challenge: /Attention Required|Just a moment/i.test(document.title) || (frame ? rectOf(frame).visible : false),
        actorButtons: document.querySelectorAll('nav.actors button.actor').length,
        copied: window.__copied.length,
        sideVisible: side ? rectOf(side).visible : false,
        sideToggle: toggle ? rectOf(toggle) : null,
      }
    },
    listActors() {
      return [...document.querySelectorAll('nav.actors button.actor')]
        .map((button) => {
          const name = text(button.querySelector('.name'))
          const count = Number((button.querySelector('i') || {}).textContent) || 0
          const special = button.classList.contains('fav-head') || name === '全部' || name === '收藏'
          return { name, count, special }
        })
        .filter((actor) => actor.name && !actor.special && actor.count > 0)
    },
    // 侧栏可能是平滑滚动：强制立即滚到位，等两帧再读坐标，否则点到的是滚动前的位置
    actorRect(name) {
      const button = [...document.querySelectorAll('nav.actors button.actor')].find((el) => text(el.querySelector('.name')) === name)
      if (!button) return null
      button.scrollIntoView({ block: 'center', behavior: 'instant' })
      return new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve({ ...rectOf(button), active: button.classList.contains('on') })))
      })
    },
    activeActor() {
      const name = document.querySelector('nav.actors button.actor.on .name')
      return name ? text(name) : ''
    },
    // 最后一张卡片的番号：用来判断列表是否已经换成另一个女优的
    lastCardCode() {
      const cards = document.querySelectorAll('article.card')
      const last = cards[cards.length - 1]
      return last ? last.getAttribute('data-code') || '' : ''
    },
    batch() {
      const button = [...document.querySelectorAll('button.tool.primary')].find((el) => (el.getAttribute('title') || '').startsWith('批量复制或下载'))
      if (!button) return null
      return {
        ...rectOf(button),
        count: Number((button.querySelector('b') || {}).textContent) || 0,
        loading: /加载中/.test(text(button)),
        disabled: Boolean(button.disabled),
        chip: text(document.querySelector('main .bar .actor-tools .chip')),
        segAllOn: Boolean(document.querySelector('main .bar button.seg.all.on')),
      }
    },
    segAllRect() {
      const button = document.querySelector('main .bar button.seg.all')
      return button ? rectOf(button) : null
    },
    copyOption() {
      const button = document.querySelector('button.option.copy')
      return button ? { ...rectOf(button), text: text(button) } : null
    },
    // 面板打不开时记一份现场
    diagnose() {
      const batch = this.batch()
      const at = batch ? document.elementFromPoint(batch.x, batch.y) : null
      const copy = document.querySelector('button.option.copy')
      return {
        url: location.href,
        title: document.title,
        activeActor: this.activeActor(),
        cards: document.querySelectorAll('article.card').length,
        batch: batch ? { x: Math.round(batch.x), y: Math.round(batch.y), count: batch.count, loading: batch.loading, disabled: batch.disabled, visible: batch.visible } : null,
        atBatch: at ? `${at.tagName.toLowerCase()}.${String(at.className).slice(0, 40)}` : null,
        copy: copy ? { display: getComputedStyle(copy).display, visibility: getComputedStyle(copy).visibility, rect: rectOf(copy) } : null,
        openDialogs: [...document.querySelectorAll('dialog')].filter((dialog) => dialog.open).map((dialog) => text(dialog).slice(0, 60)),
      }
    },
    cards() {
      return [...document.querySelectorAll('article.card')].map((card) => {
        const title = card.querySelector('h3.title')
        const image = card.querySelector('a.cover-btn img')
        const link = card.querySelector('a.cover-btn')
        return {
          code: (card.getAttribute('data-code') || '').toUpperCase(),
          title: title ? title.getAttribute('title') || text(title) : '',
          cover: image ? image.getAttribute('src') || '' : '',
          actors: [...card.querySelectorAll('.who .tag-name')].map(text).filter(Boolean),
          date: text(card.querySelector('.sub .date')),
          href: link ? link.getAttribute('href') || '' : '',
        }
      })
    },
  }
  return true
}

// ---- CDP ----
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
  throw new Error(`CDP 没起来（端口 ${DEBUG_PORT}）：确认没有别的 Chrome 占用，或换 JAV_COLLECT_PORT`)
}

let ws = null
let msgId = 0
const pending = new Map()

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    ws = new WebSocket(wsUrl)
    ws.onopen = () => resolve()
    ws.onerror = reject
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data)
      if (msg.method === 'Page.javascriptDialogOpening') {
        void send('Page.handleJavaScriptDialog', { accept: true })
      }
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg)
        pending.delete(msg.id)
      }
    }
    ws.onclose = () => {
      for (const resolve of pending.values()) resolve({ error: { message: 'CDP: 与 Chrome 的连接已断开' } })
      pending.clear()
    }
  })
}

function send(method, params = {}) {
  return new Promise((resolve) => {
    const id = ++msgId
    const timer = setTimeout(() => {
      if (pending.delete(id)) resolve({ error: { message: `CDP: ${method} 超时` } })
    }, 30000)
    pending.set(id, (msg) => {
      clearTimeout(timer)
      resolve(msg)
    })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (response.error) throw new Error(response.error.message)
  if (response.result?.exceptionDetails) throw new Error(JSON.stringify(response.result.exceptionDetails).slice(0, 400))
  return response.result?.result?.value
}

async function waitForValue(expression, predicate, timeoutMs) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const value = await evaluate(expression)
    if (predicate(value)) return value
    await sleep(300)
  }
  return null
}

async function clickAt(x, y) {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}

async function pressEscape() {
  const event = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
}

// ---- 后端导入 ----
async function importToBackend(actorName, links, cards = []) {
  const byCode = new Map(cards.map((card) => [card.code, card]))
  const items = links.map((url) => {
    const code = codeOf(url)
    const card = code ? byCode.get(code) : null
    return {
      code,
      title: card ? card.title : '',
      cover: card ? card.cover : '',
      actors: card && card.actors.length ? card.actors : [actorName],
      date: card ? card.date : '',
      source: card && card.href ? new URL(card.href, SITE).href : code ? `${SITE}/movie/${code}` : `${SITE}/?actor=${encodeURIComponent(actorName)}`,
      links: [url],
    }
  })
  const res = await fetch(IMPORT_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ items }),
    signal: AbortSignal.timeout(60000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.success === false) throw new Error(data.error || `HTTP ${res.status}`)
  return data
}

async function main() {
  for (const dir of [PROFILE_DIR, ACTRESS_DIR, path.dirname(STATE_FILE), path.dirname(LOG_FILE)]) fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(CHROME)) throw new Error(`找不到 Chrome：${CHROME}（用环境变量 CHROME_PATH 指定）`)

  const state = readJson(STATE_FILE, { version: 1, done: {}, uniqueLinks: 0 })
  state.done = state.done || {}

  // 已用过的文件名（避免两个女优落到同一个文件）
  const usedFiles = new Set()
  for (const entry of Object.values(state.done)) if (entry.file) usedFiles.add(entry.file.toLowerCase())

  const chrome = spawn(
    CHROME,
    [
      `--remote-debugging-port=${DEBUG_PORT}`,
      `--user-data-dir=${PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1600,950',
      ...(process.env.JAV_COLLECT_WINDOW_POS ? [`--window-position=${process.env.JAV_COLLECT_WINDOW_POS}`] : []),
      // 窗口在后台 / 被挡住时也让页面照常跑，不降频（配合 Emulation.setFocusEmulationEnabled）
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--disable-features=CalculateNativeWinOcclusion',
      SITE,
    ],
    { stdio: 'ignore' },
  )

  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    try {
      fs.unlinkSync(PID_FILE)
    } catch {
      /* 已不在 */
    }
    try {
      const version = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json()
      const browser = new WebSocket(version.webSocketDebuggerUrl)
      await new Promise((resolve) => {
        browser.onopen = resolve
        browser.onerror = resolve
      })
      browser.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
    } catch {
      chrome.kill()
    }
    setTimeout(() => process.exit(0), 1500)
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())

  await connect(await getPageWsUrl())
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })

  // 等站点就绪（年龄确认 / 验证页由用户自己处理）
  let gateTold = false
  let challengeTold = false
  let lastCount = -1
  let stableSince = Date.now()
  for (let i = 0; i < 1200; i++) {
    await evaluate(`(${pageHelpers.toString()})()`)
    const status = await evaluate('window.__jav.status()')
    // 女优列表刚加载时只有几十个，几秒后才补全：数量稳定 5 秒才算就绪
    if (status.actorButtons !== lastCount) {
      lastCount = status.actorButtons
      stableSince = Date.now()
    }
    if (status.challenge) {
      if (!challengeTold) {
        log('页面出现验证 / 拦截页：请在 Chrome 窗口里手动处理，处理完会自动继续')
        challengeTold = true
      }
    } else if (status.gate) {
      if (!gateTold) {
        log('请在 Chrome 窗口里点「已满 18 岁，同意进入」')
        gateTold = true
      }
    } else if (status.actorButtons > 10 && Date.now() - stableSince >= 5000) {
      break
    }
    if (i === 1199) throw new Error('10 分钟内没等到女优列表')
    await sleep(1000)
  }
  if (gateTold || challengeTold) await sleep(1500)
  await sleep(1500)

  const readActors = () => evaluate('window.__jav.listActors()')
  let actors = await readActors()
  log('窗口保持在后台，不会每次抢焦点（焦点模拟已开启）；想看进度点任务栏的 Chrome 窗口即可')
  const isTodo = (actor) => !state.done[actor.name] || REDO.has(actor.name)
  log(`女优共 ${actors.length} 个，已采 ${Object.keys(state.done).length} 个，本轮要采 ${actors.filter(isTodo).length} 个（间隔 ${GAP_MIN}~${GAP_MAX} 秒）`)

  // 之前没导入成功的，先补一次（只有链接，没有标题 / 封面）
  if (!NO_IMPORT) {
    for (const [name, entry] of Object.entries(state.done)) {
      if (entry.imported !== false) continue
      try {
        const links = parseLinks(fs.readFileSync(path.join(ACTRESS_DIR, entry.file), 'utf8'))
        const result = await importToBackend(name, links)
        entry.imported = true
        log(`补导入 ${name}：+${result.addedLinks} 条链接（库内 ${result.total} 部 / ${result.links} 条）`)
      } catch (error) {
        log(`补导入 ${name} 失败：${error.message}`)
      }
    }
    writeAtomic(STATE_FILE, JSON.stringify(state, null, 2))
  }

  const startedAt = Date.now()
  let doneCount = 0
  let stopped = false
  const attempted = new Set()
  const pickNext = () => (TAIL ? actors.slice(-TAIL) : actors).find((actor) => !attempted.has(actor.name) && isTodo(actor))

  while (!stopped) {
    if (LIMIT && doneCount >= LIMIT) break
    let actor = pickNext()
    if (!actor) {
      // 列表可能在采集中补全了：再读一次
      actors = await readActors()
      actor = pickNext()
      if (!actor) break
    }
    attempted.add(actor.name)
    try {
      let status = await evaluate('window.__jav.status()')
      if (!status.sideVisible && status.sideToggle && status.sideToggle.visible) {
        await clickAt(status.sideToggle.x, status.sideToggle.y)
        await sleep(400)
      }
      const lastCodeBefore = await evaluate('window.__jav.lastCardCode()')
      // 点一次没切过去就再点一次（已经选中的不再点，免得又点掉）
      let switched = false
      for (let attempt = 0; attempt < 2 && !switched; attempt++) {
        const rect = await evaluate(`window.__jav.actorRect(${JSON.stringify(actor.name)})`)
        if (!rect || !rect.visible) throw new Error('女优按钮不可见')
        if (rect.active) {
          switched = true
          break
        }
        await clickAt(rect.x, rect.y)
        switched = Boolean(await waitForValue(`window.__jav.activeActor() === ${JSON.stringify(actor.name)}`, Boolean, 12000))
      }
      if (!switched) {
        status = await evaluate('window.__jav.status()')
        if (status.challenge || status.gate) {
          log('遇到验证 / 年龄确认页，已停止。请在窗口里处理后重新运行（会从断点继续）')
          stopped = true
          break
        }
        log(`切换失败时的页面状态：${JSON.stringify(await evaluate('window.__jav.diagnose()'))}`)
        throw new Error('切换女优超时')
      }

      // 等列表真的换成这位女优的作品（最后一张卡片的番号变了才算）：页面重渲染时点击会落空
      await waitForValue(`window.__jav.lastCardCode() !== ${JSON.stringify(lastCodeBefore)}`, Boolean, 10000)

      // 等工具栏切到这位女优（先等名字对得上；名字对不上就退回只等数量，避免卡死）
      let info = await waitForValue(
        'window.__jav.batch()',
        (value) => value && value.visible && value.count > 0 && value.chip === actor.name,
        8000,
      )
      if (!info) info = await waitForValue('window.__jav.batch()', (value) => value && value.visible && value.count > 0, 12000)
      if (!info) {
        status = await evaluate('window.__jav.status()')
        if (status.challenge || status.gate) {
          log('遇到验证 / 年龄确认页，已停止。请在窗口里处理后重新运行（会从断点继续）')
          stopped = true
          break
        }
        throw new Error('没等到批量操作按钮')
      }
      if (info.count !== actor.count) {
        // 状态筛选不是「全部」时，批量数量会少于女优作品数
        if (!info.segAllOn) {
          const seg = await evaluate('window.__jav.segAllRect()')
          if (seg && seg.visible) {
            await clickAt(seg.x, seg.y)
            await sleep(1500)
            info = await waitForValue('window.__jav.batch()', (value) => value && value.count === actor.count, 8000)
          }
        }
        if (!info || info.count !== actor.count) {
          throw new Error(`批量数量 ${info ? info.count : '?'} 与女优作品数 ${actor.count} 不一致（可能开着筛选），跳过`)
        }
      }

      // 上一个女优的面板可能还开着：数量对不上就先关掉
      const linkCountOf = (label) => Number((/(\d+)\s*个链接/.exec(label) || [])[1] || 0)
      let option = await evaluate('window.__jav.copyOption()')
      if (option && option.visible && linkCountOf(option.text) !== actor.count) {
        await pressEscape()
        await sleep(400)
        option = null
      }
      // 点「批量操作」后按钮先变成「加载中…」，面板要等它把体积等信息加载完才出来（磁力体积查不到时会等很久）。
      // 按钮在加载中 / 禁用时只等不点，免得把刚要打开的面板点没了；没打开就隔 4 秒再点，最多等 75 秒
      if (!(option && option.visible)) {
        const deadline = Date.now() + 75000
        let lastClickAt = 0
        while (Date.now() < deadline) {
          const current = await evaluate('window.__jav.batch()')
          option = await evaluate('window.__jav.copyOption()')
          if (option && option.visible) break
          if (current && current.visible && !current.loading && !current.disabled && Date.now() - lastClickAt >= 4000) {
            await clickAt(current.x, current.y)
            lastClickAt = Date.now()
            await sleep(1500)
          } else {
            await sleep(700)
          }
        }
      }
      if (!option || !option.visible) {
        log(`面板状态：${JSON.stringify(await evaluate('window.__jav.diagnose()'))}`)
        throw new Error('批量面板没打开')
      }
      const expected = linkCountOf(option.text)
      let copied = null
      for (let attempt = 0; attempt < 2 && !copied; attempt++) {
        const current = await evaluate('window.__jav.copyOption()')
        if (!current || !current.visible) break
        const before = await evaluate('window.__jav.status().copied')
        await clickAt(current.x, current.y)
        copied = await waitForValue(
          `(() => { const list = window.__copied; return list.length > ${before} ? list[list.length - 1] : null })()`,
          (value) => typeof value === 'string',
          20000,
        )
      }
      if (!copied) {
        // 个别情况下页面要求真实焦点才肯复制：这时才把窗口提到前台补一次，正常流程不抢焦点
        await send('Page.bringToFront')
        await sleep(500)
        for (let attempt = 0; attempt < 2 && !copied; attempt++) {
          const current = await evaluate('window.__jav.copyOption()')
          if (!current || !current.visible) break
          const beforeCopied = await evaluate('window.__jav.status().copied')
          await clickAt(current.x, current.y)
          copied = await waitForValue(
            `(() => { const list = window.__copied; return list.length > ${beforeCopied} ? list[list.length - 1] : null })()`,
            (value) => typeof value === 'string',
            20000,
          )
        }
      }
      if (!copied) throw new Error('没捕获到复制出来的内容')
      if (await evaluate('!!(window.__jav.copyOption() || {}).visible')) {
        await pressEscape()
        await sleep(300)
      }
      const cards = await evaluate('window.__jav.cards()')

      const links = parseLinks(copied)
      if (links.length === 0) throw new Error('复制内容里没有链接')
      const magnets = links.filter((url) => /^magnet:/i.test(url)).length
      const file = state.done[actor.name]?.file || `${safeFileName(actor.name, usedFiles)}.txt`
      writeAtomic(path.join(ACTRESS_DIR, file), `${links.join('\n')}\n`)

      let imported = false
      let note = ''
      if (!NO_IMPORT) {
        try {
          const result = await importToBackend(actor.name, links, cards)
          imported = true
          note = `；后端 +${result.addedLinks} 条（库内 ${result.total} 部 / ${result.links} 条）`
        } catch (error) {
          note = `；后端导入失败：${error.message}`
        }
      }

      state.done[actor.name] = {
        count: actor.count,
        links: links.length,
        magnets,
        ed2k: links.length - magnets,
        file,
        imported,
        at: Date.now(),
      }
      writeAtomic(STATE_FILE, JSON.stringify(state, null, 2))
      doneCount += 1

      const elapsed = (Date.now() - startedAt) / 1000
      const perActor = elapsed / doneCount
      const remaining = actors.filter((item) => !attempted.has(item.name) && isTodo(item)).length
      const warn = expected && expected !== links.length ? `（面板说 ${expected} 条）` : ''
      log(
        `[${doneCount}/${doneCount + remaining}] ${actor.name}：${actor.count} 部 → ${links.length} 条链接（磁力 ${magnets} / ed2k ${links.length - magnets}）${warn}${note}；预计还需 ${Math.ceil((remaining * (perActor + (GAP_MIN + GAP_MAX) / 2)) / 60)} 分钟`,
      )
    } catch (error) {
      log(`[${actor.name}] 失败：${error.message}`)
      if (/^CDP:/.test(error.message)) {
        // 与 Chrome 的连接断了：再点也没用
        stopped = true
        break
      }
    }
    await sleep((GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN)) * 1000)
  }

  // 汇总
  const unique = new Set()
  for (const entry of Object.values(state.done)) {
    try {
      for (const url of parseLinks(fs.readFileSync(path.join(ACTRESS_DIR, entry.file), 'utf8'))) unique.add(url)
    } catch {
      /* 文件不在就跳过 */
    }
  }
  try {
    actors = await readActors()
  } catch {
    /* Chrome 已断开：用最后读到的那份名单 */
  }
  const list = actors
    .filter((actor) => state.done[actor.name])
    .map((actor) => {
      const entry = state.done[actor.name]
      return {
        name: actor.name,
        works: entry.count,
        links: entry.links,
        magnets: entry.magnets,
        ed2k: entry.ed2k,
        imported: entry.imported,
        file: `actresses/${entry.file}`,
        at: new Date(entry.at).toISOString(),
      }
    })
  writeAtomic(
    INDEX_FILE,
    JSON.stringify(
      {
        updatedAt: new Date().toISOString(),
        source: SITE,
        note: '链接来自浏览器里「批量操作 → 复制全部链接」，一行一条；同一部作品可能出现在多个女优下',
        totals: {
          actresses: list.length,
          links: list.reduce((sum, item) => sum + item.links, 0),
          uniqueLinks: unique.size,
          magnets: list.reduce((sum, item) => sum + item.magnets, 0),
          ed2k: list.reduce((sum, item) => sum + item.ed2k, 0),
        },
        actresses: list,
      },
      null,
      2,
    ),
  )
  log(
    `本轮结束：成功 ${doneCount} 个${stopped ? '（中途停止）' : ''}；累计 ${list.length} 个女优、${unique.size} 条不重复链接；文件在 ${OUT_DIR}`,
  )
  await shutdown()
}

main().catch((error) => {
  log(`[jav-collect] Error: ${error.stack || error.message}`)
  process.exit(1)
})
