// JAV 资源库验证：解析 / 归类 / 去重 / 落盘（临时 DB_PATH，不碰真实数据）+ 导入接口的 HTTP 行为
// 用法：node scripts/verify-jav-library.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = path.join(os.tmpdir(), `jav-lib-${Date.now()}`)
fs.mkdirSync(tmp, { recursive: true })
process.env.DB_PATH = path.join(tmp, 'test.db')

// 动态导入：必须在设置 DB_PATH 之后再加载（配置与存储目录都跟着 DB_PATH 走）
const lib = await import(pathToFileURL(path.join(root, 'server/src/lib/jav-library.js')).href)
const { updateSettings } = await import(pathToFileURL(path.join(root, 'server/src/lib/settings.js')).href)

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

const MAGNET = 'magnet:?xt=urn:btih:E287D3FDCECF9D8AE7494C29A3A8C6BB8EFA6DFC&dn=%5Bjavdb.com%5DMIAB-473.mp4&xl=2147483648'
const MAGNET_BASE32 = 'magnet:?xt=urn:btih:7O3M2OVILKVE42GSWXFGMQO733LV7AW7&dn=MIAB-473'
const ED2K = 'ed2k://|file|MIAB-473.avi|1073741824|0123456789abcdef0123456789abcdef|/'

// ---------------- 库逻辑 ----------------
const first = lib.importItems([
  { code: 'miab-473', title: 'MIAB-473 作品标题', actors: ['有冈みう', '有冈みう'], date: '2025-04-16', links: [MAGNET, ED2K, 'https://example.com/not-a-link', ''] },
])
check('导入 1 部作品', first.imported === 1 && first.updated === 0 && first.addedLinks === 2 && first.skipped === 0, JSON.stringify(first))
const item = lib.listItems()[0]
check('番号归一为大写', item.code === 'MIAB-473' && item.key === 'MIAB-473')
check('女优去重', item.actors.join() === '有冈みう', item.actors.join())
const magnet = item.links.find((l) => l.type === 'magnet')
const ed2k = item.links.find((l) => l.type === 'ed2k')
check('磁力：InfoHash 40 位大写、名称解码、大小', magnet.infoHash === 'E287D3FDCECF9D8AE7494C29A3A8C6BB8EFA6DFC' && magnet.label === '[javdb.com]MIAB-473.mp4' && magnet.size === 2147483648, JSON.stringify(magnet))
check('ed2k：名称 / 大小 / 哈希', ed2k.label === 'MIAB-473.avi' && ed2k.size === 1073741824 && ed2k.infoHash === '0123456789abcdef0123456789abcdef', JSON.stringify(ed2k))

// 重复导入：同一番号合并、链接不重复
const again = lib.importItems([{ code: 'MIAB-473', links: [MAGNET, MAGNET_BASE32], cover: 'https://img.example/c.jpg' }])
const merged = lib.listItems()[0]
check('重复导入合并到同一部', again.imported === 0 && again.updated === 1 && again.addedLinks === 1 && merged.links.length === 3, JSON.stringify(again))
check('base32 哈希换算为十六进制', merged.links.some((l) => l.infoHash === 'FBB6CD3AA85AAA4E68D2B5CA6641DFDED75F82DF'))
check('补全封面，标题保留', merged.cover === 'https://img.example/c.jpg' && merged.title === 'MIAB-473 作品标题')

// 没给番号：从标题 / 链接名里认
const detected = lib.importItems([{ title: '【FANZA限定】SSNI-959 作品', links: ['magnet:?xt=urn:btih:9379c5d9f4b101baf14cbe830c9d69c56ef18a4b&dn=ssni-959.mp4'] }])
check('没给番号时从标题识别', detected.imported === 1 && lib.listItems().some((i) => i.code === 'SSNI-959'), JSON.stringify(detected))

// 纯文本：按链接名里的番号分组
const textResult = lib.importText(`复制的内容\n${MAGNET}\n${ED2K}\nmagnet:?xt=urn:btih:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&dn=ABC-123.mp4\n无关文字`)
const codes = lib.listItems().map((i) => i.code).sort()
check('文本导入按番号分组', textResult.imported === 1 && textResult.updated === 1 && codes.join() === 'ABC-123,MIAB-473,SSNI-959', `${JSON.stringify(textResult)} codes=${codes.join()}`)

// 搜索 / 删除 / 清空
check('按关键词搜索', lib.listItems('有冈').length === 1 && lib.listItems('ssni').length === 1 && lib.listItems('不存在的词').length === 0)
check('落盘后可重新读回', fs.existsSync(path.join(tmp, 'jav-library.json')))
check('删除一部', lib.removeItem('miab-473') === 1 && lib.removeItem('miab-473') === 0 && lib.listItems().length === 2)
check('清空', lib.clearItems() === 2 && lib.getStats().total === 0)

// ---------------- HTTP 行为 ----------------
const express = (await import('express')).default
const cors = (await import('cors')).default
const { default: javLibraryRoutes } = await import(pathToFileURL(path.join(root, 'server/src/routes/jav-library.js')).href)

const app = express()
app.use('/api/jav/import', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Private-Network', 'true')
  next()
})
app.use('/api/jav/import', express.text({ type: 'text/plain', limit: '5mb' }))
app.use(cors({ origin: '*', methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'Range'] }))
app.use(express.json())
javLibraryRoutes(app)
const server = app.listen(0, '127.0.0.1')
await new Promise((resolve) => server.once('listening', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const call = (p, init) => fetch(base + p, init)

updateSettings({ javImportOrigins: 'https://ltxlib.dpdns.org' })

const preflight = await call('/api/jav/import', { method: 'OPTIONS', headers: { origin: 'https://ltxlib.dpdns.org', 'access-control-request-method': 'POST', 'access-control-request-private-network': 'true' } })
check('预检放行私有网络访问', preflight.status === 204 && preflight.headers.get('access-control-allow-private-network') === 'true' && preflight.headers.get('access-control-allow-origin') === '*', `status=${preflight.status}`)

const okImport = await call('/api/jav/import', {
  method: 'POST',
  headers: { 'content-type': 'text/plain', origin: 'https://ltxlib.dpdns.org' },
  body: JSON.stringify({ items: [{ code: 'MIAB-473', title: '来自书签', links: [MAGNET] }] }),
})
const okBody = await okImport.json()
check('白名单来源 + text/plain 导入成功', okImport.status === 200 && okBody.success && okBody.imported === 1 && okBody.addedLinks === 1, JSON.stringify(okBody))

const blocked = await call('/api/jav/import', {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
  body: JSON.stringify({ items: [{ code: 'X-1', links: [MAGNET] }] }),
})
check('非白名单来源被拒绝（403）', blocked.status === 403 && (await blocked.json()).success === false, `status=${blocked.status}`)

const local = await call('/api/jav/import', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ text: ED2K }),
})
check('无 Origin 的本机请求放行', local.status === 200 && (await local.json()).updated === 1)

const bigText = Array.from({ length: 2000 }, (_, i) => `magnet:?xt=urn:btih:${String(i).padStart(40, 'B')}&dn=BIG-${String(i).padStart(3, '0')}.mp4`).join('\n')
const big = await call('/api/jav/import', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: bigText })
const bigBody = await big.json()
check('超过 100KB 的文本请求体也能导入（5MB 上限）', big.status === 200 && bigBody.imported === 2000 && bigText.length > 100_000, `len=${bigText.length} ${JSON.stringify(bigBody).slice(0, 120)}`)

const bad = await call('/api/jav/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nope: 1 }) })
check('请求体形状不对返回 400', bad.status === 400)

const listed = await (await call('/api/jav/videos?q=MIAB')).json()
check('列表接口按关键词过滤', listed.success && listed.items.length === 1 && listed.items[0].code === 'MIAB-473' && listed.total >= 2001, `items=${listed.items.length} total=${listed.total}`)

const removed = await (await call('/api/jav/videos/MIAB-473', { method: 'DELETE' })).json()
check('删除接口', removed.success === true && removed.removed === 1)

server.close()
console.log(`\nRESULT pass=${pass} fail=${fail}`)
fs.rmSync(tmp, { recursive: true, force: true })
process.exit(fail > 0 ? 1 : 0)
