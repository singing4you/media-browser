// 资源页签 · 角色选择 / 片名搜索：
//   - 角色：源站按作品数排序的热门角色网格（参考 JavBoss 的「女优」视图），支持搜索；
//     热门列表里没有的角色可以直接输入名字去源站检索
//   - 片名：在本地已抓取的全部作品里按标题搜索（也匹配女优 / 分类 / 角色名），不用回源站
import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Copy,
  Download,
  DownloadCloud,
  Film,
  Globe,
  RefreshCw,
  Search,
  UserRound,
  X,
} from 'lucide-react'
import type { CrawlRole, CrawlSearchItem } from '../../api/types'
import type { CrawlRolesMeta, CrawlTitleSearch } from '../../lib/store/useCrawl'
import { Spinner } from '../home/Spinner'
import { CrawlCard } from './CrawlCards'
import { CrawlDetailModal } from './CrawlDetailModal'
import { avatarInitial, avatarTone, copyToClipboard, formatDuration } from './crawl-utils'

type SearchMode = 'role' | 'title'

interface CrawlRoleGridProps {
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
  // 按片名搜索（跨全部已抓取作品）
  titleSearch: CrawlTitleSearch | null
  titleSearching: boolean
  titleSearchError: string
  onSearchTitles: (query: string) => void
  onClearTitleSearch: () => void
}

function sourceHost(sourceUrl: string): string {
  try {
    return new URL(sourceUrl).host
  } catch {
    return sourceUrl || '未配置'
  }
}

// 手动输入的角色：没有 tagId（id=0），抓取时由后端按名字到源站检索标签
function manualRole(name: string): CrawlRole {
  return { id: 0, name, count: 0, url: '' }
}

export function CrawlRoleGrid({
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
  titleSearch,
  titleSearching,
  titleSearchError,
  onSearchTitles,
  onClearTitleSearch,
}: CrawlRoleGridProps) {
  const [mode, setMode] = useState<SearchMode>('role')
  const [query, setQuery] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const [detail, setDetail] = useState<CrawlSearchItem | null>(null)
  const [copied, setCopied] = useState('')
  const keyword = query.trim()

  const matches = useMemo(() => {
    if (!keyword) return roles
    const lower = keyword.toLowerCase()
    return roles.filter((role) => role.name.toLowerCase().includes(lower))
  }, [roles, keyword])

  // 片名模式：输入停下 250ms 后再搜（连续输入不会打一串请求）
  useEffect(() => {
    if (mode !== 'title') return
    if (!keyword) {
      onClearTitleSearch()
      return
    }
    const timer = window.setTimeout(() => onSearchTitles(keyword), 250)
    return () => window.clearTimeout(timer)
  }, [mode, keyword, onSearchTitles, onClearTitleSearch])

  // 回车：角色模式有精确匹配就选它，否则把输入的名字当作角色直接抓取；片名模式立即搜索
  const submit = () => {
    if (!keyword) return
    if (mode === 'title') {
      onSearchTitles(keyword)
      return
    }
    const exact = roles.find((role) => role.name.toLowerCase() === keyword.toLowerCase())
    onSelect(exact || manualRole(keyword))
  }

  const copy = async (text: string, key: string) => {
    if (!(await copyToClipboard(text))) return
    setCopied(key)
    window.setTimeout(() => setCopied((current) => (current === key ? '' : current)), 1800)
  }

  // 搜索结果里所有磁力链接一行一条（和角色结果页的「复制全部磁力」一致）
  const copyAllMagnets = async () => {
    const lines = (titleSearch?.results ?? []).flatMap((video) => video.magnets.map((magnet) => magnet.url))
    if (lines.length === 0) return
    if (await copyToClipboard(lines.join('\n'))) {
      setCopied('__all__')
      window.setTimeout(() => setCopied((current) => (current === '__all__' ? '' : current)), 2000)
    }
  }

  const handleExport = async () => {
    setExporting(true)
    setExportMessage('')
    try {
      const result = await onExport()
      if (result) setExportMessage(`已导出 ${result.roles} 个角色 / ${result.magnets} 条磁力到 crawl-library/`)
    } finally {
      setExporting(false)
      window.setTimeout(() => setExportMessage(''), 6000)
    }
  }

  const switchMode = (next: SearchMode) => {
    setMode(next)
    if (next === 'role') onClearTitleSearch()
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">国产资源</h1>
          <p className="mt-1 text-xs text-white/45">
            选角色抓取整季作品，或直接按片名搜索已抓取的作品；抓取结果都带封面与磁力链接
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

      {/* 搜索：角色 / 片名两种模式共用输入框 */}
      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="inline-flex shrink-0 rounded-xl border border-white/10 bg-white/[0.03] p-1" role="tablist">
          <button
            data-mode="role"
            role="tab"
            aria-selected={mode === 'role'}
            onClick={() => switchMode('role')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'role' ? 'bg-red-600 text-white' : 'text-white/50 hover:bg-white/[0.06] hover:text-white/80'
            }`}
          >
            角色
          </button>
          <button
            data-mode="title"
            role="tab"
            aria-selected={mode === 'title'}
            onClick={() => switchMode('title')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              mode === 'title' ? 'bg-red-600 text-white' : 'text-white/50 hover:bg-white/[0.06] hover:text-white/80'
            }`}
          >
            片名
          </button>
        </div>

        <div className="relative w-full max-w-xl">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
          <input
            data-search-input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
            autoFocus
            placeholder={
              mode === 'role' ? '搜索角色（如：辛尤里），回车可直接抓取' : '搜索片名（也匹配女优 / 分类 / 角色名）'
            }
            className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-2.5 pl-10 pr-9 text-sm outline-none transition-colors placeholder:text-white/25 focus:border-red-500/50"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-white/30 transition-colors hover:bg-white/10 hover:text-white/70"
              title="清空"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {error && mode === 'role' && (
        <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-300/90">
          {error}
        </div>
      )}

      {mode === 'title' ? (
        <div className="mt-5">
          {!keyword ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-white/10 px-5 py-12 text-center">
              <Film className="h-8 w-8 text-white/15" />
              <p className="mt-3 text-sm text-white/60">按片名搜索已抓取的作品</p>
              <p className="mt-1.5 max-w-lg text-[11px] leading-relaxed text-white/30">
                在本地已抓取的 {meta.total} 个热门角色里搜，标题、女优、分类、角色名都能匹配；多个关键词用空格分隔（全部命中才算）。
                搜索不走源站，没抓过的角色不在结果里，可以先回「角色」一键爬取。
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-white/45">
                {titleSearching ? (
                  <span className="flex items-center gap-2">
                    <Spinner /> 正在搜索「{keyword}」…
                  </span>
                ) : (
                  titleSearch && (
                    <span>
                      「{titleSearch.query}」找到{' '}
                      <span className="font-medium text-white/85">{titleSearch.total}</span> 部作品，来自{' '}
                      {titleSearch.roleCount} 个角色
                    </span>
                  )
                )}
                {titleSearchError && <span className="text-amber-300/80">{titleSearchError}</span>}
                {!titleSearching && titleSearch && titleSearch.total > 0 && (
                  <button
                    data-action="copy-all-search"
                    onClick={() => void copyAllMagnets()}
                    className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white/80 transition-colors hover:bg-white/15"
                    title="把搜索结果里所有磁力链接一行一条复制下来"
                  >
                    {copied === '__all__' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" /> 已复制全部
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> 复制全部磁力
                      </>
                    )}
                  </button>
                )}
              </div>

              {titleSearch && titleSearch.results.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                  {titleSearch.results.map((video) => (
                    <CrawlCard
                      key={`${video.role?.id ?? 0}-${video.id}`}
                      video={video}
                      selected={false}
                      copied={copied}
                      selectable={false}
                      roleLabel={video.role?.name || ''}
                      onToggle={() => {}}
                      onOpen={() => setDetail(video)}
                      onOpenDetail={setDetail}
                      onCopy={(text, key) => void copy(text, key)}
                    />
                  ))}
                </div>
              )}

              {titleSearch && titleSearch.total > titleSearch.results.length && (
                <p className="mt-3 text-[11px] text-white/25">
                  只显示前 {titleSearch.results.length} 条（共 {titleSearch.total} 条），再加一个关键词可以缩小范围
                </p>
              )}

              {!titleSearching && titleSearch && titleSearch.total === 0 && (
                <div className="mt-4 flex flex-col items-center rounded-2xl border border-dashed border-white/10 px-5 py-10 text-center">
                  <Search className="h-7 w-7 text-white/15" />
                  <p className="mt-3 text-sm text-white/60">没有匹配「{titleSearch.query}」的作品</p>
                  <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
                    试试更短的关键词，或者换个写法（标题里可能是繁体 / 英文）。搜索只覆盖已经抓到本地的作品。
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      ) : loading && roles.length === 0 ? (
        <div className="mt-5">
          <div className="flex items-center gap-2 text-xs text-white/40">
            <Spinner /> 正在从源站加载热门角色（首次约需几秒，之后走本地缓存）…
          </div>
          <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2">
            {Array.from({ length: 24 }).map((_, index) => (
              <div key={index} className="h-[58px] animate-pulse rounded-xl bg-white/[0.04]" />
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-2">
            {matches.map((role) => (
              <button
                key={role.id}
                data-role-id={role.id}
                onClick={() => onSelect(role)}
                className="group flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2.5 text-left transition-colors hover:border-white/15 hover:bg-white/[0.06]"
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarTone(role.name)}`}
                >
                  {avatarInitial(role.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-white/90 group-hover:text-white">{role.name}</span>
                  <span className="block text-[11px] text-white/35">{role.count} 部</span>
                </span>
              </button>
            ))}
          </div>

          {matches.length === 0 && keyword && (
            <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-white/10 py-10 text-center">
              <UserRound className="h-8 w-8 text-white/20" />
              <p className="mt-3 text-sm text-white/60">热门角色里没有「{keyword}」</p>
              <button
                onClick={submit}
                className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500"
              >
                直接抓取「{keyword}」
              </button>
              <p className="mt-2 text-[11px] text-white/30">会到源站按这个名字检索标签，找不到会给出提示</p>
            </div>
          )}

          {/* 源站连不上且本地没有缓存：给出明确原因和重试入口 */}
          {roles.length === 0 && !keyword && (
            <div className="mt-5 flex flex-col items-center rounded-2xl border border-dashed border-white/10 py-12 text-center">
              <UserRound className="h-8 w-8 text-white/20" />
              <p className="mt-3 text-sm text-white/60">没能加载角色列表</p>
              <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
                {error || '源站暂时连不上。'}可以稍后重试、在「源站」里换一个地址，或直接在搜索框输入角色名回车抓取。
              </p>
              <div className="mt-4 flex items-center gap-2">
                <button
                  onClick={onRefresh}
                  className="rounded-lg bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15"
                >
                  重试
                </button>
                <button
                  onClick={onOpenSource}
                  className="rounded-lg px-3 py-2 text-xs text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white/80"
                >
                  源站设置
                </button>
              </div>
            </div>
          )}

          {roles.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-white/25">
              {loadingMore && <Spinner />}
              <span className="min-w-0 flex-1">
                已加载 {meta.total} 个热门角色
                {meta.truncated ? `（源站共 ${meta.siteTotal} 个，其余可直接输入名字）` : ''}
                {meta.partial ? ' · 列表可能不完整，可点右上角刷新' : ''}
              </span>
              {exportMessage && <span className="text-emerald-400/80">{exportMessage}</span>}
              <button
                onClick={() => void handleExport()}
                disabled={exporting}
                className="flex shrink-0 items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-white/45 transition-colors hover:bg-white/10 hover:text-white/80 disabled:opacity-40"
                title="把已抓取的角色与磁力链接导出到仓库 crawl-library/（不含图片）"
              >
                {exporting ? <Spinner /> : <Download className="h-3 w-3" />} 导出数据到仓库
              </button>
            </div>
          )}
        </>
      )}

      {detail && (
        <CrawlDetailModal
          video={detail}
          copied={copied}
          onCopy={(text, key) => void copy(text, key)}
          onClose={() => setDetail(null)}
          roleName={detail.role?.name || ''}
          onOpenRole={
            detail.role
              ? () => {
                  const role = detail.role
                  if (!role) return
                  setDetail(null)
                  onSelect({ id: role.id, name: role.name, count: 0, url: role.url || '' })
                }
              : undefined
          }
        />
      )}
    </div>
  )
}
