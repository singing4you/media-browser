// 资源页签 · 落地页：一个搜索框（同时搜角色和片名）+ 左侧角色栏 + 右侧「全部作品」封面网格。
//   搜角色：左侧角色列表过滤，点角色进入该角色的作品页；
//   搜片名：右侧网格过滤（标题优先，也匹配女优 / 分类 / 角色名），不用回源站。
import { useMemo, useState } from 'react'
import { Download, DownloadCloud, Globe, RefreshCw, Search, UserRound, X } from 'lucide-react'
import type { CrawlRole, CrawlSearchItem } from '../../api/types'
import type { CrawlRolesMeta } from '../../lib/store/useCrawl'
import { Spinner } from '../home/Spinner'
import { CrawlWorksGrid } from './CrawlWorksGrid'
import { avatarInitial, avatarTone, formatDuration } from './crawl-utils'

interface CrawlBrowseProps {
  roles: CrawlRole[]
  loading: boolean
  loadingMore: boolean
  error: string
  meta: CrawlRolesMeta
  onSelect: (role: CrawlRole) => void
  onRefresh: () => void
  onOpenSource: () => void
  // 一键爬取全部角色（慢速后台任务）
  bulkRunning: boolean
  bulkStarting?: boolean
  onStartBulk: () => void
  // 手动把已抓取的数据导出到仓库 crawl-library/
  onExport: () => Promise<{ roles: number; videos: number; magnets: number } | null>
  // 全部已抓取作品（本地搜索 / 浏览）
  library: CrawlSearchItem[]
  libraryLoading: boolean
  libraryError: string
  onReloadLibrary: () => void
}

function sourceHost(sourceUrl: string): string {
  try {
    return new URL(sourceUrl).host
  } catch {
    return sourceUrl || '未配置'
  }
}

function normalizeQuery(value: string): string {
  return value
    .replace(/\u3000/g, ' ')
    .replace(/[“”"']/g, '')
    .trim()
    .toLowerCase()
}

// 手动输入的角色：没有 tagId（id=0），抓取时由后端按名字到源站检索标签
function manualRole(name: string): CrawlRole {
  return { id: 0, name, count: 0, url: '' }
}

export function CrawlBrowse({
  roles,
  loading,
  loadingMore,
  error,
  meta,
  onSelect,
  onRefresh,
  onOpenSource,
  bulkRunning,
  bulkStarting = false,
  onStartBulk,
  onExport,
  library,
  libraryLoading,
  libraryError,
  onReloadLibrary,
}: CrawlBrowseProps) {
  const [query, setQuery] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState('')

  const tokens = useMemo(() => normalizeQuery(query).split(/\s+/).filter(Boolean), [query])
  const keyword = query.trim()

  // 角色搜索：名字包含全部关键词
  const roleMatches = useMemo(() => {
    if (tokens.length === 0) return roles
    return roles.filter((role) => {
      const name = role.name.toLowerCase()
      return tokens.every((token) => name.includes(token))
    })
  }, [roles, tokens])

  // 本地搜索索引：标题、女优/分类/角色名各算一次，边输边过滤 1 万条也不卡
  const searchIndex = useMemo(
    () =>
      library.map((video) => ({
        video,
        title: video.title.toLowerCase(),
        other: `${video.models.join(' ')} ${video.category} ${video.role?.name || ''}`.toLowerCase(),
      })),
    [library],
  )

  // 片名搜索：标题命中排前面，其次匹配女优 / 分类 / 角色名（多个关键词全部命中）
  const works = useMemo(() => {
    if (tokens.length === 0) return library
    const titleHits: CrawlSearchItem[] = []
    const otherHits: CrawlSearchItem[] = []
    for (const entry of searchIndex) {
      if (tokens.every((token) => entry.title.includes(token))) titleHits.push(entry.video)
      else if (tokens.every((token) => entry.other.includes(token))) otherHits.push(entry.video)
    }
    return [...titleHits, ...otherHits]
  }, [library, searchIndex, tokens])

  const workRoleCount = useMemo(() => new Set(works.map((video) => video.role?.id)).size, [works])

  const submitManual = () => {
    if (!keyword) return
    const exact = roles.find((role) => role.name.toLowerCase() === keyword.toLowerCase())
    onSelect(exact || manualRole(keyword))
  }

  const handleExport = async () => {
    setExporting(true)
    setExportMessage('')
    try {
      const result = await onExport()
      if (result) setExportMessage(`已导出 ${result.roles} 个角色 / ${result.magnets} 条磁力`)
    } finally {
      setExporting(false)
      window.setTimeout(() => setExportMessage(''), 6000)
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1700px] px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">国产资源</h1>
          <p className="mt-1 text-xs text-white/45">
            左边角色、右边片名一起搜；作品都在本地缓存里，搜索和挑选都不用回源站
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            data-action="bulk-start"
            onClick={() => setConfirming(true)}
            disabled={bulkRunning || bulkStarting || roles.length === 0}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
            title="逐个慢速抓取列表里的全部角色（已抓过的跳过）"
          >
            {bulkRunning || bulkStarting ? <Spinner /> : <DownloadCloud className="h-4 w-4" />}
            {bulkStarting ? '启动中…' : bulkRunning ? '批量爬取中…' : '一键爬取全部角色'}
          </button>
          <div className="flex items-center gap-1.5 text-[11px] text-white/40">
            <Globe className="h-3.5 w-3.5" />
            <span>源站 {sourceHost(meta.sourceUrl)}</span>
            {meta.proxy?.active && meta.proxy.url && (
              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-white/45" title={`代理来源：${meta.proxy.source}`}>
                代理 {new URL(meta.proxy.url).host}
              </span>
            )}
            <button
              onClick={onOpenSource}
              className="rounded px-1.5 py-0.5 text-red-400/90 transition-colors hover:bg-white/[0.06] hover:text-red-300"
            >
              更换
            </button>
            <button
              onClick={onRefresh}
              disabled={loading}
              className="rounded p-1 text-white/40 transition-colors hover:bg-white/[0.06] hover:text-white/80 disabled:opacity-40"
              title="从源站重新拉取角色列表"
            >
              {loading ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {confirming && (
        <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-3 text-[11px] leading-relaxed text-amber-200/90">
          将逐个抓取列表里的 {roles.length} 个角色（已抓过的自动跳过），每个角色之间随机等待 4~8 秒，避免源站封 IP；
          预计约 {formatDuration(roles.length * 8000)}，随时可以停止。抓完会自动写入仓库 crawl-library/。
          <div className="mt-2 flex items-center gap-2">
            <button
              onClick={() => {
                setConfirming(false)
                onStartBulk()
              }}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-red-500"
            >
              开始慢速抓取
            </button>
            <button
              onClick={() => setConfirming(false)}
              className="rounded-lg px-3 py-1.5 text-[11px] text-white/60 transition-colors hover:bg-white/[0.08]"
            >
              取消
            </button>
          </div>
        </div>
      )}

      {/* 一个搜索框：同时过滤左边角色、右边片名 */}
      <div className="relative mt-5 max-w-2xl">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
        <input
          data-search-input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submitManual()
          }}
          autoFocus
          placeholder="搜角色或片名（也匹配女优 / 分类），回车可直接抓取角色"
          className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-2.5 pl-10 pr-9 text-sm outline-none transition-colors placeholder:text-white/25 focus:border-red-500/50"
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-white/30 transition-colors hover:bg-white/10 hover:text-white/70"
            title="清空搜索"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* 窄屏没有侧边栏：用下拉选角色 */}
      <div className="mt-3 lg:hidden">
        <select
          value=""
          onChange={(event) => {
            const role = roles.find((item) => String(item.id) === event.target.value)
            if (role) onSelect(role)
          }}
          className="w-full rounded-xl border border-white/10 bg-[#1e1f29] px-3 py-2 text-xs text-white/70 outline-none focus:border-red-500/40"
        >
          <option value="">选择角色（共 {roles.length} 个）…</option>
          {roles.map((role) => (
            <option key={role.id} value={role.id}>
              {role.name}（{role.count} 部）
            </option>
          ))}
        </select>
      </div>

      <div className="mt-4 flex items-start gap-4 lg:gap-5">
        {/* 角色栏 */}
        <aside className="hidden w-[236px] shrink-0 lg:block">
          <div className="sticky top-3 flex max-h-[calc(100vh-8rem)] flex-col overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.02]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-2 text-[11px] text-white/40">
              <span>{tokens.length ? '匹配的角色' : '热门角色'}</span>
              <span className="tabular-nums">
                {roleMatches.length}
                {tokens.length ? `/${roles.length}` : ''}
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar px-1.5 py-1.5">
              {roleMatches.map((role) => (
                <button
                  key={role.id}
                  data-role-id={role.id}
                  onClick={() => onSelect(role)}
                  className="group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${avatarTone(role.name)}`}
                  >
                    {avatarInitial(role.name)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs text-white/85 group-hover:text-white">{role.name}</span>
                    <span className="block text-[10px] text-white/30">{role.count} 部</span>
                  </span>
                </button>
              ))}
              {roleMatches.length === 0 && tokens.length > 0 && (
                <div className="px-2 py-4 text-center">
                  <UserRound className="mx-auto h-6 w-6 text-white/15" />
                  <p className="mt-2 text-[11px] text-white/40">没有匹配的角色</p>
                  <button
                    onClick={submitManual}
                    className="mt-2 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-red-500"
                  >
                    直接抓取「{keyword}」
                  </button>
                </div>
              )}
            </div>
            <div className="border-t border-white/[0.06] px-2.5 py-2 text-[10px] text-white/25">
              {loadingMore ? <Spinner /> : null}
              <div className="flex items-center justify-between gap-2">
                <span>
                  {meta.truncated ? `热门 ${meta.total}/${meta.siteTotal}` : `共 ${meta.total} 个角色`}
                </span>
                <button
                  onClick={() => void handleExport()}
                  disabled={exporting}
                  className="flex items-center gap-1 text-white/35 transition-colors hover:text-white/70 disabled:opacity-40"
                  title="把已抓取的角色与磁力链接导出到仓库 crawl-library/（不含图片）"
                >
                  {exporting ? <Spinner /> : <Download className="h-3 w-3" />} 导出
                </button>
              </div>
              {exportMessage && <p className="mt-1 text-emerald-400/70">{exportMessage}</p>}
            </div>
          </div>
        </aside>

        {/* 片名 / 全部作品 */}
        <main className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2 className="text-base font-semibold text-white/90">
              {tokens.length ? `片名「${keyword}」` : '全部作品'}
            </h2>
            <span className="text-[11px] text-white/35">
              {works.length} 部
              {tokens.length ? ` · 来自 ${workRoleCount} 个角色` : ' · 本地已抓取'}
            </span>
            {tokens.length > 0 && (
              <span className="text-[11px] text-white/25">
                （多个关键词用空格分隔，全部命中；标题优先，也匹配女优 / 分类 / 角色名）
              </span>
            )}
          </div>

          {error && (
            <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-300/90">
              {error}
            </div>
          )}

          {libraryLoading && library.length === 0 ? (
            <div className="mt-4">
              <div className="flex items-center gap-2 text-xs text-white/40">
                <Spinner /> 正在载入已抓取的作品（只读本地缓存，不用等源站）…
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
                {Array.from({ length: 12 }).map((_, index) => (
                  <div key={index} className="aspect-[16/10] animate-pulse rounded-xl bg-white/[0.04]" />
                ))}
              </div>
            </div>
          ) : libraryError ? (
            <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-white/10 py-12 text-center">
              <UserRound className="h-8 w-8 text-white/20" />
              <p className="mt-3 text-sm text-white/60">作品库载入失败</p>
              <p className="mt-1.5 max-w-md text-[11px] text-white/30">{libraryError}</p>
              <button
                onClick={onReloadLibrary}
                className="mt-4 rounded-lg bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15"
              >
                重试
              </button>
            </div>
          ) : library.length === 0 ? (
            <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-white/10 py-16 text-center">
              <UserRound className="h-8 w-8 text-white/20" />
              <p className="mt-3 text-sm text-white/60">还没有本地作品</p>
              <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
                点右上角「一键爬取全部角色」会把热门角色的作品都抓下来，之后这里就能按片名搜索、挑封面、复制磁力。
              </p>
            </div>
          ) : (
            <>
              <CrawlWorksGrid
                videos={works}
                exportName={tokens.length ? `crawl-${keyword}` : 'crawl-all'}
                showFilter={false}
                onOpenRole={(video) => {
                  if (!video.role) return
                  onSelect({ id: video.role.id, name: video.role.name, count: 0, url: video.role.url || '' })
                }}
              />
              {works.length === 0 && (
                <div className="mt-6 flex flex-col items-center rounded-2xl border border-dashed border-white/10 py-12 text-center">
                  <Search className="h-7 w-7 text-white/15" />
                  <p className="mt-3 text-sm text-white/60">没有匹配「{keyword}」的作品</p>
                  <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
                    试试更短的关键词，或者换个写法（标题里可能是繁体 / 英文）。搜索只覆盖已经抓到本地的作品。
                  </p>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
