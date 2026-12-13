// =============================================================================
// JAV 一键采集（界面触发）：后端只负责拉起 / 结束 scripts/jav-collect.mjs，并读它的日志与断点状态。
// 后端自己不访问任何 JAV 站点——采集由脚本在用户自己的 Chrome 窗口里点「批量操作 → 复制全部链接」完成。
// 同一时间只允许一个采集进程（Chrome 调试端口与资料目录是固定的）。
// =============================================================================

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const SCRIPT = path.join(ROOT, 'scripts', 'jav-collect.mjs')
const STOP_SCRIPT = path.join(ROOT, 'scripts', 'jav-collect-stop.mjs')
const LOG_DIR = path.join(ROOT, 'logs')
const PID_FILE = path.join(LOG_DIR, 'jav-collect.pid')
const LOG_FILE = path.join(LOG_DIR, 'jav-collect.log')
const STDOUT_FILE = path.join(LOG_DIR, 'jav-collect.stdout.log')
const STATE_FILE = path.join(ROOT, 'server', 'data', 'jav-collect-state.json')

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM = 进程在但没权限；其余（ESRCH）视为已退出
    return err.code === 'EPERM'
  }
}

function readPid() {
  try {
    return Number(String(fs.readFileSync(PID_FILE, 'utf8')).trim()) || 0
  } catch {
    return 0
  }
}

// 只读日志尾部（整份日志会越写越大）
function readTail(file, bytes = 32768) {
  try {
    const { size } = fs.statSync(file)
    const length = Math.min(size, bytes)
    if (length <= 0) return ''
    const buffer = Buffer.alloc(length)
    const fd = fs.openSync(file, 'r')
    try {
      fs.readSync(fd, buffer, 0, length, size - length)
    } finally {
      fs.closeSync(fd)
    }
    return buffer.toString('utf8')
  } catch {
    return ''
  }
}

// 断点状态里已采过的女优数
function collectedCount() {
  try {
    const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
    return state && state.done && typeof state.done === 'object' ? Object.keys(state.done).length : 0
  } catch {
    return 0
  }
}

// 进度全部从日志尾部解析：开始行给本轮总数，进度行给 已采/总数/女优名/预计剩余
export function getCollectStatus() {
  const pid = readPid()
  const running = isAlive(pid)
  const lines = readTail(LOG_FILE)
    .split(/\r?\n/)
    .filter((line) => line.trim())
  let total = 0
  let done = 0
  let current = ''
  let etaMinutes = 0
  let lastError = ''
  for (const line of lines) {
    const start = /女优共 (\d+) 个，已采 (\d+) 个，本轮要采 (\d+) 个/.exec(line)
    if (start) total = Number(start[3])
    const progress = /\[(\d+)\/(\d+)\] (.+?)：(\d+) 部/.exec(line)
    if (progress) {
      done = Number(progress[1])
      total = Number(progress[2])
      current = progress[3]
    }
    const eta = /预计还需 (\d+) 分钟/.exec(line)
    if (eta) etaMinutes = Number(eta[1])
    const failed = /\[([^\[\]]+)\] 失败：(.+)$/.exec(line)
    if (failed) lastError = `${failed[1]}：${failed[2]}`
    if (line.includes('本轮结束')) {
      current = ''
      etaMinutes = 0
    }
  }
  const lastLine = lines[lines.length - 1] || ''
  return {
    running,
    pid: running ? pid : 0,
    total,
    done,
    current,
    etaMinutes,
    collected: collectedCount(),
    lastLine,
    lastError,
    finished: !running && /本轮结束|Error/.test(lastLine),
  }
}

// 启动采集（已经在跑就原样返回状态，绝不并发开第二个）
export function startCollect() {
  if (isAlive(readPid())) return { started: false, reason: 'already-running', status: getCollectStatus() }
  if (!fs.existsSync(SCRIPT)) throw new Error('找不到采集脚本 scripts/jav-collect.mjs')
  fs.mkdirSync(LOG_DIR, { recursive: true })
  const out = fs.openSync(STDOUT_FILE, 'a')
  let child
  try {
    child = spawn(process.execPath, [SCRIPT], {
      cwd: ROOT,
      windowsHide: true,
      detached: true,
      stdio: ['ignore', out, out],
    })
  } finally {
    fs.closeSync(out)
  }
  // 脱离后端进程独立运行（后端重启不影响采集）；错误事件必须有人接，否则会掀翻后端
  child.on('error', (err) => {
    console.error('[jav-collect] 启动失败:', err)
  })
  child.unref()
  fs.writeFileSync(PID_FILE, String(child.pid), 'utf8')
  return { started: true, status: getCollectStatus() }
}

// 停止采集：交给 scripts/jav-collect-stop.mjs（结束采集进程 + 让 Chrome 正常退出），进度按女优落盘不会丢
export function stopCollect() {
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      resolve(getCollectStatus())
    }
    let child
    try {
      child = spawn(process.execPath, [STOP_SCRIPT], { cwd: ROOT, windowsHide: true, stdio: 'ignore' })
    } catch (err) {
      console.error('[jav-collect] 停止失败:', err)
      finish()
      return
    }
    child.on('error', finish)
    child.on('close', finish)
    setTimeout(finish, 15000).unref()
  })
}
