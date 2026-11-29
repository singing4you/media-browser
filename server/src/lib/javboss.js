// =============================================================================
// 内置 JavBoss 运行时：javboss-runtime/（从已安装的 JavBoss 复制过来的外部资源）
// - MediaTube 后端启动时自动拉起 JavBoss（健康检查 http://127.0.0.1:8655/healthz）
// - 8655 已经有 JavBoss 在跑时直接复用，不重复启动
// - 可用环境变量覆盖：JAVBOSS_RUNTIME_DIR / JAVBOSS_PORT / JAVBOSS_AUTO_START=0
// =============================================================================

import fs from 'fs'
import path from 'path'
import http from 'http'
import { spawn, execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.join(__dirname, '..', '..', '..')

const runtimeDir = process.env.JAVBOSS_RUNTIME_DIR
  ? path.resolve(process.env.JAVBOSS_RUNTIME_DIR)
  : path.join(repoRoot, 'javboss-runtime')
const exeName = process.platform === 'win32' ? 'javboss.exe' : 'javboss'
const exePath = path.join(runtimeDir, exeName)
const port = Number(process.env.JAVBOSS_PORT) > 0 ? Number(process.env.JAVBOSS_PORT) : 8655
const healthUrl = `http://127.0.0.1:${port}/healthz`
const autoStartEnabled = process.env.JAVBOSS_AUTO_START !== '0'
const logPath = path.join(repoRoot, 'logs', 'javboss.log')
// JavBoss 用 os.MkdirTemp 建每个 MPV 播放会话目录；某些受限环境下系统 %TEMP% 不可写，
// 统一把 TEMP/TMP 指到项目内可写目录（javboss-runtime/temp），避免「播放文件失败」。
const tempDir = path.join(runtimeDir, 'temp')

let child = null
let spawnedByUs = false
let startingPromise = null

// 模块内专用：健康检查（JavBoss /healthz 是公开接口，返回 {"status":"ok"}）
function checkHealth(timeoutMs = 1500) {
  return new Promise(resolve => {
    const request = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: timeoutMs }, response => {
      const ok = response.statusCode === 200
      response.resume()
      resolve(ok)
    })
    request.on('timeout', () => { request.destroy(); resolve(false) })
    request.on('error', () => resolve(false))
  })
}

async function waitUntilHealthy(timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await checkHealth()) return true
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  return false
}

export async function getJavBossRuntimeStatus() {
  return {
    running: await checkHealth(),
    url: `http://127.0.0.1:${port}`,
    runtimeDir,
    exePath,
    exeExists: fs.existsSync(exePath),
    autoStart: autoStartEnabled,
    spawnedByUs,
    pid: child ? child.pid || null : null,
  }
}

// 启动内置 JavBoss；已在运行 / 已在启动中时直接返回当前状态
export function ensureJavBossStarted() {
  if (startingPromise) return startingPromise
  startingPromise = (async () => {
    if (!autoStartEnabled) {
      console.log('[JavBoss] JAVBOSS_AUTO_START=0，跳过自动启动')
      return { started: false, reason: 'disabled', status: await getJavBossRuntimeStatus() }
    }
    if (await checkHealth()) {
      console.log(`[JavBoss] 检测到 ${healthUrl} 已在运行，直接复用`)
      return { started: false, alreadyRunning: true, status: await getJavBossRuntimeStatus() }
    }
    if (!fs.existsSync(exePath)) {
      console.warn(`[JavBoss] 未找到内置运行时：${exePath}（JAV 页签需要手动启动 JavBoss）`)
      return { started: false, reason: 'missing', status: await getJavBossRuntimeStatus() }
    }
    fs.mkdirSync(path.dirname(logPath), { recursive: true })
    fs.mkdirSync(tempDir, { recursive: true })
    // 清掉上次强杀残留的 MPV 会话目录（本次没有别的 JavBoss 在跑，可安全清理）
    try {
      for (const name of fs.readdirSync(tempDir)) {
        if (name.startsWith('javboss-mpv-')) {
          fs.rmSync(path.join(tempDir, name), { recursive: true, force: true })
        }
      }
    } catch (error) {
      console.warn('[JavBoss] 清理旧 MPV 会话目录失败：', error)
    }
    const logFd = fs.openSync(logPath, 'a')
    try {
      child = spawn(exePath, [], {
        cwd: runtimeDir,
        windowsHide: true,
        env: { ...process.env, TEMP: tempDir, TMP: tempDir },
        stdio: ['ignore', logFd, logFd],
      })
      spawnedByUs = true
      const spawned = child
      spawned.on('exit', code => {
        console.log(`[JavBoss] 进程退出（code=${code}）`)
        if (child === spawned) {
          child = null
          spawnedByUs = false
        }
      })
      spawned.on('error', error => {
        console.error('[JavBoss] 进程启动失败：', error)
        if (child === spawned) {
          child = null
          spawnedByUs = false
        }
      })
      console.log(`[JavBoss] 已拉起内置运行时：${exePath}（TEMP=${tempDir}）`)
    } catch (error) {
      console.error('[JavBoss] spawn 失败：', error)
      return { started: false, reason: 'spawn-failed', status: await getJavBossRuntimeStatus() }
    } finally {
      try { fs.closeSync(logFd) } catch { /* 已被子进程继承 */ }
    }
    const ready = await waitUntilHealthy(30000)
    if (ready) {
      console.log(`[JavBoss] 已就绪：${healthUrl}`)
    } else {
      console.warn(`[JavBoss] 启动 30 秒仍未就绪，请查看 ${logPath}（或 javboss-runtime/logs/）`)
    }
    return { started: true, ready, status: await getJavBossRuntimeStatus() }
  })().finally(() => { startingPromise = null })
  return startingPromise
}

// 关闭由本进程拉起的 JavBoss（外部启动的实例不动）
export function stopJavBoss() {
  if (!spawnedByUs || !child) return
  const pid = child.pid
  child = null
  spawnedByUs = false
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      process.kill(pid, 'SIGTERM')
    }
    console.log('[JavBoss] 已随 MediaTube 后端退出')
  } catch {
    /* 进程可能已经退出 */
  }
}
