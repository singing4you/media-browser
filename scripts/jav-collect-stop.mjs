// 停止正在跑的采集：结束采集进程（进度按女优落盘，不会丢），再让 Chrome 正常退出。
// 用法：node scripts/jav-collect-stop.mjs
import fs from 'node:fs'
import path from 'node:path'

const PID_FILE = path.resolve('logs/jav-collect.pid')
const PORT = Number(process.env.JAV_COLLECT_PORT) || 9334

let pid = 0
try {
  pid = Number(String(fs.readFileSync(PID_FILE, 'utf8')).trim())
} catch {
  console.log('没有找到采集进程记录（可能已经结束）')
}
if (pid) {
  try {
    process.kill(pid)
    console.log(`已结束采集进程 ${pid}`)
  } catch {
    console.log(`进程 ${pid} 已不在运行`)
  }
}
try {
  const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
  const ws = new WebSocket(version.webSocketDebuggerUrl)
  await new Promise((resolve) => {
    ws.onopen = resolve
    ws.onerror = resolve
  })
  ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }))
  console.log('已让 Chrome 正常退出')
} catch {
  console.log('没有找到采集用的 Chrome')
}
