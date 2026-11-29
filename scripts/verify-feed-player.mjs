// 交互验证脚本（不截图）：抖音式播放体验 —— 主推控制条拖动 seek、全屏播放层、上下切换、Esc 关闭
import { spawn } from 'node:child_process'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const DEBUG_PORT = 9224
const TARGET_URL = process.argv[2] || 'http://localhost:5173/'
const sleep = ms => new Promise(r => setTimeout(r, ms))

let pass = 0, fail = 0
function check(name, cond) {
  if (cond) { console.log('PASS ', name); pass++ } else { console.log('FAIL ', name); fail++ }
}

async function getWsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)
      const page = (await res.json()).find(t => t.type === 'page')
      if (page) return page.webSocketDebuggerUrl
    } catch { }
    await sleep(500)
  }
  throw new Error('CDP not ready')
}

async function main() {
  const chrome = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, '--window-size=1600,900',
    '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    '--user-data-dir=' + process.env.TEMP + '/cdp-iv-' + Date.now(), 'about:blank',
  ], { stdio: 'ignore' })

  try {
    const ws = new WebSocket(await getWsUrl())
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
    let msgId = 0
    const pending = new Map()
    ws.onmessage = ev => {
      const msg = JSON.parse(ev.data)
      if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
    }
    const send = (method, params = {}) => new Promise(res => {
      const id = ++msgId; pending.set(id, res)
      ws.send(JSON.stringify({ id, method, params }))
    })
    const evaluate = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails))
      return r.result?.result?.value
    }
    const mouse = async (type, x, y, opts = {}) => {
      await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...opts })
    }
    const key = async (keyName, code, keyCode) => {
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code, windowsVirtualKeyCode: keyCode })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: keyCode })
    }

    await send('Page.enable')
    await send('Page.navigate', { url: TARGET_URL })
    await sleep(3000)
    await evaluate(`localStorage.setItem('mediatube.viewMode','feed'); 'ok'`)
    await send('Page.navigate', { url: TARGET_URL })
    await sleep(6000)

    // ===== 1. 主推控制条存在 =====
    const hero = await evaluate(`(() => {
      const heroEl = document.querySelector('main .aspect-video video')
      if (!heroEl) return { ok: false }
      const bar = heroEl.closest('.group').querySelector('.group\\\\/bar')
      const rect = bar.getBoundingClientRect()
      const btns = [...heroEl.closest('.group').querySelectorAll('button')].map(b => b.title)
      return { ok: true, duration: heroEl.duration, currentTime: heroEl.currentTime,
               barX: rect.left, barW: rect.width, barY: rect.top + rect.height / 2, btns }
    })()`)
    check('主推视频元素与控制条存在', hero.ok && !!hero.barW)
    check('控制条含 播放/静音/全屏 按钮', hero.btns && hero.btns.some(t => t.includes('静音')) && hero.btns.includes('全屏播放'))
    console.log('  hero duration:', hero.duration, 'btns:', JSON.stringify(hero.btns))

    // ===== 2. 拖动进度条 seek 到 ~60% =====
    if (hero.ok && hero.duration > 0) {
      const x60 = hero.barX + hero.barW * 0.6
      await mouse('mousePressed', x60, hero.barY)
      await mouse('mouseMoved', x60 + 5, hero.barY)
      await mouse('mouseReleased', x60 + 5, hero.barY)
      await sleep(800)
      const after = await evaluate(`document.querySelector('main .aspect-video video').currentTime`)
      const ratio = after / hero.duration
      check(`拖动进度条 seek 生效（跳到 ${(ratio * 100).toFixed(0)}%）`, ratio > 0.5 && ratio < 0.7)
    }

    // ===== 3. 单击画面（非控制条）直接进原生全屏；全屏里接着主推的进度播 =====
    const wasPlaying = await evaluate(`!document.querySelector('main .aspect-video video').paused`)
    const heroTimeAtClick = await evaluate(`document.querySelector('main .aspect-video video').currentTime`)
    const vid = await evaluate(`(() => { const r = document.querySelector('main .aspect-video video').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 - 60 } })()`)
    await mouse('mousePressed', vid.x, vid.y); await mouse('mouseReleased', vid.x, vid.y)
    await sleep(2500)
    check('单击主推画面直接打开全屏播放层', await evaluate(`!!document.querySelector('.fixed.inset-0.z-\\\\[200\\\\]')`))
    check('单击后进入原生全屏', await evaluate(`!!document.fullscreenElement`))
    check('路由不跳转', (await evaluate(`location.pathname`)) === '/')
    // 接续进度：overlay 视频的绝对时间（转码流要加 ?t= 偏移）应接近点击时主推的进度，而不是从 0 重播
    const ovTime = await evaluate(`(() => {
      const v = document.querySelector('.fixed.inset-0.z-\\\\[200\\\\] video')
      if (!v) return null
      const t = new URLSearchParams(v.src.split('?')[1] || '').get('t')
      return v.currentTime + (t ? parseFloat(t) : 0)
    })()`)
    console.log('  点击时主推进度:', heroTimeAtClick?.toFixed(1), 's → 全屏接续:', ovTime?.toFixed(1), 's')
    check('全屏接续主推进度（不从头重播）', ovTime != null && ovTime >= heroTimeAtClick - 2 && ovTime > 1)
    await key('Escape', 'Escape', 27)
    await sleep(800)
    check('Esc 关闭后回到推荐流', await evaluate(`!document.querySelector('.fixed.inset-0.z-\\\\[200\\\\]') && !document.fullscreenElement`))
    // 控制条暂停按钮仍可用
    await evaluate(`[...document.querySelectorAll('main .aspect-video button')].find(b => b.title === '暂停' || b.title === '播放').click(); 'ok'`)
    await sleep(400)
    check('控制条按钮暂停生效', wasPlaying && await evaluate(`document.querySelector('main .aspect-video video').paused`))

    // ===== 4. 全屏按钮打开放映层（原生全屏 = 按 F 的效果） =====
    // 用真实鼠标事件点击（带 user activation；编程式 .click() 会被浏览器拒绝全屏请求）
    const fsBtn = await evaluate(`(() => {
      const b = [...document.querySelectorAll('button')].find(b => b.title === '全屏播放')
      const r = b.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })()`)
    await mouse('mousePressed', fsBtn.x, fsBtn.y); await mouse('mouseReleased', fsBtn.x, fsBtn.y)
    await sleep(2500)
    const overlay = await evaluate(`(() => {
      const ov = document.querySelector('.fixed.inset-0.z-\\\\[200\\\\]')
      if (!ov) return { open: false }
      const v = ov.querySelector('video')
      const counter = ov.querySelector('.font-mono')?.textContent
      return { open: true, hasVideo: !!v, counter, url: location.pathname,
               nativeFs: !!document.fullscreenElement }
    })()`)
    check('全屏播放层打开', overlay.open && overlay.hasVideo)
    check('进入原生全屏（等同按 F）', overlay.nativeFs)
    check('停留在推荐流路由（不跳转旧 Watch 页）', overlay.url === '/')
    // 播放器应铺满整个屏幕（fill 模式 + 悬浮 UI）：播放器高度 ≥ 视口高度的 95%
    const fillRatio = await evaluate(`(() => {
      const v = document.querySelector('.fixed.inset-0.z-\\\\[200\\\\] video')
      if (!v) return 0
      return v.getBoundingClientRect().height / window.innerHeight
    })()`)
    check(`播放器铺满全屏（高度占比 ${(fillRatio * 100).toFixed(0)}%）`, fillRatio >= 0.95)
    console.log('  counter:', overlay.counter)

    // ===== 4.5 关闭全屏后进度回传：主推进度接着全屏里的位置播 =====
    await sleep(2500) // 全屏里再播一会儿
    const ovAbsTime = await evaluate(`(() => {
      const v = document.querySelector('.fixed.inset-0.z-\\\\[200\\\\] video')
      if (!v) return null
      const t = new URLSearchParams(v.src.split('?')[1] || '').get('t')
      return v.currentTime + (t ? parseFloat(t) : 0)
    })()`)
    await key('Escape', 'Escape', 27)
    await sleep(2000) // 主推重新挂载 + seek + 起播
    const heroResumed = await evaluate(`document.querySelector('main .aspect-video video')?.currentTime ?? null`)
    console.log('  全屏看到:', ovAbsTime?.toFixed(1), 's → 关闭后主推接续:', heroResumed?.toFixed(1), 's')
    check('关闭全屏后主推接续进度（不回退）', heroResumed != null && ovAbsTime != null && heroResumed >= ovAbsTime - 3 && heroResumed <= ovAbsTime + 10)

    // 重新打开全屏层继续后续用例
    await mouse('mousePressed', fsBtn.x, fsBtn.y); await mouse('mouseReleased', fsBtn.x, fsBtn.y)
    await sleep(2500)

    // ===== 5. ↓ 键切换下一个 =====
    await key('ArrowDown', 'ArrowDown', 40)
    await sleep(2000)
    const counter2 = await evaluate(`document.querySelector('.fixed.inset-0.z-\\\\[200\\\\] .font-mono')?.textContent`)
    check('↓ 键切换到下一个（计数变化）', counter2 && counter2 !== overlay.counter)
    check('切换后仍在原生全屏中', await evaluate(`!!document.fullscreenElement`))
    console.log('  counter after ↓:', counter2)

    // ===== 6. Esc 退出全屏并关闭 =====
    await key('Escape', 'Escape', 27)
    await sleep(800)
    check('Esc 关闭播放层', await evaluate(`!document.querySelector('.fixed.inset-0.z-\\\\[200\\\\]')`))
    check('Esc 后已退出原生全屏', await evaluate(`!document.fullscreenElement`))

    // ===== 7. 悬停网格卡片预览后点击，全屏接续预览进度 =====
    await evaluate(`(() => {
      const grid = document.querySelector('main .grid.gap-x-4')
      const card = grid.children[0]
      card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      return 'ok'
    })()`)
    await sleep(2600) // 400ms 预热延迟 + 播放约 2 秒
    const prevTime = await evaluate(`(() => {
      const grid = document.querySelector('main .grid.gap-x-4')
      const pv = grid.children[0].querySelector('video')
      return pv ? pv.currentTime : null
    })()`)
    await evaluate(`(() => {
      const grid = document.querySelector('main .grid.gap-x-4')
      grid.children[0].dispatchEvent(new MouseEvent('click', { bubbles: true }))
      return 'ok'
    })()`)
    await sleep(2500)
    check('点击网格卡片打开放映层', await evaluate(`!!document.querySelector('.fixed.inset-0.z-\\\\[200\\\\]')`))
    check('仍未跳转路由', (await evaluate(`location.pathname`)) === '/')
    let cardOvTime = null
    if (prevTime != null && prevTime > 0.5) {
      const ovTime2 = await evaluate(`(() => {
        const v = document.querySelector('.fixed.inset-0.z-\\\\[200\\\\] video')
        if (!v) return null
        const t = new URLSearchParams(v.src.split('?')[1] || '').get('t')
        return v.currentTime + (t ? parseFloat(t) : 0)
      })()`)
      cardOvTime = ovTime2
      console.log('  预览进度:', prevTime.toFixed(1), 's → 全屏接续:', ovTime2?.toFixed(1), 's')
      check('全屏接续悬停预览进度', ovTime2 != null && ovTime2 >= prevTime - 2 && ovTime2 > 0.5)
    } else {
      console.log('  （悬停预览未起播，跳过预览接续断言）')
    }
    await key('Escape', 'Escape', 27)
    // 关闭全屏后再次悬停同一卡片：预览应从全屏回传的位置起播
    if (cardOvTime != null) {
      await sleep(500)
      await evaluate(`(() => {
        const grid = document.querySelector('main .grid.gap-x-4')
        grid.children[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
        return 'ok'
      })()`)
      await sleep(3000) // 400ms 预热 + 加载 seek + 起播
      const prevResumed = await evaluate(`(() => {
        const grid = document.querySelector('main .grid.gap-x-4')
        const pv = grid.children[0].querySelector('video')
        return pv ? pv.currentTime : null
      })()`)
      console.log('  全屏看到:', cardOvTime.toFixed(1), 's → 再悬停预览接续:', prevResumed?.toFixed(1), 's')
      check('再悬停预览接续全屏回传进度', prevResumed != null && prevResumed >= cardOvTime - 3 && prevResumed <= cardOvTime + 12)
    }

    console.log(`\n结果：${pass} 通过, ${fail} 失败`)
    ws.close()
    process.exitCode = fail === 0 ? 0 : 1
  } finally {
    chrome.kill()
  }
}

main().catch(err => { console.error(err); process.exit(1) })
