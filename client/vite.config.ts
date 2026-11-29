import path from "path"
import net from "net"
import { spawn, type ChildProcess } from "child_process"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

// 开发时自动拉起后端 Express (:3002)：无论从哪个入口启动 vite（根目录 npm run dev / 预览卡片），
// 前端都有数据服务可用。3002 已在监听（用户手动 npm run server）则跳过；dev server 退出时连带关闭。
// 注意：重启 vite 不会杀掉已拉起的后端（进程不退出），手动重启时需先结束 3002 上的旧进程。
function devBackend(): Plugin {
  let child: ChildProcess | null = null
  let handlersRegistered = false
  return {
    name: 'dev-backend',
    configureServer() {
      const probe = net.createConnection({ port: 3002, host: '127.0.0.1' })
      probe.once('connect', () => probe.destroy()) // 后端已在运行，不重复启动
      probe.once('error', () => {
        probe.destroy()
        // cwd 必须是项目根目录：config.js 从 process.cwd() 加载 .env（MEDIA_PATHS 等），
        // 用 server/ 当 cwd 会读不到 .env，导致路径校验全部 403
        const rootDir = path.resolve(__dirname, '..')
        child = spawn(process.execPath, ['server/index.js'], { cwd: rootDir, stdio: 'inherit' })
        child.on('exit', code => console.log(`[dev-backend] 后端进程退出 (code ${code})`))
        if (!handlersRegistered) {
          handlersRegistered = true
          const kill = () => { child?.kill() }
          process.on('exit', kill)
          process.on('SIGINT', kill)
          process.on('SIGTERM', kill)
        }
      })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), devBackend()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: 'http://localhost:3002',
        changeOrigin: true
      },
    }
  }
});
