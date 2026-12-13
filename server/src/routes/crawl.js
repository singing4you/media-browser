// =============================================================================
// 资源爬取（麻豆区等资源站磁力链接）：角色列表 / 启动抓取任务 / 轮询进度 / 封面图代理 /
// 源站探测 / 连接保温。抓取走 WordPress REST API，任务在内存里异步跑，前端轮询拿增量结果
// =============================================================================

import { asyncHandler } from '../lib/http.js'
import {
  getCrawlRoles,
  getMoreCrawlRoles,
  resolveTag,
  readTagCache,
  saveTagCache,
  crawlTag,
  fetchCover,
  prefetchCovers,
  probeSource,
  warmSource,
  describeNetworkError,
  searchCrawlVideos,
  listLibraryVideos,
} from '../lib/madouqu.js'
import { startBulkCrawl, stopBulkCrawl, getBulkStatus } from '../lib/crawl-bulk.js'
import { exportCrawlLibrary } from '../lib/crawl-export.js'

// 内存任务表：jobId -> job。只保留最近 20 个，避免长跑内存膨胀
const jobs = new Map()
const JOB_LIMIT = 20
let jobSeq = 0

function publicJob(job, offset) {
  return {
    id: job.id,
    tagId: job.tagId,
    name: job.name,
    status: job.status,
    // connecting = 还在等源站第一页；fetching = 已有结果在陆续返回
    phase: job.phase,
    startedAt: job.startedAt,
    total: job.total,
    done: job.done,
    error: job.error || null,
    cached: Boolean(job.cached),
    fetchedAt: job.fetchedAt || 0,
    // 抓取完成后后台缓存封面的进度（源站图片以后失效也能显示）
    coverCaching: Boolean(job.coverCaching),
    coverDone: job.coverDone || 0,
    coverTotal: job.coverTotal || 0,
    videos: job.videos.slice(offset),
  }
}

function pruneJobs() {
  if (jobs.size <= JOB_LIMIT) return
  const finished = [...jobs.values()]
    .filter((job) => job.status !== 'running')
    .sort((a, b) => a.createdAt - b.createdAt)
  while (jobs.size > JOB_LIMIT && finished.length > 0) {
    jobs.delete(finished.shift().id)
  }
}

function createJob(tag, status) {
  const job = {
    id: String(++jobSeq),
    tagId: tag.id,
    name: tag.name,
    status,
    phase: status === 'running' ? 'connecting' : 'done',
    startedAt: Date.now(),
    total: 0,
    done: 0,
    videos: [],
    error: null,
    cached: false,
    fetchedAt: 0,
    createdAt: Date.now(),
  }
  jobs.set(job.id, job)
  pruneJobs()
  return job
}

// 抓取完成后台把封面缓存到本地：之后源站图片失效也能显示，滚动列表不用再回源
function startCoverPrefetch(job) {
  const targets = job.videos.filter((video) => video.cover)
  if (targets.length === 0) return
  job.coverCaching = true
  job.coverDone = 0
  job.coverTotal = targets.length
  prefetchCovers(targets, {
    onProgress: ({ done, total }) => {
      job.coverDone = done
      job.coverTotal = total
    },
  })
    .catch((error) => console.error('[Crawl] 封面缓存失败：', error))
    .finally(() => {
      job.coverCaching = false
    })
}

// 抓取任务本体：成功后落盘缓存；失败时若已有旧缓存则回退展示旧结果
async function runJob(job) {
  try {
    const result = await crawlTag(
      { id: job.tagId, name: job.name },
      {
        onProgress: ({ done, total, videos }) => {
          job.phase = 'fetching'
          job.done = done
          job.total = total
          // 边抓边返回结果：前端轮询按 offset 增量取，第一页抓完就能看到
          if (videos) job.videos = videos
        },
      },
    )
    job.videos = result.videos
    job.total = job.videos.length
    job.done = job.videos.length
    job.fetchedAt = result.fetchedAt
    job.status = 'done'
    job.phase = 'done'
    saveTagCache({ id: job.tagId, name: job.name }, result)
    console.log(`[Crawl] 「${job.name}」抓取完成：${job.videos.length} 个视频，开始缓存封面`)
    startCoverPrefetch(job)
  } catch (error) {
    console.error('[Crawl] Error:', error)
    const cached = readTagCache(job.tagId)
    if (cached) {
      job.videos = cached.videos
      job.total = cached.videos.length
      job.done = cached.videos.length
      job.fetchedAt = cached.fetchedAt
      job.error = `${describeNetworkError(error)}，显示的是上次缓存`
      startCoverPrefetch(job)
    } else {
      job.error = `${describeNetworkError(error)}（可稍后重试，或在「源站」里更换地址）`
    }
    job.status = 'error'
    job.phase = 'done'
  }
}

export default function (app) {
  // 热门角色（第 1 页优先返回；refresh=1 强制回源站刷新）
  app.get('/api/crawl/roles', asyncHandler(async (req, res) => {
    try {
      const result = await getCrawlRoles({ refresh: req.query.refresh === '1' })
      res.json({ success: true, ...result })
    } catch (error) {
      console.error('[Crawl] 角色列表加载失败：', error)
      res.status(502).json({ success: false, error: `${describeNetworkError(error)}（可稍后重试，或在「源站」里更换地址）` })
    }
  }))

  // 补齐第 2 页起的热门角色（前端在 hasMore 时自动调用）
  app.get('/api/crawl/roles/more', asyncHandler(async (req, res) => {
    const result = await getMoreCrawlRoles()
    res.json({ success: true, ...result })
  }))

  // 按片名搜索已抓取的作品（也匹配女优 / 分类 / 角色名）
  app.get('/api/crawl/search', asyncHandler(async (req, res) => {
    const query = String(req.query.q || '').slice(0, 80)
    const limit = Number(req.query.limit) || 200
    res.json({ success: true, ...searchCrawlVideos(query, { limit }) })
  }))

  // 全部已抓取的作品（按发布日期倒序；资源页落地页拿去做本地筛选与搜索）
  app.get('/api/crawl/videos', asyncHandler(async (req, res) => {
    res.json({ success: true, ...listLibraryVideos() })
  }))

  // 启动抓取：body { tagId } 或 { name }（也接受直接粘贴的标签页 URL）
  //   refresh=true 忽略缓存重新抓；cacheOnly=true 只查缓存、没有就返回 job: null（不触发抓取）
  app.post('/api/crawl/start', asyncHandler(async (req, res) => {
    const { tagId, name, refresh, cacheOnly } = req.body || {}

    let tag
    try {
      tag = await resolveTag({ tagId, name })
    } catch (error) {
      res.status(error.status || 500).json({ success: false, error: error.message || '角色解析失败' })
      return
    }
    if (!tag) {
      res.status(404).json({ success: false, error: '没有在源站上找到这个角色标签' })
      return
    }

    // 同一标签已有进行中的任务：直接复用，避免重复请求站点
    const running = [...jobs.values()].find(
      (job) => job.tagId === tag.id && job.status === 'running',
    )
    if (running) {
      res.json({ success: true, job: publicJob(running, 0) })
      return
    }

    // 命中磁盘缓存：立即返回，前端不用等；封面在后台补齐（已缓存的封面会秒过）
    if (refresh !== true) {
      const cached = readTagCache(tag.id)
      if (cached) {
        const job = createJob(tag, 'done')
        job.videos = cached.videos
        job.total = cached.videos.length
        job.done = cached.videos.length
        job.fetchedAt = cached.fetchedAt
        job.cached = true
        res.json({ success: true, job: publicJob(job, 0) })
        startCoverPrefetch(job)
        return
      }
      // 只查缓存（选中角色时用）：没有就不抓，等用户点「开始爬取」
      if (cacheOnly === true) {
        res.json({ success: true, job: null })
        return
      }
    }

    // 没有缓存：先回任务 id，抓取在后台跑，前端轮询 jobs/:id?offset=<已有数量>
    const job = createJob(tag, 'running')
    res.json({ success: true, job: publicJob(job, 0) })
    runJob(job)
  }))

  // 轮询任务进度 + 增量结果（offset = 前端已拿到的视频数）
  app.get('/api/crawl/jobs/:id', asyncHandler(async (req, res) => {
    const job = jobs.get(String(req.params.id))
    if (!job) {
      res.status(404).json({ success: false, error: '任务不存在或已过期，请重新爬取' })
      return
    }
    const offset = Math.max(0, Number(req.query.offset) || 0)
    res.json({ success: true, job: publicJob(job, offset) })
  }))

  // 封面图代理：站点图片有防盗链，前端统一走后端转一次（页面可见的请求优先于后台预缓存）
  app.get('/api/crawl/cover', asyncHandler(async (req, res) => {
    try {
      const { contentType, buffer } = await fetchCover(req.query.url)
      res.setHeader('content-type', contentType)
      res.setHeader('cache-control', 'public, max-age=86400')
      res.send(buffer)
    } catch (error) {
      res.status(error.status || 502).json({ success: false, error: error.message || '封面获取失败' })
    }
  }))

  // 连接保温：前端打开资源页时每 30 秒调一次，让连接池保持存活，抓取时不用重新握手
  app.post('/api/crawl/warm', asyncHandler(async (req, res) => {
    res.json({ success: true, ...(await warmSource()) })
  }))

  // 一键爬取全部热门角色（慢速串行，已抓过的跳过，可随时停止）
  app.post('/api/crawl/bulk/start', asyncHandler(async (req, res) => {
    const status = await startBulkCrawl({ refresh: req.body?.refresh === true })
    res.json({ success: true, ...status })
  }))

  app.get('/api/crawl/bulk/status', asyncHandler(async (req, res) => {
    res.json({ success: true, ...getBulkStatus() })
  }))

  app.post('/api/crawl/bulk/stop', asyncHandler(async (req, res) => {
    res.json({ success: true, ...stopBulkCrawl() })
  }))

  // 手动导出仓库数据（crawl-library/），不抓取
  app.post('/api/crawl/library/export', asyncHandler(async (req, res) => {
    res.json({ success: true, ...exportCrawlLibrary() })
  }))

  // 测试一个源站地址是否可用（不改配置）
  app.post('/api/crawl/source/test', asyncHandler(async (req, res) => {
    try {
      const result = await probeSource(req.body?.url)
      res.json({ success: true, ...result })
    } catch (error) {
      console.error('[Crawl] 源站探测失败：', error)
      res.status(error.status || 502).json({ success: false, error: error.status === 400 ? error.message : describeNetworkError(error) })
    }
  }))
}
