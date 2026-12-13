// 麻豆削刮面板：JAV 页签里的「麻豆视频 / 麻豆模特」两栏。
// 数据全部来自本地：已抓取的资源站作品（封面 / 标题 / 女优 / 磁力）+ 本地扫描到的视频 + 匹配结果。
// 削刮只做本地字符串匹配，不访问资源站。
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, RefreshCw, Search, Sparkles } from 'lucide-react'
import { fetchMadouMatches, fetchMadouModels, fetchMadouWorks, scanMadou } from '../../api'
import type { MadouMatchItem, MadouModel, MadouWork } from '../../api/types'
import { CrawlCover } from '../crawl/CrawlCover'
import { Spinner } from '../home/Spinner'

function formatSize(bytes: number) {
  if (!bytes) return ''
  const gb = bytes / 1024 ** 3
  return gb >= 1 ? `${gb.toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(0)} MB`
}

function basename(p: string) {
  const parts = p.split(/[\\/]/)
  return parts[parts.length - 1] || p
}

// ---------------------------------------------------------------------------
// 麻豆视频：本地视频 → 匹配到的资源站作品 / 模特
// ---------------------------------------------------------------------------

export function MadouVideosPanel({ active }: { active: boolean }) {
  const [items, setItems] = useState<MadouMatchItem[]>([])
  const [stats, setStats] = useState({ videos: 0, matched: 0, unmatched: 0 })
  const [updatedAt, setUpdatedAt] = useState(0)
  const [filter, setFilter] = useState<'all' | 'matched' | 'unmatched'>('all')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchMadouMatches(filter, query)
      setItems(data.items)
      setStats(data.stats)
      setUpdatedAt(data.updatedAt)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [filter, query])

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => void load(), 200)
    return () => window.clearTimeout(timer)
  }, [active, load])

  const scan = async () => {
    setScanning(true)
    setError('')
    try {
      await scanMadou()
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setScanning(false)
    }
  }

  const counts = useMemo(() => `${stats.videos} 个视频 · 已匹配 ${stats.matched} · 未匹配 ${stats.unmatched}`, [stats])

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col px-4 py-3 text-white/85">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-white">麻豆视频</h2>
        <span className="text-xs text-white/40">{counts}</span>
        {updatedAt > 0 && <span className="text-xs text-white/30">削刮于 {new Date(updatedAt).toLocaleString()}</span>}
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜文件名 / 标题 / 模特"
              className="h-8 w-56 rounded-lg border border-white/10 bg-white/[0.04] pl-7 pr-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-white/25"
            />
          </div>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as 'all' | 'matched' | 'unmatched')}
            className="h-8 rounded-lg border border-white/10 bg-[#1e1f29] px-2 text-xs text-white/80 outline-none"
          >
            <option value="all">全部</option>
            <option value="matched">已匹配</option>
            <option value="unmatched">未匹配</option>
          </select>
          <button
            onClick={() => void scan()}
            disabled={scanning}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-60"
          >
            {scanning ? <Spinner /> : <Sparkles className="h-3.5 w-3.5" />}
            {scanning ? '削刮中…' : '重新削刮'}
          </button>
        </div>
      </div>

      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}

      <div className="mt-3 flex-1 space-y-1.5 overflow-auto pr-1">
        {loading && items.length === 0 && (
          <div className="flex items-center justify-center py-10 text-xs text-white/40">
            <Spinner />
            <span className="ml-2">正在读取削刮结果…</span>
          </div>
        )}
        {!loading && items.length === 0 && (
          <div className="py-10 text-center text-xs text-white/40">
            {stats.videos === 0 ? '还没有削刮：点右上角「重新削刮」，把本地视频和资源站作品对一遍。' : '没有符合条件的视频。'}
          </div>
        )}
        {items.map((item) => (
          <div key={item.path} className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3 py-2">
            <div className="h-16 w-11 shrink-0 overflow-hidden rounded-md bg-white/[0.05]">
              <CrawlCover url={item.work?.cover || ''} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-white/90">{basename(item.name || item.path)}</div>
              <div className="mt-0.5 truncate text-[11px] text-white/45">
                {item.matched && item.work ? (
                  <>
                    <span className="text-emerald-300/80">已匹配</span> · {item.work.title}
                    {item.model && <span className="text-white/35"> · 模特 {item.model}</span>}
                  </>
                ) : (
                  <span className="text-white/30">未匹配到资源站作品</span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[10px] text-white/25">{item.path}</div>
            </div>
            <div className="shrink-0 text-right">
              {item.matched ? (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">{Math.round(item.score * 100)}%</span>
              ) : (
                <span className="text-[10px] text-white/25">{formatSize(item.size)}</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 麻豆模特：资源站的角色（模特）→ 作品 → 本地匹配到的文件
// ---------------------------------------------------------------------------

export function MadouModelsPanel({ active }: { active: boolean }) {
  const [models, setModels] = useState<MadouModel[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<MadouModel | null>(null)
  const [worksByRole, setWorksByRole] = useState<Record<string, MadouWork[]>>({})

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setModels((await fetchMadouModels(query)).models)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [query])

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => void load(), 200)
    return () => window.clearTimeout(timer)
  }, [active, load])

  useEffect(() => {
    if (!selected) return
    let cancelled = false
    const role = selected.role
    fetchMadouWorks(role)
      .then((data) => {
        if (!cancelled) setWorksByRole((prev) => ({ ...prev, [role]: data.works }))
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
    }
  }, [selected])

  const works = selected ? worksByRole[selected.role] : undefined
  const worksLoading = Boolean(selected) && works === undefined

  if (selected) {
    return (
      <div className="mx-auto flex h-full w-full max-w-6xl flex-col px-4 py-3 text-white/85">
        <div className="flex items-center gap-2">
          <button onClick={() => setSelected(null)} className="inline-flex h-8 items-center gap-1 rounded-lg bg-white/10 px-2.5 text-xs text-white/80 hover:bg-white/15">
            <ArrowLeft className="h-3.5 w-3.5" />
            返回模特
          </button>
          <h2 className="text-sm font-semibold text-white">{selected.role}</h2>
          <span className="text-xs text-white/40">
            {selected.works} 部作品 · 本地已匹配 {selected.localCount} 个
          </span>
          {selected.actors.length > 0 && <span className="text-xs text-white/30">女优：{selected.actors.join(' / ')}</span>}
        </div>
        {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
        <div className="mt-3 flex-1 overflow-auto pr-1">
          {worksLoading && (
            <div className="flex items-center justify-center py-10 text-xs text-white/40">
              <Spinner />
              <span className="ml-2">正在读取作品…</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {(works || []).map((work) => (
              <div key={work.id} className="overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.03]">
                <div className="aspect-[3/4] w-full bg-white/[0.05]">
                  <CrawlCover url={work.cover} variant="contain" />
                </div>
                <div className="p-2">
                  <p className="line-clamp-2 text-[11px] font-medium leading-snug text-white/85">{work.title}</p>
                  <p className="mt-1 text-[10px] text-white/35">
                    {work.date} · {work.category || '未分类'}
                  </p>
                  {work.local.length > 0 ? (
                    <p className="mt-1 line-clamp-2 text-[10px] text-emerald-300/80">本地：{work.local.map((item) => basename(item.path)).join('、')}</p>
                  ) : (
                    <p className="mt-1 text-[10px] text-white/20">本地未匹配</p>
                  )}
                  {work.link && (
                    <a href={work.link} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[10px] text-sky-300/70 hover:text-sky-200">
                      打开资源站
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
          {!worksLoading && (works?.length ?? 0) === 0 && <div className="py-10 text-center text-xs text-white/40">没有作品。</div>}
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col px-4 py-3 text-white/85">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold text-white">麻豆模特</h2>
        <span className="text-xs text-white/40">{models.length} 位 · 按本地已匹配数排序</span>
        <div className="relative ml-auto">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜模特 / 女优"
            className="h-8 w-56 rounded-lg border border-white/10 bg-white/[0.04] pl-7 pr-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-white/25"
          />
        </div>
        <button
          onClick={() => void load()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-xs text-white/80 hover:bg-white/15"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          刷新
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
      <div className="mt-3 flex-1 overflow-auto pr-1">
        {loading && models.length === 0 && (
          <div className="flex items-center justify-center py-10 text-xs text-white/40">
            <Spinner />
            <span className="ml-2">正在读取模特…</span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
          {models.map((model) => (
            <button
              key={model.role}
              onClick={() => setSelected(model)}
              className="group overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.03] text-left transition-colors hover:border-white/20 hover:bg-white/[0.06]"
            >
              <div className="relative aspect-[3/4] w-full bg-white/[0.05]">
                <CrawlCover url={model.cover} variant="contain" />
                {model.localCount > 0 && (
                  <span className="absolute left-1.5 top-1.5 rounded bg-emerald-500/85 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    本地 {model.localCount}
                  </span>
                )}
              </div>
              <div className="p-2">
                <p className="truncate text-xs font-medium text-white/90">{model.role}</p>
                <p className="mt-0.5 text-[10px] text-white/35">
                  {model.works} 部 · {model.latest || '—'}
                </p>
                {model.actors.length > 0 && <p className="mt-0.5 truncate text-[10px] text-white/25">{model.actors.join(' / ')}</p>}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
