// 一键启动完整开发环境：后端 Express (:3002) + 前端 Vite。
// CLI 参数（--host / --port 等）原样转发给 Vite；任一进程退出则整体退出。
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')
const viteArgs = process.argv.slice(2)

// cwd 必须是项目根目录：server/config.js 从 process.cwd() 加载 .env
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, stdio: 'inherit' })
const client = spawn(process.execPath, [viteBin, ...viteArgs], { cwd: path.join(root, 'client'), stdio: 'inherit' })

let shuttingDown = false
const shutdown = (code = 0) => {
  if (shuttingDown) return
  shuttingDown = true
  server.kill()
  client.kill()
  process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
// Vite 退出（预览卡片关闭）→ 连后端一起收掉
client.on('exit', code => shutdown(code ?? 0))
server.on('exit', code => {
  if (!shuttingDown) console.error(`[dev] 后端进程退出 (code ${code})`)
})
