// 交互验证脚本（含截图）：资源页签 —— 角色网格 → 选角色 → 封面网格 / 列表 / 多选 / 详情 / 源站设置
// 用法：node scripts/verify-crawl-tab.mjs [页面地址]
// 依赖：本机 Chrome（headless + CDP）、前后端已在运行（默认 http://localhost:5173/ 与 :3002）
// 截图输出到 docs/crawl-tab/
// 说明：抓取结果来自后端缓存或源站；源站不可达时角色/结果走本地缓存，封面未缓存的会显示占位图
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const DEBUG_PORT = 9234
const TARGET_URL = process.argv[2] || 'http://localhost:5173/'
const SHOT_DIR = path.resolve('docs/crawl-tab')
fs.mkdirSync(SHOT_DIR, { recursive: true })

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

async function getWsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      const page = (await res.json()).find((t) => t.type === 'page')
      if (page) return page.webSocketDebuggerUrl
    } catch {
      /* CDP 还没起来 */
    }
    await sleep(500)
  }
  throw new Error('CDP not ready')
}

async function main() {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${DEBUG_PORT}`,
      '--window-size=1600,1000',
      '--mute-audio',
      '--user-data-dir=' + process.env.TEMP + '/cdp-crawl-' + Date.now(),
      'about:blank',
    ],
    { stdio: 'ignore' },
  )

  try {
    const ws = new WebSocket(await getWsUrl())
    await new Promise((res, rej) => {
      ws.onopen = res
      ws.onerror = rej
    })
    let msgId = 0
    const pending = new Map()
    const pageErrors = []
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg)
        pending.delete(msg.id)
      }
      if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params.exceptionDetails
        const frames = (details.stackTrace?.callFrames || [])
          .slice(0, 4)
          .map((f) => `${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`)
          .join(' ← ')
        const text = `${details.exception?.description || details.text} @ ${frames}`
        pageErrors.push(text)
        console.log('PAGE ERROR:', text)
      }
      // 删除类操作会弹 window.confirm：自动确认
      if (msg.method === 'Page.javascriptDialogOpening') {
        void send('Page.handleJavaScriptDialog', { accept: true })
      }
    }
    const send = (method, params = {}) =>
      new Promise((res) => {
        const id = ++msgId
        pending.set(id, res)
        ws.send(JSON.stringify({ id, method, params }))
      })
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 500))
      return r.result?.result?.value
    }
    const waitFor = async (expression, timeoutMs, label) => {
      const started = Date.now()
      while (Date.now() - started < timeoutMs) {
        if (await evaluate(expression)) return true
        await sleep(400)
      }
      console.log(`TIMEOUT waiting: ${label}`)
      return false
    }
    // 元素中心点（先滚到可视区中间），找不到返回 null
    const rectOf = async (selector) =>
      evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)})
        if (!el) return null
        el.scrollIntoView({ block: 'center', inline: 'center' })
        const r = el.getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      })()`)
    const clickAt = async (point, modifiers = 0) => {
      if (!point) throw new Error('click target not found')
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y, modifiers })
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1, modifiers })
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1, modifiers })
    }
    const click = async (selector, modifiers = 0) => {
      await clickAt(await rectOf(selector), modifiers)
      await sleep(250)
    }
    const pressEscape = async () => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      await sleep(250)
    }
    const shot = async (name) => {
      const r = await send('Page.captureScreenshot', { format: 'png' })
      const file = path.join(SHOT_DIR, name)
      fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'))
      console.log('SHOT ', path.relative(process.cwd(), file))
    }

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.navigate', { url: TARGET_URL })
    check('页面加载完成', await waitFor(`document.readyState === 'complete' && document.body.innerText.includes('MediaTube')`, 30000, 'app loaded'))
    // 清掉上次的选中角色与视图偏好，保证每次从「角色网格」开始
    await evaluate(`(() => { for (const k of ['mediatube.crawl.role.v1','mediatube.crawl.onlyWithMagnet.v1','mediatube.crawl.viewMode.v1','mediatube.crawl.source.v1']) localStorage.removeItem(k) })()`)
    await send('Page.reload')
    await waitFor(`document.readyState === 'complete' && document.body.innerText.includes('MediaTube')`, 30000, 'app reloaded')
    await sleep(1200)

    // ---- 1) 进入资源页签：左侧角色栏 + 右侧「全部作品」 ----
    await click(`button[title*="资源爬取"]`)
    check('资源页签出现国产资源页', await waitFor(`[...document.querySelectorAll('h1')].some(h => h.innerText.includes('国产资源'))`, 10000, 'crawl page'))
    const rolesLoaded = await waitFor(`document.querySelectorAll('[data-role-id]').length >= 100`, 120000, 'roles loaded')
    check('角色栏已加载（≥100）', rolesLoaded, `roles=${await evaluate(`document.querySelectorAll('[data-role-id]').length`)}`)
    const allWorks = await waitFor(`document.querySelectorAll('[data-video-id]').length >= 30`, 30000, 'all works grid')
    const allInfo = await evaluate(`(() => ({
      heading: [...document.querySelectorAll('h2')].map((h) => h.innerText.trim()).find((t) => t.includes('全部作品')) || '',
      cards: document.querySelectorAll('[data-video-id]').length,
      total: (document.body.innerText.match(/全部作品[\\s\\S]{0,20}?([\\d,]+)\\s*部/) || ['', ''])[1],
      hasRoleChips: [...document.querySelectorAll('span[title^="来自角色"]')].length > 0,
    }))()`)
    check('落地页展示全部作品（片名网格）', allWorks && allInfo.heading.includes('全部作品') && allInfo.cards > 0, JSON.stringify(allInfo))
    check('全部作品卡片带角色标签', allInfo.hasRoleChips)
    check('左侧来源栏有「国产 / JAV / 源站」', await evaluate(`(() => { const aside = document.querySelector('aside'); return !!aside && ['国产','JAV','源站'].every(t => aside.innerText.includes(t)) })()`))
    check('有「一键爬取全部角色」按钮', await evaluate(`!!document.querySelector('[data-action="bulk-start"]')`))
    // 等首屏封面真正加载出来再截图（截图要进 docs）
    await waitFor(
      `[...document.querySelectorAll('[data-video-id] img')].filter((i) => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && i.complete && i.naturalWidth > 0 }).length >= 8`,
      20000,
      'browse covers',
    )
    await sleep(400)
    await shot('01-browse.png')

    // ---- 1.5) 一个搜索框同时过滤角色和片名 ----
    await click(`[data-search-input]`)
    await send('Input.insertText', { text: '空姐' })
    await sleep(400)
    const titleSearchDone = await waitFor(
      `document.body.innerText.includes('片名「空姐」') && document.querySelectorAll('[data-video-id]').length > 0`,
      15000,
      'title search results',
    )
    const titleInfo = await evaluate(`(() => {
      const first = document.querySelector('[data-video-id]')
      return {
        heading: document.body.innerText.includes('片名「空姐」'),
        cards: document.querySelectorAll('[data-video-id]').length,
        titles: [...document.querySelectorAll('[data-video-id] h3')].map((h) => h.innerText),
        roleMatches: document.querySelectorAll('[data-role-id]').length,
        roleChip: first?.querySelector('span[title^="来自角色"]')?.innerText?.trim() || '',
        hasCopyAll: !!document.querySelector('[data-action="copy-all"]'),
        noRoleMatch: document.body.innerText.includes('没有匹配的角色'),
      }
    })()`)
    check('搜索框同时过滤：片名结果 + 角色结果', titleSearchDone && titleInfo.heading && titleInfo.cards > 0, JSON.stringify({ cards: titleInfo.cards, roleMatches: titleInfo.roleMatches, noRoleMatch: titleInfo.noRoleMatch }))
    check('片名结果标题命中关键词', titleInfo.titles.some((title) => title.includes('空姐')), titleInfo.titles.slice(0, 2).join(' | '))
    check('搜索结果带所属角色标签', Boolean(titleInfo.roleChip), `chip=${titleInfo.roleChip}`)
    check('搜索结果可「复制全部磁力」', titleInfo.hasCopyAll)
    await shot('09-title-search.png')

    // 详情里点角色跳到该角色全部作品，再返回
    await click(`[data-video-id]`)
    await waitFor(`!!document.querySelector('[data-detail-modal]')`, 5000, 'search detail modal')
    const detailHasRole = await evaluate(`(() => { const el = document.querySelector('[data-detail-modal]'); return !!el && /角色/.test(el.innerText) })()`)
    check('搜索结果详情显示所属角色', detailHasRole)
    await click(`[data-detail-modal] button[title="查看该角色的全部作品"]`)
    const jumpedToRole = await waitFor(`!!document.querySelector('[data-action="back"]') && document.querySelectorAll('[data-video-id]').length > 0`, 15000, 'role results after jump')
    check('详情里点角色可跳到该角色全部作品', jumpedToRole)
    await click(`[data-action="back"]`)
    await waitFor(`document.querySelectorAll('[data-role-id]').length > 0`, 10000, 'browse back')
    check('返回后回到角色栏 + 全部作品', await evaluate(`document.querySelectorAll('[data-video-id]').length >= 30`))

    // ---- 2) 搜索并选择「辛尤里」 ----
    await click(`[data-search-input]`)
    await send('Input.insertText', { text: '辛尤里' })
    await sleep(500)
    const matched = await evaluate(`[...document.querySelectorAll('[data-role-id]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`)
    check('角色栏搜索过滤出「辛尤里」', matched.length >= 1 && matched.every((t) => t.includes('辛尤里')), JSON.stringify(matched))
    await click(`[data-role-id]`)
    // 列表每次渲染 60 条（滚动到底自动追加），所以这里只要求出现一批卡片
    const hasCards = await waitFor(`document.querySelectorAll('[data-video-id]').length >= 30`, 120000, 'crawl results')
    check('选中角色后出现作品封面网格', hasCards, `cards=${await evaluate(`document.querySelectorAll('[data-video-id]').length`)}`)

    // ---- 3) 结果工具栏与统计 ----
    const stats = await evaluate(`(() => {
      const text = document.body.innerText
      return {
        cards: document.querySelectorAll('[data-video-id]').length,
        statsText: (text.match(/共 \\d+ 部/) || [''])[0],
        magnetStat: (text.match(/有磁力 \\d+/) || [''])[0],
        noMagnetStat: (text.match(/无磁力 \\d+/) || [''])[0],
        copyButtons: document.querySelectorAll('[data-video-id] button[title="复制磁力链接"]').length,
        copyAll: !!document.querySelector('[data-action="copy-all"]'),
        exportCsv: !!document.querySelector('[data-action="export"]'),
        onlyToggle: text.includes('只看有磁力'),
        sortSelect: !!document.querySelector('select'),
        hasRoleName: text.includes('辛尤里'),
        coverImgs: document.querySelectorAll('[data-video-id] img').length,
        placeholders: document.querySelectorAll('[data-video-id] svg.lucide-film').length,
      }
    })()`)
    console.log('STATS', JSON.stringify(stats, null, 1))
    check('统计「共 N 部 / 有磁力 / 无磁力」', /共 \d+ 部/.test(stats.statsText) && /有磁力 \d+/.test(stats.magnetStat) && /无磁力 \d+/.test(stats.noMagnetStat), `${stats.statsText} · ${stats.magnetStat} · ${stats.noMagnetStat}`)
    check('卡片带「复制磁力」按钮', stats.copyButtons >= 30, `buttons=${stats.copyButtons}`)
    check('有「复制全部磁力」「导出 CSV」', stats.copyAll && stats.exportCsv)
    check('有「只看有磁力」与排序', stats.onlyToggle && stats.sortSelect)
    check('卡片带封面图', stats.coverImgs > 0, `imgs=${stats.coverImgs} placeholders=${stats.placeholders}`)

    // 首屏封面：等一批真正加载出来再截图（截图要进 docs，别截到一片黑）
    const coversLoaded = await waitFor(
      `[...document.querySelectorAll('[data-video-id] img')].filter(i => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && i.complete && i.naturalWidth > 0 }).length >= 12`,
      30000,
      'visible covers loaded (12+)',
    )
    const coverInfo = await evaluate(`(() => {
      const visible = [...document.querySelectorAll('[data-video-id] img')].filter(i => { const r = i.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight })
      return { visible: visible.length, loaded: visible.filter(i => i.complete && i.naturalWidth > 0).length }
    })()`)
    check('首屏封面图已加载', coversLoaded, JSON.stringify(coverInfo))
    await sleep(600)
    await shot('02-results-grid.png')

    // ---- 4) 只看有磁力开关：关掉后滚到底，应出现「无磁力链接」的作品 ----
    await click(`label input[type="checkbox"]`)
    await sleep(300)
    const scrolled = await waitFor(
      `(() => { const scroller = document.querySelector('[data-video-id]')?.closest('.overflow-y-auto'); if (!scroller) return false; scroller.scrollTop = scroller.scrollHeight; return true })()`,
      5000,
      'scroller',
    )
    const moreLoaded = await waitFor(`document.querySelectorAll('[data-video-id]').length > 100`, 15000, 'auto load more')
    check('滚动到底自动追加更多作品', scrolled && moreLoaded, `cards=${await evaluate(`document.querySelectorAll('[data-video-id]').length`)}`)
    check('关闭「只看有磁力」后显示无磁力作品', await evaluate(`document.body.innerText.includes('无磁力链接')`))
    await click(`label input[type="checkbox"]`)
    await sleep(400)
    check('重新打开后无磁力作品被隐藏', !(await evaluate(`document.body.innerText.includes('无磁力链接')`)))
    await evaluate(`(() => { const scroller = document.querySelector('[data-video-id]')?.closest('.overflow-y-auto'); if (scroller) scroller.scrollTop = 0 })()`)
    await sleep(300)

    // ---- 5) 排序 ----
    await evaluate(`(() => { const s = document.querySelector('select'); s.value = 'oldest'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    await sleep(400)
    const sorted = await evaluate(`(() => {
      const dates = [...document.querySelectorAll('[data-video-id]')].slice(0, 20).map(el => el.innerText.match(/\\d{4}-\\d{2}-\\d{2}/)?.[0] || '')
      return { first: dates[0], ordered: dates.every((d, i) => i === 0 || dates[i - 1] <= d) }
    })()`)
    check('按「最早发布」排序生效', sorted.ordered && /^\d{4}-\d{2}-\d{2}$/.test(sorted.first), JSON.stringify(sorted))
    await evaluate(`(() => { const s = document.querySelector('select'); s.value = 'newest'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)

    // ---- 6) 多选 ----
    const firstIds = await evaluate(`[...document.querySelectorAll('[data-video-id]')].slice(0, 3).map(el => el.dataset.videoId)`)
    for (const id of firstIds) await click(`[data-video-id="${id}"] [data-select]`)
    const barText = await evaluate(`document.body.innerText.match(/已选\\s*(\\d+)\\s*部/)?.[1] || ''`)
    check('勾选 3 张卡片后出现多选条', barText === '3', `bar=${barText}`)
    await shot('03-selection.png')
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === '清空'); b && b.click() })()`)
    await sleep(300)
    check('「清空」后多选条消失', !(await evaluate(`/已选\\s*\\d+\\s*部/.test(document.body.innerText)`)))
    // Ctrl+点击卡片 = 切换选择
    await click(`[data-video-id="${firstIds[1]}"]`, 2)
    const ctrlSelected = await evaluate(`document.body.innerText.match(/已选\\s*(\\d+)\\s*部/)?.[1] || ''`)
    check('Ctrl+点击卡片切换选择', ctrlSelected === '1', `bar=${ctrlSelected}`)
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === '清空'); b && b.click() })()`)

    // ---- 7) 详情弹窗 ----
    await click(`[data-video-id="${firstIds[0]}"]`)
    check('点击卡片打开详情弹窗', await waitFor(`!!document.querySelector('[data-detail-modal]')`, 5000, 'detail modal'))
    const detailText = await evaluate(`document.querySelector('[data-detail-modal]')?.innerText || ''`)
    check('详情里有标题与「复制磁力」', detailText.includes('磁力链接') && detailText.includes('复制磁力'), detailText.slice(0, 60).replace(/\s+/g, ' '))
    await shot('04-detail-modal.png')
    // 详情里也能加入多选（触屏没有 Ctrl+点击）
    await evaluate(`(() => { const b = [...document.querySelectorAll('[data-detail-modal] button')].find(x => x.innerText.includes('加入选择')); b && b.click() })()`)
    await sleep(300)
    const detailSelected = await evaluate(`document.body.innerText.match(/已选\\s*(\\d+)\\s*部/)?.[1] || ''`)
    check('详情里点「加入选择」后多选条出现', detailSelected === '1', `bar=${detailSelected}`)
    await pressEscape()
    check('Esc 关闭详情弹窗', !(await evaluate(`!!document.querySelector('[data-detail-modal]')`)))
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === '清空'); b && b.click() })()`)
    await sleep(200)

    // ---- 8) 列表视图 ----
    await click(`button[title="列表"]`)
    await sleep(500)
    const rowCount = await evaluate(`document.querySelectorAll('[data-video-id]').length`)
    check('切换为列表视图', rowCount >= 30, `rows=${rowCount}`)
    await shot('05-results-list.png')
    await click(`button[title="封面网格"]`)

    // ---- 9) 切走再切回：结果保留 ----
    await click(`button[title="视频"]`)
    await sleep(1200)
    const hidden = await evaluate(`(() => { const h = [...document.querySelectorAll('h1')].find(x => x.innerText.includes('国产资源') || x.innerText.includes('辛尤里')); return !h || h.closest('.fixed')?.offsetParent === null })()`)
    check('切到视频页签后资源面板隐藏', hidden)
    await click(`button[title*="资源爬取"]`)
    await sleep(700)
    const cardsAfterBack = await evaluate(`document.querySelectorAll('[data-video-id]').length`)
    check('切回后结果仍在（不重新抓取）', cardsAfterBack >= 30, `cards=${cardsAfterBack}`)

    // ---- 10) 源站设置弹窗 ----
    await click(`[data-action="source"]`)
    check('打开源站设置', await waitFor(`!!document.querySelector('[data-source-dialog]')`, 5000, 'source dialog'))
    const dialog = await evaluate(`(() => { const d = document.querySelector('[data-source-dialog]'); return { url: d.querySelector('input')?.value || '', text: d.innerText } })()`)
    check('源站设置显示当前地址与测试按钮', /^https?:\/\//.test(dialog.url) && dialog.text.includes('测试连接') && dialog.text.includes('保存并切换'), dialog.url)
    await shot('06-source-dialog.png')
    await pressEscape()
    check('Esc 关闭源站设置', !(await evaluate(`!!document.querySelector('[data-source-dialog]')`)))

    // ---- 11) 手动输入不存在的角色 ----
    await click(`[data-action="back"]`)
    await waitFor(`document.querySelectorAll('[data-role-id]').length > 0`, 5000, 'back to browse')
    await click(`[data-search-input]`)
    await send('Input.insertText', { text: '不存在的角色XYZ' })
    await sleep(400)
    const manualBtn = await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('直接抓取')); return b ? b.innerText : '' })()`)
    check('热门角色里没有时给出「直接抓取」', manualBtn.includes('不存在的角色XYZ'), manualBtn)
    await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('直接抓取')); b && b.click() })()`)
    await sleep(600)
    const emptyState = await evaluate(`(() => ({ start: !!document.querySelector('[data-action="start"]'), cards: document.querySelectorAll('[data-video-id]').length, text: document.body.innerText.includes('开始爬取') }))()`)
    check('进入空状态并等待点击「开始爬取」（不自动抓取）', emptyState.start && emptyState.cards === 0 && emptyState.text, JSON.stringify(emptyState))
    await click(`[data-action="back"]`)

    // ---- 12) 真实抓取（走源站）：选一个作品数不多、且本地没缓存的角色 ----
    // 先按作品数筛出小角色，再用 cacheOnly 探测本地有没有缓存，挑一个没缓存的（批量爬取可能已经抓过一些）
    await waitFor(`document.querySelectorAll('[data-role-id]').length > 0`, 5000, 'role grid for live crawl')
    const liveRoleId = await evaluate(`(async () => {
      const candidates = [...document.querySelectorAll('[data-role-id]')]
        .map((b) => ({ id: Number(b.dataset.roleId), count: Number((b.innerText.match(/(\\d+) 部/) || [0, 0])[1]) }))
        .filter((r) => r.count >= 20 && r.count <= 45)
        .sort((a, b) => a.count - b.count)
        .slice(0, 12)
      for (const role of candidates) {
        try {
          const res = await fetch('/api/crawl/start', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tagId: role.id, cacheOnly: true }),
          })
          const data = await res.json()
          if (!data.job) return String(role.id)
        } catch { /* 探测失败就跳过这个角色 */ }
      }
      return ''
    })()`)
    if (liveRoleId) {
      const t0 = Date.now()
      await click(`[data-role-id="${liveRoleId}"]`)
      await waitFor(`!!document.querySelector('[data-action="start"]')`, 5000, 'empty state')
      await click(`[data-action="start"]`)
      const connectingShown = await waitFor(`document.body.innerText.includes('正在连接源站') || document.body.innerText.includes('正在抓取')`, 5000, 'progress strip')
      check('点击「开始爬取」后显示进度（连接源站 / 抓取中）', connectingShown)
      const crawled = await waitFor(`document.querySelectorAll('[data-video-id]').length > 0`, 180000, 'live crawl results')
      check('真实抓取完成并显示作品', crawled, `roleId=${liveRoleId} 用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`)
      if (crawled) {
        const live = await evaluate(`(() => {
          const text = document.body.innerText
          return { total: (text.match(/共 (\\d+) 部/) || [0, 0])[1], magnet: (text.match(/有磁力 (\\d+)/) || [0, 0])[1], cached: text.includes('本地缓存') }
        })()`)
        check('抓取结果带统计（非缓存）', Number(live.total) > 0 && !live.cached, JSON.stringify(live))
        await shot('07-live-crawl.png')
      }
    } else {
      // 全部角色都有缓存（一键爬取已经抓完）：用「重新抓取」走一遍真实轮询
      const cachedRoleId = await evaluate(`(() => {
        const roles = [...document.querySelectorAll('[data-role-id]')]
          .map((b) => ({ id: Number(b.dataset.roleId), count: Number((b.innerText.match(/(\\d+) 部/) || [0, 0])[1]) }))
          .filter((r) => r.count > 0 && r.count <= 45)
          .sort((a, b) => a.count - b.count)
        return roles[0] ? String(roles[0].id) : ''
      })()`)
      if (cachedRoleId) {
        const t0 = Date.now()
        await click(`[data-role-id="${cachedRoleId}"]`)
        await waitFor(`document.querySelectorAll('[data-video-id]').length > 0`, 15000, 'cached results for refresh')
        await click(`[data-action="start"]`)
        const connectingShown = await waitFor(
          `document.body.innerText.includes('正在连接源站') || document.body.innerText.includes('正在抓取')`,
          5000,
          'progress strip (refresh)',
        )
        check('缓存角色点「重新抓取」显示进度', connectingShown)
        const finished = await waitFor(
          `!document.body.innerText.includes('正在连接源站') && !document.body.innerText.includes('正在抓取') && document.querySelectorAll('[data-video-id]').length > 0`,
          180000,
          'refresh crawl finished',
        )
        check('重新抓取（真实走源站）完成', finished, `roleId=${cachedRoleId} 用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`)
        await shot('07-live-crawl.png')
      } else {
        console.log('SKIP  真实抓取：角色列表里没有合适的角色')
      }
    }

    check('没有 JS 异常', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))

    // ---- 13) 布局自检：宽窗口 + 窄窗口（结果网格 + 多选条）----
    // 回到辛尤里的缓存结果，勾选一张卡片让多选条出现
    await click(`[data-action="back"]`)
    await waitFor(`document.querySelectorAll('[data-role-id]').length > 0`, 5000, 'role grid for layout audit')
    await click(`[data-role-id="932"]`)
    await waitFor(`document.querySelectorAll('[data-video-id]').length >= 30`, 15000, 'cached results for layout audit')
    const auditCardId = await evaluate(`document.querySelector('[data-video-id]')?.dataset.videoId || ''`)
    if (auditCardId) await click(`[data-video-id="${auditCardId}"] [data-select]`)

    const audit = async (label) => {
      const result = await evaluate(`(() => {
        const scroller = document.querySelector('[data-video-id]')?.closest('.overflow-y-auto')
        const cards = [...document.querySelectorAll('[data-video-id]')].slice(0, 12).map((el) => { const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) } })
        const bar = document.querySelector('div.fixed.rounded-full')
        const barRect = bar?.getBoundingClientRect()
        const startRect = document.querySelector('[data-action="start"]')?.getBoundingClientRect()
        const rail = document.querySelector('aside')?.getBoundingClientRect()
        return {
          viewport: { w: innerWidth, h: innerHeight },
          overflowX: scroller ? scroller.scrollWidth - scroller.clientWidth : -1,
          card: cards[0],
          minCardW: Math.min(...cards.map((c) => c.w)),
          maxRight: Math.max(...cards.map((c) => c.right)),
          startVisible: !!startRect && startRect.right <= innerWidth && startRect.top >= 0 && startRect.bottom <= innerHeight,
          bar: barRect ? { left: Math.round(barRect.left), right: Math.round(barRect.right), bottom: Math.round(barRect.bottom) } : null,
          railWidth: rail ? Math.round(rail.width) : 0,
        }
      })()`)
      const centered = result.bar ? Math.abs((result.bar.left + result.bar.right) / 2 - result.viewport.w / 2) <= 2 : false
      check(`${label}：无横向溢出、卡片尺寸正常`, result.overflowX <= 1 && result.maxRight <= result.viewport.w && result.minCardW >= 120, JSON.stringify(result))
      check(`${label}：「重新抓取」按钮与多选条在可视区内`, result.startVisible && result.bar !== null && centered && result.bar.bottom <= result.viewport.h && result.bar.right - result.bar.left < result.viewport.w, JSON.stringify(result.bar))
    }

    await audit('宽窗口 1600×1000')
    await send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 720, deviceScaleFactor: 1, mobile: false })
    await sleep(600)
    await audit('窄窗口 1024×720')
    await send('Emulation.clearDeviceMetricsOverride')
    await sleep(400)
    await shot('08-layout-1600.png')

    // ---- 14) JAV 来源：粘贴导入 / 书签脚本面板 / 详情 / 删除 ----
    // 用带 ZZTEST 前缀的测试番号，结束前删掉，不在真实库里留数据
    await evaluate(`fetch('/api/jav/videos/ZZTEST-001', { method: 'DELETE' }).then(() => true)`)
    await click(`[data-source="jav"]`)
    check('切到 JAV 来源', await waitFor(`[...document.querySelectorAll('h1')].some(h => h.innerText.includes('JAV 资源库'))`, 5000, 'jav library'))
    const emptyFirst = await evaluate(`document.body.innerText.includes('还没有保存任何 JAV 作品')`)
    if (!emptyFirst) {
      // 库里有用户自己的数据时不做删除类验证，只验证列表能显示
      console.log('SKIP  JAV 导入 / 删除验证：本地库非空，避免动用户数据')
    } else {
      await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('粘贴导入')); b && b.click() })()`)
      await sleep(300)
      const typed = await evaluate(`(() => {
        const t = document.querySelector('textarea[placeholder*="粘贴 magnet"]')
        if (!t) return false
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
        setter.call(t, 'magnet:?xt=urn:btih:1111111111111111111111111111111111111111&dn=ZZTEST-001.mp4\\ned2k://|file|ZZTEST-001.avi|1073741824|0123456789abcdef0123456789abcdef|/')
        t.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      })()`)
      check('粘贴导入面板可输入', typed)
      await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === '导入'); b && b.click() })()`)
      const imported = await waitFor(`document.querySelectorAll('[data-video-id]').length === 1`, 10000, 'imported card')
      check('粘贴导入后出现作品卡片', imported)
      const javText = await evaluate(`document.body.innerText`)
      check('导入结果提示与番号归类', javText.includes('新增 1 部') && javText.includes('ZZTEST-001'), javText.match(/导入完成[^\n]*/)?.[0] || '')
      await shot('09-jav-library.png')

      // 帮助面板里显示书签脚本（javascript: 开头、指向本机导入接口）
      await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('怎么从 ltxlib 保存')); b && b.click() })()`)
      const codeShown = await waitFor(
        `(() => { const t = document.querySelector('textarea[readonly]'); return !!t && t.value.startsWith('javascript:') && t.value.includes('/api/jav/import') && !t.value.includes('\\n') })()`,
        5000,
        'bookmarklet code',
      )
      check('帮助面板显示可复制的书签脚本（单行 javascript:）', codeShown)

      // 详情：链接类型标成 ed2k，标题是「链接」
      await click(`[data-video-id]`)
      const detail = await evaluate(`document.querySelector('[data-detail-modal]')?.innerText || ''`)
      check('详情里显示「链接」与 ed2k 标注', detail.includes('链接') && detail.includes('ed2k') && detail.includes('ZZTEST-001'), detail.slice(0, 80).replace(/\s+/g, ' '))
      await pressEscape()

      // 多选 → 删除所选（confirm 自动确认）→ 回到空状态
      await click(`[data-video-id] [data-select]`)
      await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === '删除所选'); b && b.click() })()`)
      check('删除所选后回到空状态', await waitFor(`document.body.innerText.includes('还没有保存任何 JAV 作品')`, 8000, 'empty after delete'))
      await evaluate(`fetch('/api/jav/videos/ZZTEST-001', { method: 'DELETE' }).then(() => true)`)
    }

    // 切回国产来源
    await click(`[data-source="cn"]`)
    check('切回国产来源', await waitFor(`document.querySelectorAll('[data-role-id]').length > 0 || !!document.querySelector('[data-action="back"]')`, 5000, 'back to cn source'))

    check('没有 JS 异常（全部流程结束后复查）', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '))

    console.log(`\nRESULT: pass=${pass} fail=${fail}`)
    if (fail > 0) process.exitCode = 1
  } finally {
    chrome.kill()
  }
}

main().catch((err) => {
  console.error('E2E ERROR:', err)
  process.exitCode = 1
})
