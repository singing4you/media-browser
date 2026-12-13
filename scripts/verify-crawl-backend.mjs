// 后端抓取逻辑验证：起一个本地 mock 资源站（模拟 WordPress REST），对 server/src/lib/madouqu.js
// 做确定性测试 —— 不依赖外网、不碰真实数据（临时 DB_PATH + 临时缓存目录）。
// 用法：node scripts/verify-crawl-backend.mjs
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = path.join(os.tmpdir(), `crawl-mock-${Date.now()}`)
fs.mkdirSync(tmp, { recursive: true })
process.env.DB_PATH = path.join(tmp, 'test.db')

// 动态导入：必须在设置 DB_PATH 之后再加载（配置与缓存目录都跟着 DB_PATH 走）
const { getCrawlRoles, getMoreCrawlRoles, resolveTag, crawlTag, saveTagCache, readTagCache, fetchCover, prefetchCovers, probeSource, warmSource, closeCrawlConnections, searchCrawlVideos } =
  await import(pathToFileURL(path.join(root, 'server/src/lib/madouqu.js')).href)
const { updateSettings } = await import(pathToFileURL(path.join(root, 'server/src/lib/settings.js')).href)

// ---------------- mock 源站 ----------------
const PORT = 4567
const ORIGIN = `http://127.0.0.1:${PORT}`
const ROLE_TOTAL = 150
const POST_TOTAL = 130
const roles = Array.from({ length: ROLE_TOTAL }, (_, i) => ({
  id: 100 + i,
  name: i === 0 ? '辛尤里' : `角色${i}`,
  count: 200 - i,
  link: `${ORIGIN}/video/tag/${encodeURIComponent(i === 0 ? '辛尤里' : `角色${i}`)}/`,
}))
const posts = Array.from({ length: POST_TOTAL }, (_, i) => {
  const hasMagnet = i % 5 !== 4
  // 部分磁力带 &amp; 转义的 dn / tr 参数
  const magnet = `magnet:?xt=urn:btih:${String(i).padStart(40, 'A')}${hasMagnet && i % 3 === 0 ? '&amp;dn=作品' + i + '&amp;tr=udp%3A%2F%2Ftracker.example%3A6969' : ''}`
  return {
    id: 5000 + i,
    date: `2026-0${1 + (i % 9)}-${String(1 + (i % 28)).padStart(2, '0')}T10:00:00`,
    link: `${ORIGIN}/video/tx${i}/`,
    title: { rendered: `作品标题 ${i}` },
    categories: [i % 2 ? 10 : 11],
    content: {
      rendered:
        `<p><img src="${ORIGIN}/img/${i}.webp" /></p>` +
        `<p>糖心片名：作品标题 ${i}</p>` +
        `<p><a title="model">麻豆女郎</a>：辛尤里${i % 4 === 0 ? '、苏樱花' : ''}</p>` +
        (hasMagnet ? `<p>下载地址：<a href="${magnet}">Magnet</a></p>` : '<p>下载地址：</p>'),
    },
  }
})

const requestLog = []
const server = http.createServer((req, res) => {
  const url = new URL(req.url, ORIGIN)
  requestLog.push(url.pathname + url.search)
  const json = (data, extraHeaders = {}) => {
    res.writeHead(200, { 'content-type': 'application/json', ...extraHeaders })
    res.end(JSON.stringify(data))
  }
  const p = url.pathname
  if (p.startsWith('/img/')) {
    res.writeHead(200, { 'content-type': 'image/webp' })
    res.end(Buffer.alloc(64, p))
    return
  }
  if (p === '/wp-json/wp/v2/categories') {
    return json([{ id: 10, name: '糖心VLOG' }, { id: 11, name: 'JVID' }])
  }
  if (p === '/wp-json/wp/v2/tags') {
    const perPage = Number(url.searchParams.get('per_page')) || 10
    const page = Number(url.searchParams.get('page')) || 1
    const slug = url.searchParams.get('slug')
    const search = url.searchParams.get('search')
    if (slug) return json(roles.filter((r) => encodeURIComponent(r.name).toLowerCase() === slug))
    if (search) return json(roles.filter((r) => r.name.includes(search)))
    const totalPages = Math.ceil(ROLE_TOTAL / perPage)
    if (page > totalPages) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ code: 'rest_post_invalid_page_number' }))
    }
    return json(roles.slice((page - 1) * perPage, page * perPage), {
      'x-wp-total': String(ROLE_TOTAL),
      'x-wp-totalpages': String(totalPages),
    })
  }
  if (p === '/wp-json/wp/v2/posts') {
    const perPage = Number(url.searchParams.get('per_page')) || 10
    const page = Number(url.searchParams.get('page')) || 1
    const totalPages = Math.ceil(posts.length / perPage)
    if (page > totalPages) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ code: 'rest_post_invalid_page_number' }))
    }
    return json(posts.slice((page - 1) * perPage, page * perPage), {
      'x-wp-total': String(posts.length),
      'x-wp-totalpages': String(totalPages),
    })
  }
  res.writeHead(404)
  res.end('not found')
})
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve))

// ---------------- 断言 ----------------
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

// 本地 mock 源站必须直连（别走系统代理）
updateSettings({ crawlSourceUrl: `${ORIGIN}/`, crawlProxyUrl: 'direct' })

// 角色：第 1 页优先返回，再补齐
const first = await getCrawlRoles()
check('第 1 页角色 100 个', first.roles.length === 100, `got ${first.roles.length}`)
check('hasMore=true', first.hasMore === true)
check('siteTotal=150', first.siteTotal === 150)
check('返回源站地址', first.sourceUrl === ORIGIN)
const more = await getMoreCrawlRoles()
check('补齐后 150 个', more.roles.length === 150 && more.hasMore === false, `got ${more.roles.length}`)
check('按作品数倒序', more.roles[0].count >= more.roles[1].count)
requestLog.length = 0
const again = await getCrawlRoles()
check('二次调用走缓存（无请求）', again.roles.length === 150 && requestLog.length === 0, `requests=${requestLog.length}`)

// 标签解析
const byId = await resolveTag({ tagId: 100 })
check('按 id 解析不访问源站', byId.name === '辛尤里' && requestLog.length === 0)
const byName = await resolveTag({ name: '角色7' })
check('按名字解析（slug 精确查）', byName.id === 107, JSON.stringify(byName))
const byUrl = await resolveTag({ name: `${ORIGIN}/video/tag/%E8%BE%9B%E5%B0%A4%E9%87%8C/` })
check('粘贴标签页地址解析', byUrl.id === 100, JSON.stringify(byUrl))

// 抓取
const progress = []
const result = await crawlTag({ id: 100, name: '辛尤里' }, { onProgress: (p) => progress.push(`${p.done}/${p.total}`) })
check('抓到 130 个视频', result.videos.length === 130, `got ${result.videos.length}`)
check('进度回调逐页递增', progress.length >= 2 && progress[0] === '100/130' && progress.at(-1) === '130/130', progress.join(' → '))
const withMagnet = result.videos.filter((v) => v.magnets.length > 0)
check('有磁力 104 个（每 5 个缺 1 个）', withMagnet.length === 104, `got ${withMagnet.length}`)
check('&amp; 已还原', withMagnet.every((v) => !v.magnets.some((m) => m.url.includes('&amp;'))))
check('带参数磁力保留 dn', withMagnet.some((v) => v.magnets[0].url.includes('&dn=')))
check('InfoHash 40 位大写', withMagnet.every((v) => /^[0-9A-F]{40}$/.test(v.magnets[0].infoHash)))
check('分类名已映射', result.videos[0].category === 'JVID' && result.videos[1].category === '糖心VLOG', result.videos[0].category)
check('女优解析（多人）', result.videos.some((v) => v.models.join('、') === '辛尤里、苏樱花') && result.videos.some((v) => v.models.join('、') === '辛尤里'))
check('按日期倒序', result.videos[0].date >= result.videos.at(-1).date)
check('封面域名自动登记', result.coverHosts.includes('127.0.0.1'))

// 缓存
saveTagCache({ id: 100, name: '辛尤里' }, result)
const cached = readTagCache(100)
check('结果缓存可读回', cached?.videos.length === 130 && cached.site === ORIGIN)

// 片名搜索（内存索引，基于已抓取的缓存；不访问源站）
const searchRequestsBefore = requestLog.length
const titleHit = searchCrawlVideos('作品标题 12')
check(
  '片名搜索命中标题',
  titleHit.total >= 1 && titleHit.results.some((video) => video.title === '作品标题 12'),
  `total=${titleHit.total}`,
)
check(
  '搜索结果带角色信息 + 磁力',
  titleHit.results.every((video) => video.role?.id === 100 && video.role?.name === '辛尤里') &&
    titleHit.results.some((video) => video.magnets.length > 0),
)
const modelHit = searchCrawlVideos('辛尤里')
check('搜索也匹配女优', modelHit.total === 130, `total=${modelHit.total}`)
check('搜索不访问源站', requestLog.length === searchRequestsBefore, `requests=${requestLog.length - searchRequestsBefore}`)
check('空关键词返回 0', searchCrawlVideos('   ').total === 0)
check('搜不到时返回 0', searchCrawlVideos('不存在的片名').total === 0)
check('limit 生效', searchCrawlVideos('作品标题', { limit: 5 }).results.length === 5)

// 封面代理
const cover = await fetchCover(result.videos[0].cover)
check('封面代理返回图片', cover.contentType === 'image/webp' && cover.buffer.length === 64)
const cachedCover = await fetchCover(result.videos[0].cover)
check('封面二次命中磁盘缓存', cachedCover.buffer.length === 64)
try {
  await fetchCover('http://evil.example/x.png')
  check('非白名单封面被拒绝', false)
} catch (e) {
  check('非白名单封面被拒绝', e.status === 403)
}

// 批量预缓存
let prefetchProgress = 0
const pre = await prefetchCovers(result.videos, { onProgress: () => (prefetchProgress += 1) })
check('批量预缓存全部完成', pre.done === 130 && prefetchProgress === 130, `done=${pre.done}`)

// 源站探测 + 保温
const probe = await probeSource(ORIGIN)
check('探测源站返回角色数', probe.siteTotal === 150 && probe.sample.length === 5)
try {
  await probeSource('not-a-url')
  check('非法地址被拒绝', false)
} catch (e) {
  check('非法地址被拒绝', e.status === 400)
}
const warm = await warmSource()
check('保温请求成功', warm.ok === true)
const warm2 = await warmSource()
check('15 秒内保温去重', warm2.skipped === true)

// 换源站后缓存隔离
updateSettings({ crawlSourceUrl: 'https://example.invalid' })
check('换源站后旧结果缓存不再命中', readTagCache(100) === null)

closeCrawlConnections()
server.close()
console.log(`\nRESULT pass=${pass} fail=${fail}`)
fs.rmSync(tmp, { recursive: true, force: true })
process.exit(fail > 0 ? 1 : 0)
