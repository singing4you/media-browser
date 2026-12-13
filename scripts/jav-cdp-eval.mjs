// 调试辅助：往探测脚本打开的 Chrome 页面里注入执行一段 JS（文件内容是返回值的表达式 / IIFE），结果打印成 JSON。
// 用法：node scripts/jav-cdp-eval.mjs <js 文件> [端口，默认 9333]
import fs from 'node:fs'

const file = process.argv[2]
const port = Number(process.argv[3]) || 9333
if (!file) {
  console.error('用法：node scripts/jav-cdp-eval.mjs <js 文件> [端口]')
  process.exit(1)
}

const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
const page = targets.find((target) => target.type === 'page')
if (!page) {
  console.error('没有找到页面标签')
  process.exit(1)
}

const ws = new WebSocket(page.webSocketDebuggerUrl)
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

const response = await send('Runtime.evaluate', {
  expression: fs.readFileSync(file, 'utf8'),
  returnByValue: true,
  awaitPromise: true,
})
console.log(JSON.stringify(response.result?.exceptionDetails ? { error: response.result.exceptionDetails } : response.result?.result?.value, null, 2))
ws.close()
