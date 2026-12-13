// =============================================================================
// 把抓取缓存导出成「仓库里的数据」：crawl-library/ 下的角色列表 + 磁力链接 CSV。
// 只导出文字数据：封面图是 NSFW，图片和图片地址都不进仓库。
// 调用时机：批量爬取每隔若干角色自动导出一次、批量结束导出一次，也可手动触发
// （POST /api/crawl/library/export）。
// =============================================================================

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getLoadedRoles, getSourceUrl, listTagCaches } from './madouqu.js'

// server/src/lib -> 项目根目录
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const libraryDir = path.join(rootDir, 'crawl-library')

function csvCell(value) {
  const text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function writeAtomic(file, content) {
  const tmp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(tmp, content, 'utf8')
  fs.renameSync(tmp, file)
}

function formatTime(timestamp) {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * 导出当前源站已抓取的全部角色数据到 crawl-library/：
 *   roles.json   角色列表（含作品数 / 已抓作品数 / 磁力条数 / 抓取时间）
 *   magnets.csv  一行一个磁力链接（角色 / 标题 / 日期 / 分类 / 女优 / InfoHash / 链接 / 详情页）
 *   README.md    数据说明
 */
export function exportCrawlLibrary() {
  const caches = listTagCaches()
  if (caches.length === 0) {
    return { dir: libraryDir, roles: 0, videos: 0, magnets: 0, bytes: 0, exportedAt: 0 }
  }

  const knownRoles = new Map(getLoadedRoles().map((role) => [role.id, role]))
  const exportedAt = Date.now()
  const rows = []
  const roleRecords = []
  let videoCount = 0
  let magnetCount = 0

  for (const cache of caches) {
    const magnets = cache.videos.reduce((sum, video) => sum + video.magnets.length, 0)
    videoCount += cache.videos.length
    magnetCount += magnets
    const metaRole = knownRoles.get(cache.tagId)
    // 角色名以角色列表为准（早期用 tagId 直接抓时缓存里可能只有「标签 55」这种占位名）
    const roleName = metaRole?.name || cache.name
    roleRecords.push({
      id: cache.tagId,
      name: roleName,
      siteCount: metaRole?.count ?? null,
      videos: cache.videos.length,
      magnets,
      fetchedAt: formatTime(cache.fetchedAt),
      url: metaRole?.url || `${getSourceUrl()}/video/tag/${encodeURIComponent(roleName)}/`,
    })

    for (const video of cache.videos) {
      for (const magnet of video.magnets) {
        rows.push([
          roleName,
          video.title,
          video.date,
          video.category,
          video.models.join('、'),
          magnet.infoHash,
          magnet.url,
          magnet.label,
          video.link,
        ])
      }
    }
  }

  roleRecords.sort((a, b) => b.videos - a.videos || a.name.localeCompare(b.name, 'zh'))
  rows.sort((a, b) => (a[0] === b[0] ? (a[2] < b[2] ? 1 : a[2] > b[2] ? -1 : 0) : a[0].localeCompare(b[0], 'zh')))

  fs.mkdirSync(libraryDir, { recursive: true })

  const rolesJson = {
    source: getSourceUrl(),
    exportedAt: formatTime(exportedAt),
    roleCount: roleRecords.length,
    videoCount,
    magnetCount,
    roles: roleRecords,
  }
  writeAtomic(path.join(libraryDir, 'roles.json'), `${JSON.stringify(rolesJson, null, 2)}\n`)

  const header = ['角色', '标题', '发布日期', '分类', '女优', 'InfoHash', '磁力链接', '磁力名称', '详情页']
  const csv = `\ufeff${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
  writeAtomic(path.join(libraryDir, 'magnets.csv'), csv)

  writeAtomic(
    path.join(libraryDir, 'README.md'),
    [
      '# 资源库（crawl-library）',
      '',
      '由 MediaTube「资源」页抓取生成的数据快照，**只包含文字数据，不包含任何图片**（封面是 NSFW 图片，不提交到仓库）。',
      '',
      `- 源站：${getSourceUrl()}`,
      `- 导出时间：${formatTime(exportedAt)}`,
      `- 角色：${roleRecords.length} 个`,
      `- 作品：${videoCount} 个`,
      `- 磁力链接：${magnetCount} 条`,
      '',
      '## 文件',
      '',
      '| 文件 | 内容 |',
      '| --- | --- |',
      '| `roles.json` | 角色列表：id、名字、源站作品数、已抓作品数、磁力条数、抓取时间 |',
      '| `magnets.csv` | 一行一个磁力链接（UTF-8 BOM，Excel 可直接打开） |',
      '',
      '## 重新生成',
      '',
      '在「资源」页点「一键爬取全部角色」（会逐个慢慢抓，避免源站封 IP），或在项目根目录执行：',
      '',
      '```bash',
      'curl -X POST http://127.0.0.1:3002/api/crawl/library/export',
      '```',
      '',
      '数据来自 `server/data/crawl-cache/`（该目录不进仓库），本目录是可提交的导出结果。',
      '',
    ].join('\n'),
  )

  const bytes =
    fs.statSync(path.join(libraryDir, 'roles.json')).size +
    fs.statSync(path.join(libraryDir, 'magnets.csv')).size +
    fs.statSync(path.join(libraryDir, 'README.md')).size

  console.log(
    `[Crawl] 已导出资源库：${roleRecords.length} 个角色 / ${videoCount} 个作品 / ${magnetCount} 条磁力（${(bytes / 1024 / 1024).toFixed(1)}MB）`,
  )

  return {
    dir: libraryDir,
    roles: roleRecords.length,
    videos: videoCount,
    magnets: magnetCount,
    bytes,
    exportedAt,
  }
}
