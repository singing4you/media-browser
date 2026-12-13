// 临时：复核 ltxlib 的数据获取方式（只读公开页面与静态脚本），用完即删
import net from 'node:net'
import tls from 'node:tls'
import fs from 'node:fs'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
await fetch('data:text/plain,')
const Agent = globalThis[Symbol.for('undici.globalDispatcher.1')]?.constructor

function proxyConnector(proxyUrl) {
  const proxy = new URL(proxyUrl)
  const proxyPort = Number(proxy.port) || 80
  return function connect(params, callback) {
    const { hostname, port, protocol, servername } = params
    const targetPort = port || (protocol === 'https:' ? 443 : 80)
    let settled = false
    let timer = null
    const socket = net.connect({ host: proxy.hostname, port: proxyPort })
    const finish = (error, result) => {
      if (settled) { result?.destroy?.(); return }
      settled = true
      if (timer) clearTimeout(timer)
      socket.removeListener('data', onData)
      socket.removeListener('error', onSocketError)
      callback(error, result)
    }
    const onSocketError = (error) => finish(error)
    socket.once('error', onSocketError)
    timer = setTimeout(() => finish(new Error('代理连接超时')), 10_000)
    socket.once('connect', () => {
      socket.write(`CONNECT ${hostname}:${targetPort} HTTP/1.1\r\nHost: ${hostname}:${targetPort}\r\nProxy-Connection: Keep-Alive\r\n\r\n`)
    })
    let head = Buffer.alloc(0)
    const onData = (chunk) => {
      head = Buffer.concat([head, chunk])
      const end = head.indexOf('\r\n\r\n')
      if (end === -1) return
      const statusLine = head.subarray(0, end).toString('latin1').split('\r\n')[0]
      if (!/^HTTP\/1\.[01]\s+200/i.test(statusLine)) { finish(new Error(`代理拒绝连接：${statusLine}`)); return }
      socket.removeListener('data', onData)
      if (protocol !== 'https:') { finish(null, socket); return }
      const tlsSocket = tls.connect({ socket, servername: servername || hostname, ALPNProtocols: ['http/1.1', 'h2'] })
      tlsSocket.once('error', (error) => finish(error))
      tlsSocket.once('secureConnect', () => finish(null, tlsSocket))
    }
    socket.on('data', onData)
  }
}

const agent = new Agent({ allowH2: true, connections: 1, keepAliveTimeout: 60_000, connect: proxyConnector('http://127.0.0.1:7890') })
async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9' }, dispatcher: agent, signal: AbortSignal.timeout(40_000) })
  return { status: res.status, text: await res.text() }
}

const SITE = 'https://ltxlib.dpdns.org'
const out = []

// ---- 1) 电影页 HTML 里有没有（编码后的）链接 ----
const movie = await get(`${SITE}/movie/MIAB-473`)
fs.writeFileSync('.tmp-ltx-movie.html', movie.text)
const tokens = ['magnet:', 'magnet%3A', 'btih', 'ed2k', 'bWFnbmV0', '复制', 'copy', 'ssr-links', 'ssr-dl', 'data-link', 'data-copy']
out.push('=== 电影页 HTML token 统计 ===')
for (const t of tokens) out.push(`  ${t}: ${(movie.text.split(t).length - 1)}`)
out.push('  含 复制/copy 的标签:')
for (const m of [...movie.text.matchAll(/<[^>]*(?:复制|copy)[^>]*>/gi)].slice(0, 8)) out.push('    ' + m[0].replace(/\s+/g, ' ').slice(0, 240))
out.push('  所有 data-* 属性: ' + [...new Set([...movie.text.matchAll(/\s(data-[a-z-]+)=/g)].map((m) => m[1]))].join(', '))

// ---- 2) JS：人机验证何时触发、会话如何建立、数据接口路径 ----
const home = await get(`${SITE}/`)
const jsUrl = home.text.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1]
const js = (await get(SITE + jsUrl)).text
fs.writeFileSync('.tmp-ltx-app.js', js)
out.push(`\n=== JS ${jsUrl} len=${js.length} ===`)

function ctx(needle, before, after, max = 3, from = 0) {
  const list = []
  let i = js.indexOf(needle, from)
  while (i !== -1 && list.length < max) {
    list.push(js.slice(Math.max(0, i - before), Math.min(js.length, i + after)))
    i = js.indexOf(needle, i + needle.length)
  }
  return list
}

out.push('\n--- 人机验证 yI( 的调用点 ---')
for (const c of ctx('yI(', 700, 500, 4)) out.push(c + '\n-----')

out.push('\n--- 会话建立：/api/crypto/session 调用点 ---')
for (const c of ctx('Vs', 200, 900, 3)) out.push(c + '\n-----')

out.push('\n--- 数据接口：模板字符串里的 /api/ ---')
const apiTemplates = [...new Set([...js.matchAll(/`(\/api\/[^`]{0,80})`/g)].map((m) => m[1]))]
out.push(apiTemplates.join('\n'))
out.push('\n--- 含 movies / actors / links 的路径片段 ---')
for (const kw of ['/api/movies', '/api/actors', '/api/links', '/api/items', '/api/library', '/api/search', '/api/home']) {
  out.push(`  ${kw}: ${js.split(kw).length - 1}`)
}
for (const c of ctx('fetch(', 120, 260, 6)) out.push('  fetch: ' + c.replace(/\s+/g, ' '))

fs.writeFileSync('.tmp-ltx-recheck.txt', out.join('\n'))
console.log('written')
agent.destroy()
process.exit(0)
