// 资源爬取页签的状态：角色列表（后端缓存 12 小时）+ 抓取任务轮询 + 增量结果
// 组件不直接发请求（和其余 store 一致），只通过这个 hook 读写
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fetchBulkStatus,
  fetchCrawlRoles,
  fetchCrawlJob,
  fetchMoreCrawlRoles,
  fetchCrawlLibrary,
  startBulkCrawl,
  startCrawl,
  stopBulkCrawl,
  warmCrawlSource,
} from '../../api'
import type {
  CrawlBulkStatus,
  CrawlJob,
  CrawlProxyStatus,
  CrawlRole,
  CrawlSearchItem,
  CrawlVideo,
} from '../../api/types'

// 上次选的角色（切换页签/刷新后不用重选）
const LAST_ROLE_KEY = 'mediatube.crawl.role.v1'
// 连接保温间隔：后端连接池 keep-alive 60 秒，30 秒打一次就能一直保持热连接
const WARM_INTERVAL = 30_000
const POLL_INTERVAL = 600
// 抓取结束后等封面后台缓存的轮询间隔
const COVER_POLL_INTERVAL = 1_500

// 任务元数据（轮询时视频是增量的，单独放在 videos 里）
export type CrawlJobMeta = Omit<CrawlJob, 'videos'>

export interface CrawlRolesMeta {
  // 当前源站地址（源站设置里可随时替换）
  sourceUrl: string
  // 当前生效的网络代理
  proxy?: CrawlProxyStatus
  // 已加载的角色数 / 站点角色总数 / 是否只是热门角色 / 是否有分页失败 / 缓存是否过期
  total: number
  siteTotal: number
  truncated: boolean
  partial: boolean
  stale: boolean
  fetchedAt: number
}

const EMPTY_META: CrawlRolesMeta = {
  sourceUrl: '',
  total: 0,
  siteTotal: 0,
  truncated: false,
  partial: false,
  stale: false,
  fetchedAt: 0,
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

function toJobMeta(job: CrawlJob): CrawlJobMeta {
  return {
    id: job.id,
    tagId: job.tagId,
    name: job.name,
    status: job.status,
    phase: job.phase,
    startedAt: job.startedAt,
    total: job.total,
    done: job.done,
    error: job.error,
    cached: job.cached,
    fetchedAt: job.fetchedAt,
    coverCaching: job.coverCaching,
    coverDone: job.coverDone,
    coverTotal: job.coverTotal,
  }
}

function loadLastRole(): CrawlRole | null {
  try {
    const raw = localStorage.getItem(LAST_ROLE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed.id === 'number' && typeof parsed.name === 'string') {
      return { id: parsed.id, name: parsed.name, count: parsed.count || 0, url: parsed.url || '' }
    }
  } catch {
    /* 本地存储损坏当作没选过 */
  }
  return null
}

function persistRole(role: CrawlRole | null) {
  try {
    if (role) {
      localStorage.setItem(LAST_ROLE_KEY, JSON.stringify({ id: role.id, name: role.name, count: role.count, url: role.url }))
    } else {
      localStorage.removeItem(LAST_ROLE_KEY)
    }
  } catch {
    /* 隐私模式写不了 localStorage，不影响功能 */
  }
}

function applyRoles(
  data: Awaited<ReturnType<typeof fetchCrawlRoles>>,
  setRoles: (roles: CrawlRole[]) => void,
  setMeta: (meta: CrawlRolesMeta) => void,
) {
  setRoles(data.roles || [])
  setMeta({
    sourceUrl: data.sourceUrl || '',
    proxy: data.proxy,
    total: data.total || data.roles?.length || 0,
    siteTotal: data.siteTotal || data.roles?.length || 0,
    truncated: Boolean(data.truncated),
    partial: Boolean(data.partial),
    stale: Boolean(data.stale),
    fetchedAt: data.fetchedAt || 0,
  })
}

export function useCrawl(active: boolean) {
  const [roles, setRoles] = useState<CrawlRole[]>([])
  const [rolesLoading, setRolesLoading] = useState(false)
  const [rolesLoadingMore, setRolesLoadingMore] = useState(false)
  const [rolesError, setRolesError] = useState('')
  const [rolesMeta, setRolesMeta] = useState<CrawlRolesMeta>(EMPTY_META)
  const [selectedRole, setSelectedRole] = useState<CrawlRole | null>(loadLastRole)

  const [job, setJob] = useState<CrawlJobMeta | null>(null)
  const [videos, setVideos] = useState<CrawlVideo[]>([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  // 一键爬取全部角色（慢速后台任务）的状态
  const [bulk, setBulk] = useState<CrawlBulkStatus | null>(null)
  const [bulkError, setBulkError] = useState('')
  const [bulkStarting, setBulkStarting] = useState(false)
  // 全部已抓取的作品（落地页「全部作品」网格 + 本地搜索）
  const [library, setLibrary] = useState<CrawlSearchItem[]>([])
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [libraryError, setLibraryError] = useState('')
  const libraryLoadedRef = useRef(false)

  // 全部作品：一次拉全量（后端内存索引；之后本地筛选/搜索不再走网络）
  const loadLibrary = useCallback(async (force = false) => {
    if (!force && libraryLoadedRef.current) return
    setLibraryLoading(true)
    setLibraryError('')
    try {
      const data = await fetchCrawlLibrary()
      // 同一部作品可能挂在多个角色标签下：按视频 id 去重（保留日期倒序里先出现的）
      const seen = new Set<number>()
      const unique: CrawlSearchItem[] = []
      for (const item of data.items) {
        if (seen.has(item.id)) continue
        seen.add(item.id)
        unique.push(item)
      }
      setLibrary(unique)
      libraryLoadedRef.current = true
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : '作品库加载失败')
    } finally {
      setLibraryLoading(false)
    }
  }, [])

  // 每次重新抓取/切换角色/卸载 +1：旧轮询循环发现 token 变了就自己退出，结果丢弃
  const runToken = useRef(0)
  const videosRef = useRef<CrawlVideo[]>([])
  const rolesRequested = useRef(false)
  const hasMoreRef = useRef(false)

  // 轮询任务：offset 从 ref 取已拿到的数量（state 在回调里可能是旧值），
  // 抓取进度和增量结果都在这个循环里更新，结束/出错/被新任务顶掉时退出。
  // 抓取结束后封面还在后台缓存（coverCaching），继续低频轮询到缓存结束，让页面能显示进度。
  const pollLoop = useCallback(async (jobId: string, token: number) => {
    // 任务刚结束时封面缓存可能还没启动，连续几次「没在缓存」就停止轮询
    let idlePolls = 0
    // 任务结束后把新抓到的作品并进「全部作品」（只刷新一次）
    let libraryRefreshed = false
    while (token === runToken.current) {
      await sleep(POLL_INTERVAL)
      if (token !== runToken.current) return

      const result = await fetchCrawlJob(jobId, videosRef.current.length)
      if (token !== runToken.current) return
      if (!result) {
        setRunning(false)
        setError('任务查询失败（后端可能已重启），请重新爬取')
        return
      }

      if (result.videos.length > 0) {
        videosRef.current = [...videosRef.current, ...result.videos]
        setVideos(videosRef.current)
      }
      setJob(toJobMeta(result))

      if (result.status === 'running') {
        idlePolls = 0
        continue
      }

      setRunning(false)
      if (!libraryRefreshed) {
        libraryRefreshed = true
        void loadLibrary(true)
      }
      if (result.status === 'error') setError(result.error || '抓取失败')
      if (result.coverCaching) {
        idlePolls = 0
        await sleep(COVER_POLL_INTERVAL)
        continue
      }
      idlePolls += 1
      if (idlePolls >= 3) return
      await sleep(COVER_POLL_INTERVAL)
    }
  }, [loadLibrary])

  const resetResults = useCallback(() => {
    runToken.current += 1
    videosRef.current = []
    setVideos([])
    setJob(null)
    setRunning(false)
    setError('')
  }, [])

  // 角色列表：第一次切到「资源」页签时才加载（StrictMode 双执行用 ref 去重），
  // 之后常驻内存；不在首屏时不做任何源站请求
  const loadRoles = useCallback(async (refresh = false) => {
    setRolesLoading(true)
    setRolesError('')
    try {
      const data = await fetchCrawlRoles(refresh)
      applyRoles(data, setRoles, setRolesMeta)
      hasMoreRef.current = Boolean(data.hasMore)
      if (data.error) setRolesError(data.error)
    } catch (err) {
      setRolesError(err instanceof Error ? err.message : '角色列表加载失败')
    } finally {
      setRolesLoading(false)
    }
  }, [])

  // 第 2 页起的热门角色：首屏拿到第 1 页后自动补齐（失败不影响已显示的角色）
  const loadMoreRoles = useCallback(async () => {
    if (!hasMoreRef.current) return
    hasMoreRef.current = false
    setRolesLoadingMore(true)
    try {
      const data = await fetchMoreCrawlRoles()
      applyRoles(data, setRoles, setRolesMeta)
    } catch {
      /* 补齐失败时保留第 1 页 */
    } finally {
      setRolesLoadingMore(false)
    }
  }, [])

  // 收到任务响应（抓取中 / 已完成 / 出错）：写入结果并开始轮询
  // （已完成的也要轮询：封面可能正在后台缓存，页面要显示进度）
  const applyJob = useCallback(
    (started: CrawlJob, token: number) => {
      setJob(toJobMeta(started))
      videosRef.current = started.videos || []
      setVideos(videosRef.current)
      if (started.status !== 'running') {
        setRunning(false)
        if (started.status === 'error') setError(started.error || '抓取失败')
      }
      void pollLoop(started.id, token)
    },
    [pollLoop],
  )

  // 读某个热门角色（已知 tagId）的本地缓存：命中则秒出结果，不触发抓取
  const loadCache = useCallback(
    async (role: CrawlRole) => {
      if (role.id <= 0) return
      const token = runToken.current
      try {
        const cached = await startCrawl({ tagId: role.id, cacheOnly: true })
        if (token !== runToken.current || !cached) return
        applyJob(cached, token)
      } catch {
        /* 查缓存失败不打扰用户，点「开始爬取」时再报错 */
      }
    },
    [applyJob],
  )

  useEffect(() => {
    if (!active || rolesRequested.current) return
    rolesRequested.current = true
    // 恢复上次选中的角色：直接读出它的本地缓存（与角色列表并行，不等它）
    const restored = loadLastRole()
    void Promise.resolve()
      .then(() => (restored ? loadCache(restored) : undefined))
      .then(() => loadRoles(false))
      .then(() => loadMoreRoles())
      .then(() => loadLibrary())
  }, [active, loadRoles, loadMoreRoles, loadCache, loadLibrary])

  // 一键爬取跑完：把新抓到的角色并进「全部作品」（只在 running → done 时刷新一次）
  const lastBulkStatus = useRef<string | undefined>(undefined)
  useEffect(() => {
    const status = bulk?.status
    if (status === 'done' && lastBulkStatus.current === 'running') void loadLibrary(true)
    lastBulkStatus.current = status
  }, [bulk?.status, loadLibrary])

  // 连接保温：资源页打开期间每 30 秒打一次，点「开始爬取」时不用重新握手
  useEffect(() => {
    if (!active) return
    warmCrawlSource()
    const timer = window.setInterval(warmCrawlSource, WARM_INTERVAL)
    return () => window.clearInterval(timer)
  }, [active])

  // 批量爬取状态：页面打开时先拉一次（刷新页面也能接上后台任务），运行中每 2 秒刷新
  const bulkStatus = bulk?.status
  useEffect(() => {
    if (!active) return
    let cancelled = false
    const tick = async () => {
      const status = await fetchBulkStatus()
      if (cancelled || !status) return
      setBulk(status)
    }
    void tick()
    const timer = window.setInterval(tick, bulkStatus === 'running' ? 2_000 : 8_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [active, bulkStatus])

  const startBulk = useCallback(async () => {
    setBulkError('')
    setBulkStarting(true)
    try {
      setBulk(await startBulkCrawl(false))
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : '启动批量爬取失败')
    } finally {
      setBulkStarting(false)
    }
  }, [])

  const stopBulk = useCallback(async () => {
    try {
      const status = await stopBulkCrawl()
      if (status) setBulk(status)
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : '停止失败')
    }
  }, [])

  // 卸载时停掉轮询（面板常驻，正常不会触发；保险）
  useEffect(() => {
    return () => {
      runToken.current += 1
    }
  }, [])

  // 选中角色：清空旧结果；热门角色（已知 tagId）顺手把本地缓存读出来（命中则秒出）
  const selectRole = useCallback(
    (role: CrawlRole | null) => {
      resetResults()
      setSelectedRole(role)
      persistRole(role)
      if (role) void loadCache(role)
    },
    [loadCache, resetResults],
  )

  // 开始 / 重新抓取当前角色。已有结果时忽略缓存重新抓（refresh=true）
  const run = useCallback(async () => {
    if (!selectedRole) return
    runToken.current += 1
    const token = runToken.current
    const hasResults = videosRef.current.length > 0

    setError('')
    setJob(null)
    videosRef.current = []
    setVideos([])
    setRunning(true)

    try {
      const started = await startCrawl(
        selectedRole.id > 0
          ? { tagId: selectedRole.id, name: selectedRole.name, refresh: hasResults }
          : { name: selectedRole.name, refresh: hasResults },
      )
      if (token !== runToken.current) return
      if (!started) {
        setRunning(false)
        return
      }
      applyJob(started, token)
    } catch (err) {
      if (token !== runToken.current) return
      setRunning(false)
      setError(err instanceof Error ? err.message : '抓取失败')
    }
  }, [applyJob, selectedRole])

  // 源站地址改了：角色列表强制刷新、清空当前角色与结果（不同源站的标签 id 不通用）
  const reloadForNewSource = useCallback(async () => {
    resetResults()
    setSelectedRole(null)
    persistRole(null)
    hasMoreRef.current = false
    await loadRoles(true)
    await loadMoreRoles()
  }, [loadMoreRoles, loadRoles, resetResults])

  return {
    roles,
    rolesLoading,
    rolesLoadingMore,
    rolesError,
    rolesMeta,
    loadRoles,
    selectedRole,
    selectRole,
    job,
    videos,
    running,
    error,
    run,
    bulk,
    bulkError,
    bulkStarting,
    startBulk,
    stopBulk,
    library,
    libraryLoading,
    libraryError,
    loadLibrary,
    reloadForNewSource,
  }
}
