// 从 javboss/ 源码编译 JAV 抓取器 helper（复用 JavBoss 原版 Go 抓取逻辑）
//   输出：server/bin/javprovider.exe（Windows）或 server/bin/javprovider（其他平台）
//   server/bin/ 已在 .gitignore 里（[Bb]in/），因此编译产物不会进 git；换机器后重新跑一次即可。
// 用法：npm run build:jav-helper [-- --force]
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const javbossDir = path.join(root, 'javboss')
const outDir = path.join(root, 'server', 'bin')
const outFile = path.join(outDir, process.platform === 'win32' ? 'javprovider.exe' : 'javprovider')
const force = process.argv.includes('--force')

if (!fs.existsSync(path.join(javbossDir, 'go.mod'))) {
  console.error(`[jav-helper] 找不到 javboss 源码：${javbossDir}`)
  process.exit(1)
}
if (fs.existsSync(outFile) && !force) {
  console.log(`[jav-helper] 已存在 ${outFile}（需要重编译加 --force）`)
  process.exit(0)
}

function commandExists(cmd) {
  const probe = spawnSync(cmd, ['version'], { encoding: 'utf8' })
  return probe.status === 0
}

const goBin = process.env.GO_BIN || 'go'
if (!commandExists(goBin)) {
  console.error('[jav-helper] 未找到 Go（需要 Go ≥ 1.25）。安装后重试，或把 GO_BIN 指向 go.exe。')
  process.exit(1)
}

// Go module 下载与抓取都要走网络：优先用环境变量里的代理，否则在 Windows 上读系统代理
function detectSystemProxy() {
  if (process.platform !== 'win32') return ''
  if (process.env.HTTPS_PROXY || process.env.https_proxy) return ''
  const query = spawnSync('reg', [
    'query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
  ], { encoding: 'utf8' })
  if (query.status !== 0) return ''
  const enable = /ProxyEnable\s+REG_DWORD\s+0x1/i.test(query.stdout)
  const server = query.stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i)
  if (!enable || !server) return ''
  let value = server[1].trim()
  // 形如 "http=127.0.0.1:7890;https=127.0.0.1:7890" 时优先取 https
  const httpsMatch = value.match(/https=([^;]+)/i)
  if (httpsMatch) value = httpsMatch[1]
  if (!/^[a-z]+:\/\//i.test(value)) value = 'http://' + value
  return value
}

const env = { ...process.env }
if (!env.CGO_ENABLED) env.CGO_ENABLED = '0'
env.GOCACHE = env.GOCACHE || path.join(javbossDir, '.gocache')
env.GOTOOLCHAIN = env.GOTOOLCHAIN || 'local'
if (!env.GOPROXY) env.GOPROXY = 'https://goproxy.cn,direct'
const proxy = detectSystemProxy()
if (proxy && !env.HTTPS_PROXY) {
  env.HTTPS_PROXY = proxy
  env.HTTP_PROXY = proxy
  env.https_proxy = proxy
  env.http_proxy = proxy
  console.log(`[jav-helper] 使用系统代理：${proxy}`)
}

fs.mkdirSync(outDir, { recursive: true })
console.log(`[jav-helper] go build ./cmd/javprovider → ${outFile}`)
const build = spawnSync(goBin, ['build', '-trimpath', '-o', outFile, './cmd/javprovider'], {
  cwd: javbossDir,
  env,
  stdio: 'inherit',
  timeout: 15 * 60 * 1000,
})
if (build.status !== 0) {
  console.error(`[jav-helper] 编译失败（exit ${build.status}）。若报网络错误，请先设置 HTTPS_PROXY 后重试。`)
  process.exit(build.status || 1)
}
const size = (fs.statSync(outFile).size / 1024 / 1024).toFixed(1)
console.log(`[jav-helper] 完成：${outFile}（${size} MB）`)
