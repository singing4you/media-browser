// 资源页共用的「作品网格」：工具栏（统计 / 筛选 / 只看有磁力 / 排序 / 视图 / 复制全部 / 导出 CSV）
// + 封面网格或列表 + 滚动自动加载 + 多选条 + 详情弹窗。
// 角色结果页（CrawlResults）和落地页「全部作品」（CrawlBrowse）共用，避免两套工具栏各自漂移。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, Download, LayoutGrid, List, Search, X } from 'lucide-react'
import type { CrawlSearchRoleRef, CrawlVideo } from '../../api/types'
import { CrawlCard, CrawlVideoRow } from './CrawlCards'
import { CrawlDetailModal } from './CrawlDetailModal'
import { copyToClipboard, csvCell } from './crawl-utils'

// 每次渲染的作品数（滚动到底自动追加，避免一次挂几百张封面）
const PAGE_SIZE = 60
const ONLY_WITH_MAGNET_KEY = 'mediatube.crawl.onlyWithMagnet.v1'
const VIEW_MODE_KEY = 'mediatube.crawl.viewMode.v1'

type SortMode = 'newest' | 'oldest' | 'title'
type ViewMode = 'grid' | 'list'

// 作品 + 它所属的角色（「全部作品」页里同一个作品可能来自不同角色，去重后只留一个）
// dateIsFallback：date 是用「导入日期」兜底的（JAV 库里没抓到上映日期的作品），排序时按未知处理
export type WorksVideo = CrawlVideo & { role?: CrawlSearchRoleRef; dateIsFallback?: boolean }

interface CrawlWorksGridProps {
  videos: WorksVideo[]
  // 导出 CSV 的文件名前缀
  exportName: string
  // 工具栏里的本地筛选框：落地页用顶部全局搜索，这里不再重复显示
  showFilter?: boolean
  // 角色结果页传当前角色名；落地页用每条作品自带的 role
  roleName?: string
  onOpenRole?: (video: WorksVideo) => void
  emptyText?: string
  // 链接类型的叫法：国产源是「磁力」，JAV 库里可能是 ed2k
  linkLabel?: string
  // 传入后在多选条里显示「删除所选」（JAV 资源库用）
  onDeleteSelected?: (videos: WorksVideo[]) => void
  // 卡片封面显示方式 / 宽高比 / 网格列数：JAV 库用裁切放大 + 更少列（每张卡片更宽）
  coverFit?: 'contain' | 'cover'
  coverAspectClass?: string
  gridClassName?: string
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
function exportCsv(videos: WorksVideo[], fileBase: string) {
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

export function CrawlWorksGrid({
  videos,
  exportName,
  showFilter = true,
  roleName = '',
  onOpenRole,
  emptyText,
  linkLabel = '磁力',
  onDeleteSelected,
  coverFit = 'contain',
  coverAspectClass = 'aspect-[16/10]',
  gridClassName = 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6',
}: CrawlWorksGridProps) {
  const [search, setSearch] = useState('')
  const [onlyWithMagnet, setOnlyWithMagnet] = useState(() => readPref(ONLY_WITH_MAGNET_KEY, '1') !== '0')
  const [sort, setSort] = useState<SortMode>('newest')
  const [viewMode, setViewMode] = useState<ViewMode>(() => (readPref(VIEW_MODE_KEY, 'grid') === 'list' ? 'list' : 'grid'))
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [copied, setCopied] = useState('')
  const [detail, setDetail] = useState<WorksVideo | null>(null)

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
    // 「最新发布 / 最早发布」按上映日期排；没有上映日期的（date 是导入日期兜底的）排最后
    if (sort === 'newest' || sort === 'oldest') {
      const direction = sort === 'newest' ? -1 : 1
      list = [...list].sort((a, b) => {
        const dateA = a.dateIsFallback ? '' : a.date || ''
        const dateB = b.dateIsFallback ? '' : b.date || ''
        if (dateA === dateB) return b.id - a.id
        if (!dateA) return 1
        if (!dateB) return -1
        return dateA < dateB ? -direction : direction
      })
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
    (list: WorksVideo[], key: string) => {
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
      setDetail(video as WorksVideo)
    },
    [toggle],
  )

  const filteredMagnetCount = filtered.reduce((sum, video) => sum + video.magnets.length, 0)
  if (videos.length === 0) return null

  return (
    <>
      {/* 工具栏 */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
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
          {showFilter && (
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
          )}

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
            只看有{linkLabel}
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
            {copied === '__filtered__' ? '已复制' : `复制全部${linkLabel} ${filteredMagnetCount}`}
          </button>
          <button
            data-action="export"
            onClick={() => exportCsv(filtered, exportName)}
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
      <CrawlWorksList
        key={`${search}|${onlyWithMagnet}|${sort}`}
        items={filtered}
        viewMode={viewMode}
        selected={selected}
        copied={copied}
        onToggle={toggle}
        onOpen={openVideo}
        onOpenDetail={(video) => setDetail(video)}
        onCopy={copy}
        coverFit={coverFit}
        coverAspectClass={coverAspectClass}
        gridClassName={gridClassName}
      />

      {filtered.length === 0 && (
        <div className="py-16 text-center text-sm text-white/30">
          {onlyWithMagnet && withMagnet.length === 0
            ? '这些作品在源站上的下载区都是空的，没有磁力链接'
            : search.trim()
              ? `没有匹配「${search.trim()}」的作品`
              : emptyText || '没有可显示的作品'}
        </div>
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
            {copied === '__selected__' ? '已复制' : `复制${linkLabel} ${selectedMagnetCount}`}
          </button>
          <button
            onClick={() => exportCsv(selectedVideos, `${exportName}-已选`)}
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
          {onDeleteSelected && (
            <button
              onClick={() => {
                onDeleteSelected(selectedVideos)
                setSelected(new Set())
              }}
              className="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-red-300/90 transition-colors hover:bg-red-500/15"
              title="从本地库里删除所选作品"
            >
              删除所选
            </button>
          )}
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
          roleName={roleName || detail.role?.name || ''}
          linkLabel={linkLabel}
          onOpenRole={
            onOpenRole
              ? () => {
                  const video = detail
                  setDetail(null)
                  onOpenRole(video)
                }
              : undefined
          }
        />
      )}
    </>
  )
}

// 结果列表：滚动到底自动追加（每次 PAGE_SIZE 条），避免一次挂几百张封面
function CrawlWorksList({
  items,
  viewMode,
  selected,
  copied,
  onToggle,
  onOpen,
  onOpenDetail,
  onCopy,
  coverFit,
  coverAspectClass,
  gridClassName,
}: {
  items: WorksVideo[]
  viewMode: ViewMode
  selected: Set<number>
  copied: string
  onToggle: (id: number) => void
  onOpen: (event: React.MouseEvent, video: WorksVideo) => void
  onOpenDetail: (video: WorksVideo) => void
  onCopy: (text: string, key: string) => void
  coverFit: 'contain' | 'cover'
  coverAspectClass: string
  gridClassName: string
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
        <div className={`mt-3 grid gap-3 ${gridClassName}`}>
          {visible.map((video) => (
            <CrawlCard
              key={video.id}
              video={video}
              selected={selected.has(video.id)}
              copied={copied}
              roleLabel={video.role?.name || ''}
              onToggle={onToggle}
              onOpen={onOpen}
              onOpenDetail={onOpenDetail}
              onCopy={onCopy}
              coverFit={coverFit}
              coverAspectClass={coverAspectClass}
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
              roleLabel={video.role?.name || ''}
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
