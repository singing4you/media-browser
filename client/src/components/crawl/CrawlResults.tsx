// 资源页签 · 角色作品列表：封面网格 / 列表两种视图，支持多选、单条/批量复制磁力、导出 CSV。
// 抓取全部在后端完成，这里只负责筛选、排序、选择与展示；封面由后端代理并落盘缓存。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  LayoutGrid,
  List,
  Magnet,
  Search,
  X,
} from 'lucide-react'
import type { CrawlRole, CrawlVideo } from '../../api/types'
import type { CrawlJobMeta } from '../../lib/store/useCrawl'
import { Spinner } from '../home/Spinner'
import { CrawlCover } from './CrawlCover'
import { CrawlDetailModal } from './CrawlDetailModal'
import { avatarInitial, avatarTone, copyToClipboard, csvCell, formatWhen, shortHash } from './crawl-utils'

// 每次渲染的作品数（滚动到底自动追加，避免一次挂 200+ 张封面）
const PAGE_SIZE = 60
const ONLY_WITH_MAGNET_KEY = 'mediatube.crawl.onlyWithMagnet.v1'
const VIEW_MODE_KEY = 'mediatube.crawl.viewMode.v1'

type SortMode = 'newest' | 'oldest' | 'title'
type ViewMode = 'grid' | 'list'

interface CrawlResultsProps {
  role: CrawlRole
  job: CrawlJobMeta | null
  videos: CrawlVideo[]
  running: boolean
  error: string
  onBack: () => void
  onStart: () => void
}

function readPref(key: string, fallback: string): string {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}

function writePref(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* 隐私模式写不了，忽略 */
  }
}

// 导出 CSV（UTF-8 BOM，Excel 直接打开）：一行一个磁力链接
function exportCsv(videos: CrawlVideo[], fileBase: string) {
  const header = ['标题', '磁力链接', 'InfoHash', '磁力名称', '发布日期', '分类', '女优', '详情页', '封面']
  const rows = videos.flatMap((video) =>
    video.magnets.map((magnet) => [
      video.title,
      magnet.url,
      magnet.infoHash,
      magnet.label,
      video.date,
      video.category,
      video.models.join('、'),
      video.link,
      video.cover,
    ]),
  )
  const csv = `\ufeff${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${fileBase.replace(/[\\/:*?"<>|]+/g, '_')}.csv`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function CrawlResults({ role, job, videos, running, error, onBack, onStart }: CrawlResultsProps) {
  const [search, setSearch] = useState('')
  const [onlyWithMagnet, setOnlyWithMagnet] = useState(() => readPref(ONLY_WITH_MAGNET_KEY, '1') !== '0')
  const [sort, setSort] = useState<SortMode>('newest')
  const [viewMode, setViewMode] = useState<ViewMode>(() => (readPref(VIEW_MODE_KEY, 'grid') === 'list' ? 'list' : 'grid'))
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [copied, setCopied] = useState('')
  const [detail, setDetail] = useState<CrawlVideo | null>(null)
  // 抓取中的计时器（每 200ms 刷新一次，让「已等待 Ns」动起来）
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [running])

  const withMagnet = useMemo(() => videos.filter((video) => video.magnets.length > 0), [videos])

  const filtered = useMemo(() => {
    let list = onlyWithMagnet ? withMagnet : videos
    const keyword = search.trim().toLowerCase()
    if (keyword) {
      list = list.filter(
        (video) =>
          video.title.toLowerCase().includes(keyword) ||
          video.category.toLowerCase().includes(keyword) ||
          video.models.some((model) => model.toLowerCase().includes(keyword)),
      )
    }
    // 「最新发布」= 后端返回的顺序，不用再排
    if (sort === 'oldest') {
      list = [...list].sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1))
    } else if (sort === 'title') {
      list = [...list].sort((a, b) => a.title.localeCompare(b.title, 'zh'))
    }
    return list
  }, [videos, withMagnet, onlyWithMagnet, search, sort])

  const selectedVideos = useMemo(() => videos.filter((video) => selected.has(video.id)), [videos, selected])
  const selectedMagnetCount = useMemo(
    () => selectedVideos.reduce((sum, video) => sum + video.magnets.length, 0),
    [selectedVideos],
  )

  const toggle = useCallback((id: number) => {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // 复制成功提示 1.5 秒后自动消失
  const copy = useCallback(async (text: string, key: string) => {
    const ok = await copyToClipboard(text)
    setCopied(ok ? key : '')
    if (ok) window.setTimeout(() => setCopied((current) => (current === key ? '' : current)), 1500)
  }, [])

  const copyMagnets = useCallback(
    (list: CrawlVideo[], key: string) => {
      const urls = list.flatMap((video) => video.magnets.map((magnet) => magnet.url))
      if (urls.length > 0) void copy(urls.join('\n'), key)
    },
    [copy],
  )

  // 卡片点击：Ctrl/⌘+点击 = 切换选择（与媒体库多选一致），普通点击 = 打开详情
  const openVideo = useCallback(
    (event: React.MouseEvent, video: CrawlVideo) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        toggle(video.id)
        return
      }
      setDetail(video)
    },
    [toggle],
  )

  const elapsedSeconds = job ? Math.max(0, Math.round((now - job.startedAt) / 100) / 10) : 0
  const progressPercent = job && job.total > 0 ? Math.min(100, (job.done / job.total) * 100) : 0
  const hasResults = videos.length > 0
  const filteredMagnetCount = filtered.reduce((sum, video) => sum + video.magnets.length, 0)

  return (
    <div className="mx-auto w-full max-w-[1700px] px-4 py-5 md:px-6">
      {/* 角色头部 */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          data-action="back"
          onClick={onBack}
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white/85"
        >
          <ArrowLeft className="h-4 w-4" /> 全部角色
        </button>

        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold ${avatarTone(role.name)}`}
        >
          {avatarInitial(role.name)}
        </span>

        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h1 className="truncate text-lg font-semibold">{role.name}</h1>
            {role.count > 0 && <span className="shrink-0 text-[11px] text-white/35">源站 {role.count} 部</span>}
          </div>
          {job && job.fetchedAt > 0 && !running && (
            <p className="text-[11px] text-white/30">
              {job.cached ? '本地缓存' : '已抓取'} · {formatWhen(job.fetchedAt)}
            </p>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            data-action="start"
            onClick={onStart}
            disabled={running}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running ? <Spinner /> : <Magnet className="h-4 w-4" />}
            {running ? '抓取中…' : hasResults ? '重新抓取' : '开始爬取'}
          </button>
        </div>
      </div>

      {/* 抓取进度：分「连接源站 / 抓取中」两段，并显示已等待时间 */}
      {running && (
        <div className="mt-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 text-white/70">
              <Spinner />
              {job?.phase === 'fetching' ? `正在抓取「${job.name}」的作品…` : '正在连接源站…'}
            </span>
            <span className="tabular-nums text-white/40">
              {job && job.total > 0 ? `${job.done}/${job.total} · ` : ''}
              {elapsedSeconds.toFixed(1)}s
            </span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full bg-red-500 transition-all duration-300 ${
                job && job.total > 0 ? '' : 'w-1/3 animate-pulse'
              }`}
              style={job && job.total > 0 ? { width: `${progressPercent}%` } : undefined}
            />
          </div>
          {job?.phase !== 'fetching' && elapsedSeconds >= 8 && (
            <p className="mt-2 text-[11px] text-white/30">
              源站经境外线路，连接偶尔会慢几秒到十几秒；后端已自动重试，请稍候…
            </p>
          )}
        </div>
      )}

      {/* 刷新失败但有旧缓存：提示 + 重试 */}
      {error && hasResults && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-300/90">
          <span className="min-w-0 flex-1">{error}</span>
          <button
            onClick={onStart}
            disabled={running}
            className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white transition-colors hover:bg-white/20 disabled:opacity-50"
          >
            重试
          </button>
        </div>
      )}

      {/* 抓取完成后的后台封面缓存进度 */}
      {!running && job?.coverCaching && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-white/30">
          <Spinner />
          正在后台把封面缓存到本地 {job.coverDone}/{job.coverTotal}（之后源站图片失效也能显示）
        </div>
      )}

      {hasResults ? (
        <>
          {/* 工具栏 */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="text-xs text-white/55">
              共 {videos.length} 部
              <span className="mx-1.5 text-white/15">·</span>
              <span className="text-emerald-400/90">有磁力 {withMagnet.length}</span>
              {videos.length > withMagnet.length && (
                <>
                  <span className="mx-1.5 text-white/15">·</span>
                  <span className="text-white/30">无磁力 {videos.length - withMagnet.length}</span>
                </>
              )}
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/25" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="筛选标题 / 女优"
                  className="w-40 rounded-lg border border-white/10 bg-white/[0.04] py-1.5 pl-7 pr-6 text-xs outline-none placeholder:text-white/25 focus:border-red-500/40"
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-white/30 hover:text-white/70"
                    title="清空筛选"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              <label className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-white/50">
                <input
                  type="checkbox"
                  checked={onlyWithMagnet}
                  onChange={(event) => {
                    setOnlyWithMagnet(event.target.checked)
                    writePref(ONLY_WITH_MAGNET_KEY, event.target.checked ? '1' : '0')
                  }}
                  className="h-3.5 w-3.5 accent-red-500"
                />
                只看有磁力
              </label>

              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortMode)}
                className="rounded-lg border border-white/10 bg-[#1e1f29] px-2 py-1.5 text-xs text-white/70 outline-none focus:border-red-500/40"
                title="排序"
              >
                <option value="newest">最新发布</option>
                <option value="oldest">最早发布</option>
                <option value="title">按标题</option>
              </select>

              <div className="flex items-center rounded-lg border border-white/10 p-0.5">
                <button
                  onClick={() => {
                    setViewMode('grid')
                    writePref(VIEW_MODE_KEY, 'grid')
                  }}
                  className={`rounded p-1 transition-colors ${viewMode === 'grid' ? 'bg-white/10 text-white' : 'text-white/35 hover:text-white/70'}`}
                  title="封面网格"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  onClick={() => {
                    setViewMode('list')
                    writePref(VIEW_MODE_KEY, 'list')
                  }}
                  className={`rounded p-1 transition-colors ${viewMode === 'list' ? 'bg-white/10 text-white' : 'text-white/35 hover:text-white/70'}`}
                  title="列表"
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                data-action="copy-all"
                onClick={() => copyMagnets(filtered, '__filtered__')}
                disabled={filteredMagnetCount === 0}
                className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                title="复制当前筛选结果里的全部磁力链接（一行一条）"
              >
                {copied === '__filtered__' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied === '__filtered__' ? '已复制' : `复制全部磁力 ${filteredMagnetCount}`}
              </button>
              <button
                data-action="export"
                onClick={() => exportCsv(filtered, `${role.name}-磁力`)}
                disabled={filteredMagnetCount === 0}
                className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                title="导出当前筛选结果为 CSV（Excel 可直接打开）"
              >
                <Download className="h-3.5 w-3.5" />
                导出 CSV
              </button>
            </div>
          </div>

          {/* key 随筛选条件变化：换筛选时列表滚动位置/已渲染数量重新开始 */}
          <CrawlResultList
            key={`${role.name}|${search}|${onlyWithMagnet}|${sort}`}
            items={filtered}
            viewMode={viewMode}
            selected={selected}
            copied={copied}
            onToggle={toggle}
            onOpen={openVideo}
            onOpenDetail={setDetail}
            onCopy={copy}
          />

          {filtered.length === 0 && (
            <div className="py-16 text-center text-sm text-white/30">
              {onlyWithMagnet && withMagnet.length === 0
                ? '这个角色在源站上的作品都没有磁力链接（下载区为空）'
                : search.trim()
                  ? `没有匹配「${search.trim()}」的作品`
                  : '没有可显示的作品'}
            </div>
          )}
        </>
      ) : (
        !running && (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 py-20 text-center">
            <Magnet className="h-10 w-10 text-white/20" />
            <p className="mt-4 text-sm text-white/70">抓取「{role.name}」在源站上的全部作品</p>
            <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
              {role.count > 0 ? `源站标注 ${role.count} 部。` : ''}
              会获取每部作品的标题、封面、女优与磁力链接，结果缓存在本地，下次打开秒出。
            </p>
            <button
              onClick={onStart}
              className="mt-5 flex items-center gap-1.5 rounded-lg bg-red-600 px-5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-red-500"
            >
              <Magnet className="h-4 w-4" /> 开始爬取
            </button>
            {error && <p className="mt-4 max-w-lg px-4 text-[11px] leading-relaxed text-red-300/90">{error}</p>}
          </div>
        )
      )}

      {/* 多选悬浮条：复制 / 导出所选 */}
      {selected.size > 0 && (
        <div className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/10 bg-[#1e1f29]/95 px-2 py-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
          <span className="whitespace-nowrap px-3 text-xs">
            已选<span className="mx-0.5 font-semibold tabular-nums text-blue-400">{selected.size}</span>部
          </span>
          <span className="mx-0.5 h-5 w-px bg-white/10" />
          <button
            onClick={() => copyMagnets(selectedVideos, '__selected__')}
            disabled={selectedMagnetCount === 0}
            className="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/80 transition-colors hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-35"
          >
            {copied === '__selected__' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            {copied === '__selected__' ? '已复制' : `复制磁力 ${selectedMagnetCount}`}
          </button>
          <button
            onClick={() => exportCsv(selectedVideos, `${role.name}-已选`)}
            disabled={selectedMagnetCount === 0}
            className="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/80 transition-colors hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Download className="h-3.5 w-3.5" /> 导出所选
          </button>
          <span className="mx-0.5 h-5 w-px bg-white/10" />
          <button
            onClick={() => setSelected(new Set(filtered.map((video) => video.id)))}
            className="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/65 transition-colors hover:bg-white/[0.1] hover:text-white/90"
            title={`全选当前筛选结果（${filtered.length} 部）`}
          >
            全选 <span className="tabular-nums text-white/40">{filtered.length}</span>
          </button>
          <button
            onClick={() => setSelected(new Set())}
            className="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/65 transition-colors hover:bg-white/[0.1] hover:text-white/90"
          >
            清空
          </button>
        </div>
      )}

      {detail && (
        <CrawlDetailModal
          video={detail}
          copied={copied}
          selected={selected.has(detail.id)}
          onCopy={copy}
          onToggle={() => toggle(detail.id)}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  )
}

// 结果列表：滚动到底自动追加（每次 PAGE_SIZE 条），避免一次挂 200+ 张封面
function CrawlResultList({
  items,
  viewMode,
  selected,
  copied,
  onToggle,
  onOpen,
  onOpenDetail,
  onCopy,
}: {
  items: CrawlVideo[]
  viewMode: ViewMode
  selected: Set<number>
  copied: string
  onToggle: (id: number) => void
  onOpen: (event: React.MouseEvent, video: CrawlVideo) => void
  onOpenDetail: (video: CrawlVideo) => void
  onCopy: (text: string, key: string) => void
}) {
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const hasMore = visibleCount < items.length
  const visible = hasMore ? items.slice(0, visibleCount) : items

  useEffect(() => {
    const node = sentinelRef.current
    if (!node || !hasMore) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((count) => count + PAGE_SIZE)
        }
      },
      { rootMargin: '800px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, items.length])

  if (items.length === 0) return null

  return (
    <>
      {viewMode === 'grid' ? (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
          {visible.map((video) => (
            <CrawlCard
              key={video.id}
              video={video}
              selected={selected.has(video.id)}
              copied={copied}
              onToggle={onToggle}
              onOpen={onOpen}
              onOpenDetail={onOpenDetail}
              onCopy={onCopy}
            />
          ))}
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {visible.map((video) => (
            <CrawlVideoRow
              key={video.id}
              video={video}
              selected={selected.has(video.id)}
              copied={copied}
              onToggle={onToggle}
              onOpen={onOpen}
              onOpenDetail={onOpenDetail}
              onCopy={onCopy}
            />
          ))}
        </div>
      )}

      {hasMore && (
        <div ref={sentinelRef} className="flex justify-center py-6">
          <button
            onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
            className="rounded-full bg-white/[0.06] px-4 py-1.5 text-[11px] text-white/50 transition-colors hover:bg-white/10 hover:text-white/80"
          >
            加载更多（已显示 {visible.length}/{items.length}）
          </button>
        </div>
      )}
    </>
  )
}

// 选择框：未选中时悬停卡片才出现（已选中常显），和媒体库卡片的勾选一致
function SelectBox({ selected, onToggle }: { selected: boolean; onToggle: () => void }) {
  return (
    <button
      data-select
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      className={`flex h-6 w-6 items-center justify-center rounded-md border transition-opacity ${
        selected
          ? 'border-red-500 bg-red-500 text-white opacity-100'
          : 'border-white/50 bg-black/55 text-transparent opacity-0 group-hover:opacity-100'
      }`}
      title={selected ? '取消选择' : '选择（Ctrl/⌘+点击卡片同效）'}
      aria-pressed={selected}
    >
      <Check className="h-3.5 w-3.5" />
    </button>
  )
}

// 封面网格卡片：完整封面 + 选择框 + 标题 + 一键复制磁力
function CrawlCard({
  video,
  selected,
  copied,
  onToggle,
  onOpen,
  onOpenDetail,
  onCopy,
}: {
  video: CrawlVideo
  selected: boolean
  copied: string
  onToggle: (id: number) => void
  onOpen: (event: React.MouseEvent, video: CrawlVideo) => void
  onOpenDetail: (video: CrawlVideo) => void
  onCopy: (text: string, key: string) => void
}) {
  const magnet = video.magnets[0]
  const copyKey = magnet ? `${video.id}:${magnet.infoHash}` : ''

  return (
    <div
      data-video-id={video.id}
      onClick={(event) => onOpen(event, video)}
      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border transition-colors ${
        selected
          ? 'border-red-500/70 bg-red-500/[0.06]'
          : 'border-white/[0.06] bg-white/[0.03] hover:border-white/15 hover:bg-white/[0.05]'
      }`}
    >
      <div className="relative aspect-[16/10] w-full overflow-hidden bg-black/40">
        <CrawlCover url={video.cover} variant="contain" />
        <div className="absolute left-2 top-2">
          <SelectBox selected={selected} onToggle={() => onToggle(video.id)} />
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 pb-1.5 pt-6 text-[10px] text-white/75">
          <span className="shrink-0">{video.date}</span>
          {video.category && <span className="truncate">{video.category}</span>}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-2.5">
        <h3 className="line-clamp-2 text-xs font-medium leading-relaxed text-white/90" title={video.title}>
          {/* 标题做成按钮：键盘可以直接聚焦打开详情（鼠标点卡片任意位置同效） */}
          <button
            onClick={(event) => {
              event.stopPropagation()
              onOpenDetail(video)
            }}
            className="text-left outline-none hover:text-white focus-visible:underline"
          >
            {video.title}
          </button>
        </h3>
        <div className="mt-auto flex items-center gap-1.5 pt-2">
          {magnet ? (
            <>
              <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-white/35" title={magnet.url}>
                {shortHash(magnet.infoHash)}
              </span>
              <button
                onClick={(event) => {
                  event.stopPropagation()
                  onCopy(magnet.url, copyKey)
                }}
                className="flex shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80 transition-colors hover:bg-white/20"
                title="复制磁力链接"
              >
                {copied === copyKey ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" /> 已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> 复制
                  </>
                )}
              </button>
            </>
          ) : (
            <span className="text-[10px] text-white/25">无磁力链接</span>
          )}
        </div>
      </div>
    </div>
  )
}

// 列表行：缩略图 + 标题 + 女优/分类 + 磁力复制（适合逐条细看）
function CrawlVideoRow({
  video,
  selected,
  copied,
  onToggle,
  onOpen,
  onOpenDetail,
  onCopy,
}: {
  video: CrawlVideo
  selected: boolean
  copied: string
  onToggle: (id: number) => void
  onOpen: (event: React.MouseEvent, video: CrawlVideo) => void
  onOpenDetail: (video: CrawlVideo) => void
  onCopy: (text: string, key: string) => void
}) {
  return (
    <div
      data-video-id={video.id}
      onClick={(event) => onOpen(event, video)}
      className={`group flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors ${
        selected
          ? 'border-red-500/70 bg-red-500/[0.06]'
          : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.045]'
      }`}
    >
      <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-white/[0.05]">
        <CrawlCover url={video.cover} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-white/90" title={video.title}>
            <button
              onClick={(event) => {
                event.stopPropagation()
                onOpenDetail(video)
              }}
              className="max-w-full truncate text-left outline-none hover:text-white focus-visible:underline"
            >
              {video.title}
            </button>
          </h3>
          <span className="shrink-0 text-[11px] text-white/30">{video.date}</span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {video.category && (
            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-white/45">{video.category}</span>
          )}
          {video.models.map((model) => (
            <span key={model} className="rounded bg-red-500/10 px-1.5 py-0.5 text-[10px] text-red-300/80">
              {model}
            </span>
          ))}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          {video.magnets.length === 0 ? (
            <span className="text-[11px] text-white/25">该视频没有磁力链接（源站下载区为空）</span>
          ) : (
            video.magnets.map((magnet) => {
              const key = `${video.id}:${magnet.infoHash}`
              return (
                <div key={magnet.infoHash} className="flex max-w-full items-center gap-1.5 rounded-lg bg-black/25 px-2 py-1">
                  <span className="truncate font-mono text-[11px] text-white/45" title={magnet.url}>
                    {shortHash(magnet.infoHash)}
                    {magnet.label ? ` · ${magnet.label}` : ''}
                  </span>
                  <button
                    onClick={(event) => {
                      event.stopPropagation()
                      onCopy(magnet.url, key)
                    }}
                    className="flex shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80 transition-colors hover:bg-white/20"
                  >
                    {copied === key ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> 已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> 复制
                      </>
                    )}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-center justify-between">
        <SelectBox selected={selected} onToggle={() => onToggle(video.id)} />
        <a
          href={video.link}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="rounded-lg p-1.5 text-white/25 transition-colors hover:bg-white/10 hover:text-white/70"
          title="在源站打开详情页"
        >
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>
    </div>
  )
}
