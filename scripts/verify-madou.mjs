// 麻豆削刮验证：临时 DB + 临时资源站缓存，验证「本地视频 ↔ 资源站作品 / 模特」的分组与匹配。
// 用法：node scripts/verify-madou.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = path.join(os.tmpdir(), `madou-${Date.now()}`)
fs.mkdirSync(path.join(tmp, 'crawl-cache'), { recursive: true })
process.env.DB_PATH = path.join(tmp, 'media.db')
process.env.MEDIA_PATHS = path.join(tmp, 'media')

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

// 资源站缓存（和真实缓存同结构；tag 名就是模特名）
fs.writeFileSync(
  path.join(tmp, 'crawl-cache', 'tag-1.json'),
  JSON.stringify({
    site: 'https://madouqu4.shop',
    tagId: 1,
    name: '模特甲',
    fetchedAt: Date.now(),
    total: 2,
    coverHosts: ['img.madouqu4.shop'],
    videos: [
      {
        id: 101,
        title: '测试作品甲 中文标题',
        date: '2026-12-01',
        link: 'https://madouqu4.shop/video/a/',
        cover: 'https://img.madouqu4.shop/a.webp',
        category: '糖心VLOG',
        models: ['模特甲'],
        magnets: [{ url: 'magnet:?xt=urn:btih:' + 'A'.repeat(40), infoHash: 'A'.repeat(40), label: '' }],
      },
    ],
  }),
)
fs.writeFileSync(
  path.join(tmp, 'crawl-cache', 'tag-2.json'),
  JSON.stringify({
    site: 'https://madouqu4.shop',
    tagId: 2,
    name: '模特乙',
    fetchedAt: Date.now(),
    total: 1,
    coverHosts: ['img.madouqu4.shop'],
    videos: [
      {
        id: 102,
        title: '测试作品乙 另一个标题',
        date: '2026-11-20',
        link: 'https://madouqu4.shop/video/b/',
        cover: 'https://img.madouqu4.shop/b.webp',
        category: '麻豆传媒',
        models: ['模特乙'],
        magnets: [{ url: 'magnet:?xt=urn:btih:' + 'B'.repeat(40), infoHash: 'B'.repeat(40), label: '' }],
      },
    ],
  }),
)

const db = await import(pathToFileURL(path.join(root, 'server/src/db/index.js')).href)
db.createVideo({ name: '测试作品甲 中文标题.mp4', path: path.join(tmp, 'media', '测试作品甲 中文标题.mp4'), size: 1024 ** 3 })
db.createVideo({ name: '无关文件.mp4', path: path.join(tmp, 'media', '无关文件.mp4'), size: 1024 })
db.createVideo({ name: '随便.mp4', path: path.join(tmp, 'media', '模特乙', '随便.mp4'), size: 1024 })

const madou = await import(pathToFileURL(path.join(root, 'server/src/lib/madou-library.js')).href)

const stats = madou.scanVideos()
check('削刮：3 个视频，命中 1 个', stats.videos === 3 && stats.matched === 1 && stats.unmatched === 2, JSON.stringify(stats))

const matched = madou.listMatches({ filter: 'matched' })
check(
  '命中的作品 / 模特正确',
  matched.total === 1 && matched.items[0].work?.title === '测试作品甲 中文标题' && matched.items[0].model === '模特甲' && matched.items[0].score >= 0.9,
  JSON.stringify(matched.items[0]),
)
check('封面 / 磁力从资源站作品带出', matched.items[0].work?.cover === 'https://img.madouqu4.shop/a.webp' && matched.items[0].work?.magnets.length === 1)
check('未匹配的视频里能看到文件名', madou.listMatches({ filter: 'unmatched' }).items.some((item) => item.name === '无关文件.mp4'))

const models = madou.listModels()
check('模特按资源站角色分组（2 位）', models.length === 2 && models.every((model) => model.works === 1), models.map((m) => `${m.role}:${m.works}`).join(','))
const modelA = models.find((model) => model.role === '模特甲')
check('模特带本地已匹配数 / 封面', modelA?.localCount === 1 && modelA?.cover === 'https://img.madouqu4.shop/a.webp')

const works = madou.listWorks({ role: '模特甲' })
check('模特的作品列表带本地文件', works.length === 1 && works[0].local.length === 1 && works[0].local[0].path.endsWith('测试作品甲 中文标题.mp4'), JSON.stringify(works[0].local))

try {
  fs.rmSync(tmp, { recursive: true, force: true })
} catch {
  // better-sqlite3 的库文件还被进程占着：临时目录留给系统清理
}
console.log(`\nRESULT pass=${pass} fail=${fail}`)
process.exit(fail > 0 ? 1 : 0)
