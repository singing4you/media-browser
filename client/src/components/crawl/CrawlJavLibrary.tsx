// 资源页签 · JAV 来源：本地保存的 JAV 作品，按女优分类浏览（一个搜索框 + 横向女优栏 + 作品列表；点女优只筛列表，不跳页）。
// 「一键爬取」由后端拉起 scripts/jav-collect.mjs（在用户自己的 Chrome 窗口里点「批量操作 → 复制全部链接」），后端自己不访问 JAV 站点。
// 链接来源只有两种：① 用户在浏览器里保存（书签脚本 / 采集脚本把页面上已经显示出来的链接发过来）；
// ② 在这里粘贴文本。后端只负责解析与保存，不会去访问任何 JAV 站点。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, CheckCircle2, ClipboardPaste, Copy, PauseCircle, Play, RefreshCw, Search, Trash2, UserRound, X } from 'lucide-react'
import {
  fetchJavLibrary,
  importJavText,
  deleteJavItem,
  clearJavLibrary,
  fetchJavBookmarklet,
  fetchJavCollectStatus,
  startJavCollect,
  stopJavCollect,
} from '../../api'
import type { JavCollectStatus, JavLibraryItem, JavLink } from '../../api/types'
import { Spinner } from '../home/Spinner'
import { CrawlWorksGrid, type WorksVideo } from './CrawlWorksGrid'
import { avatarInitial, avatarTone, copyToClipboard } from './crawl-utils'

type JavVideo = WorksVideo & { javKey: string }

// 没有女优信息的作品归到这一组
const UNCLASSIFIED = '（未归类）'

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  const gb = bytes / 1024 ** 3
  if (gb >= 1) return `${gb.toFixed(1)}G`
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))}M`
}

// 库里的作品 → 共用网格需要的形状。javKey 留着，删除时按它定位；id 按 key 顺序分配，保证不撞号
function toWorksVideo(item: JavLibraryItem, id: number): JavVideo {
  const title =
    item.code && item.title && !item.title.toUpperCase().startsWith(item.code)
      ? `${item.code} ${item.title}`
      : item.title || item.code || item.key
  return {
    id,
    title,
    date: item.date || new Date(item.updatedAt).toISOString().slice(0, 10),
    // 没抓到上映日期时 date 是导入日期：排序时按「未知」处理，别把它当成最新发布
    dateIsFallback: !item.date,
    link: item.source,
    cover: item.cover,
    category: 'JAV',
    models: item.actors,
    magnets: item.links.map((link: JavLink) => ({
      url: link.url,
      infoHash: link.infoHash,
      label:
        link.type === 'ed2k'
          ? `ed2k · ${link.label || '未命名'}${link.size ? ` · ${formatSize(link.size)}` : ''}`
          : `${link.label || '磁力'}${link.size ? ` · ${formatSize(link.size)}` : ''}`,
    })),
    javKey: item.key,
  }
}

// 书签脚本源码 → 可以直接粘进书签「网址」栏的一行 javascript: 地址（去掉整行注释、压成一行）
function toBookmarkletUrl(source: string): string {
  const oneLine = source
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s*\n\s*/g, ' ')
    .trim()
  return `javascript:${oneLine}`
}

function normalizeQuery(value: string): string {
  return value
    .replace(/\u3000/g, ' ')
    .replace(/[“”"']/g, '')
    .trim()
    .toLowerCase()
}

// 女优栏按钮：默认横向一条，展开后换行
const actressChip = (active: boolean) =>
  `flex shrink-0 items-center gap-2 rounded-full border px-2.5 py-1.5 text-xs transition-colors ${
    active
      ? 'border-red-500/60 bg-red-500/15 text-white'
      : 'border-white/[0.06] bg-white/[0.03] text-white/70 hover:border-white/15 hover:bg-white/[0.06] hover:text-white'
  }`

export function CrawlJavLibrary() {
  const [items, setItems] = useState<JavLibraryItem[]>([])
  const [total, setTotal] = useState(0)
  const [linkTotal, setLinkTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // 每次重新载入 +1：网格按它重置选择 / 滚动位置（重新载入后作品的 id 会重新分配）
  const [version, setVersion] = useState(0)
  const [query, setQuery] = useState('')
  // 选中的女优；null = 全部作品。点女优只筛下面的作品列表，不跳页
  const [actress, setActress] = useState<string | null>(null)
  // 女优栏：默认横向一条（滚轮横着滚），展开后换成多行
  const [railExpanded, setRailExpanded] = useState(false)
  const railRef = useRef<HTMLDivElement>(null)

  // 一键采集（浏览器自动化脚本）的进度；null = 还没查到
  const [collect, setCollect] = useState<JavCollectStatus | null>(null)
  const [collectBusy, setCollectBusy] = useState(false)
  const [collectNote, setCollectNote] = useState('')
  // 启动 / 停止后 +1：重新开始轮询
  const [pollKey, setPollKey] = useState(0)
  // 列表上次载入时已采的女优数：采集在跑时用它提示「有新作品，点此刷新」
  const loadedCollected = useRef(0)
  const latestCollect = useRef<JavCollectStatus | null>(null)
  const wasRunning = useRef(false)
  const [newActresses, setNewActresses] = useState(0)

  const [importOpen, setImportOpen] = useState(false)
  const [text, setText] = useState('')
  const [importing, setImporting] = useState(false)
  const [note, setNote] = useState('')

  const [helpOpen, setHelpOpen] = useState(false)
  const [bookmarklet, setBookmarklet] = useState('')
  const [copiedCode, setCopiedCode] = useState(false)

  const reload = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await fetchJavLibrary()
      setItems(data.items || [])
      setTotal(data.total || 0)
      setLinkTotal(data.links || 0)
      setVersion((value) => value + 1)
      loadedCollected.current = latestCollect.current?.collected ?? 0
      setNewActresses(0)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // 延到微任务里再读库：避免在 effect 里同步改 state（lint 规则 react-hooks/set-state-in-effect）
    void Promise.resolve().then(() => reload())
  }, [reload])

  // 帮助面板第一次展开时才拉书签脚本源码
  useEffect(() => {
    if (!helpOpen || bookmarklet) return
    void fetchJavBookmarklet()
      .then(setBookmarklet)
      .catch(() => setBookmarklet(''))
  }, [helpOpen, bookmarklet])

  // 女优栏横向滚动：鼠标滚轮直接横着滚（滚到头才放行，让页面继续上下滚）
  useEffect(() => {
    const node = railRef.current
    if (!node || railExpanded) return
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      const max = node.scrollWidth - node.clientWidth
      if (max <= 0) return
      if ((event.deltaY < 0 && node.scrollLeft <= 0) || (event.deltaY > 0 && node.scrollLeft >= max - 1)) return
      node.scrollLeft += event.deltaY
      event.preventDefault()
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [railExpanded])

  // 从卡片上的女优标选中时，把她的按钮滚到可见位置
  useEffect(() => {
    const rail = railRef.current
    if (!rail || !actress) return
    const node = rail.querySelector<HTMLElement>(`[data-actress="${CSS.escape(actress)}"]`)
    if (!node) return
    rail.scrollLeft = node.offsetLeft - rail.clientWidth / 2 + node.offsetWidth / 2
  }, [actress])

  // 一键采集的进度：在跑时每 3 秒查一次，结束后自动重读一次库
  useEffect(() => {
    let timer = 0
    let cancelled = false
    const tick = async () => {
      const status = await fetchJavCollectStatus()
      if (cancelled) return
      if (status) {
        latestCollect.current = status
        setCollect(status)
        if (wasRunning.current && !status.running) void reload()
        wasRunning.current = status.running
        setNewActresses(Math.max(0, status.collected - loadedCollected.current))
      }
      if (status?.running) timer = window.setTimeout(tick, 3000)
    }
    void tick()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [reload, pollKey])

  // 作品 → 网格形状；按女优分组（一部作品有几位女优就出现在几位名下）
  const { landing, actresses, byActress } = useMemo(() => {
    const idByKey = new Map<string, number>()
    const list = items.map((item) => {
      let id = idByKey.get(item.key)
      if (!id) {
        id = idByKey.size + 1
        idByKey.set(item.key, id)
      }
      return toWorksVideo(item, id)
    })
    const groups = new Map<string, JavVideo[]>()
    for (const video of list) {
      for (const name of video.models.length ? video.models : [UNCLASSIFIED]) {
        const group = groups.get(name)
        if (group) group.push(video)
        else groups.set(name, [video])
      }
    }
    const actressList = [...groups.entries()]
      .map(([name, works]) => ({ name, count: works.length }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ja'))
    // 落地页卡片右上角标出第一位女优，点它可以跳到该女优的作品页
    const withRole = list.map((video) => (video.models[0] ? { ...video, role: { id: 0, name: video.models[0] } } : video))
    return { landing: withRole, actresses: actressList, byActress: groups }
  }, [items])

  const tokens = useMemo(() => normalizeQuery(query).split(/\s+/).filter(Boolean), [query])
  const keyword = query.trim()

  // 女优搜索：名字包含全部关键词
  const actressMatches = useMemo(() => {
    if (tokens.length === 0) return actresses
    return actresses.filter((item) => {
      const name = item.name.toLowerCase()
      return tokens.every((token) => name.includes(token))
    })
  }, [actresses, tokens])

  // 选中的女优在重新载入后可能已经不在库里（作品被删光）：按「不在库里」处理
  const current = actress && byActress.has(actress) ? actress : null
  // 右侧列表的范围：选中女优 = 她名下的作品，否则 = 全部作品
  const scope = useMemo(() => (current ? byActress.get(current) || [] : landing), [current, byActress, landing])
  const scopeLinkCount = useMemo(() => scope.reduce((sum, video) => sum + video.magnets.length, 0), [scope])

  // 本地搜索索引：番号 + 标题、女优名各算一次（按作品 id 存），边输边过滤不访问网络
  const searchIndex = useMemo(() => {
    const index = new Map<number, { title: string; other: string }>()
    for (const video of landing) {
      index.set(video.id, { title: video.title.toLowerCase(), other: video.models.join(' ').toLowerCase() })
    }
    return index
  }, [landing])

  // 作品搜索（在当前范围内）：番号 / 标题命中排前面，其次匹配女优名（多个关键词全部命中）
  const works = useMemo(() => {
    if (tokens.length === 0) return scope
    const titleHits: JavVideo[] = []
    const otherHits: JavVideo[] = []
    for (const video of scope) {
      const entry = searchIndex.get(video.id)
      if (!entry) continue
      if (tokens.every((token) => entry.title.includes(token))) titleHits.push(video)
      else if (tokens.every((token) => entry.other.includes(token))) otherHits.push(video)
    }
    return [...titleHits, ...otherHits]
  }, [scope, searchIndex, tokens])

  const workActressCount = useMemo(
    () => new Set(works.flatMap((video) => (video.models.length ? video.models : [UNCLASSIFIED]))).size,
    [works],
  )

  const handleImport = async () => {
    if (!text.trim() || importing) return
    setImporting(true)
    setNote('')
    try {
      const result = await importJavText(text)
      setNote(
        `导入完成：新增 ${result.imported} 部、合并 ${result.updated} 部、新增链接 ${result.addedLinks} 条` +
          (result.skipped ? `，${result.skipped} 条记录没有有效链接` : ''),
      )
      setText('')
      await reload()
    } catch (err) {
      setNote(err instanceof Error ? `导入失败：${err.message}` : '导入失败')
    } finally {
      setImporting(false)
    }
  }

  const handleDeleteSelected = async (selected: WorksVideo[]) => {
    const keys = selected.map((video) => (video as JavVideo).javKey).filter(Boolean)
    if (keys.length === 0) return
    if (!window.confirm(`从本地库删除所选的 ${keys.length} 部作品？`)) return
    await Promise.all(keys.map((key) => deleteJavItem(key)))
    await reload()
  }

  const handleClear = async () => {
    if (!window.confirm(`清空本地 JAV 资源库（${total} 部 / ${linkTotal} 条链接）？此操作不可恢复。`)) return
    await clearJavLibrary()
    await reload()
  }

  const copyCode = async () => {
    const ok = await copyToClipboard(toBookmarkletUrl(bookmarklet))
    setCopiedCode(ok)
    if (ok) window.setTimeout(() => setCopiedCode(false), 1500)
  }

  const handleCollectStart = async () => {
    if (collectBusy) return
    const ok = window.confirm(
      '一键爬取会打开一个 Chrome 窗口，逐个女优点「批量操作 → 复制全部链接」，把链接存到本机。\n\n' +
        '· 只点这两个按钮，不会改动你在站点上的任何数据\n' +
        '· 每个女优之间等 4~7 秒，采过的自动跳过，可以随时停止后继续\n' +
        '· 遇到验证 / 年龄确认页会停下来，请在窗口里处理\n\n开始吗？',
    )
    if (!ok) return
    setCollectBusy(true)
    setCollectNote('')
    try {
      const status = await startJavCollect()
      if (!status) {
        setCollectNote('启动失败：后端没有响应')
        return
      }
      latestCollect.current = status
      setCollect(status)
      wasRunning.current = status.running
      if (!status.running) setCollectNote('没有启动，请看 logs/jav-collect.log')
    } finally {
      setCollectBusy(false)
      setPollKey((key) => key + 1)
    }
  }

  const handleCollectStop = async () => {
    if (collectBusy) return
    setCollectBusy(true)
    setCollectNote('')
    try {
      const status = await stopJavCollect()
      if (status) {
        latestCollect.current = status
        setCollect(status)
        wasRunning.current = false
      }
    } finally {
      setCollectBusy(false)
      setPollKey((key) => key + 1)
    }
  }

  const actions = (
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {!collect?.running && (
        <button
          onClick={() => void handleCollectStart()}
          disabled={collectBusy}
          className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
          title="打开 Chrome 窗口，逐个女优采集链接（采过的自动跳过）"
        >
          <Play className="h-3.5 w-3.5" /> 一键爬取
        </button>
      )}
      <button
        onClick={() => setImportOpen((value) => !value)}
        className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
          importOpen ? 'bg-white/15 text-white' : 'bg-white/10 text-white/85 hover:bg-white/15'
        }`}
      >
        <ClipboardPaste className="h-3.5 w-3.5" /> 粘贴导入
      </button>
      <button
        onClick={() => setHelpOpen((value) => !value)}
        className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
          helpOpen ? 'bg-white/15 text-white' : 'bg-white/10 text-white/85 hover:bg-white/15'
        }`}
      >
        <BookOpen className="h-3.5 w-3.5" /> 怎么从 ltxlib 保存
      </button>
      <button
        onClick={() => void reload()}
        disabled={loading}
        className="rounded-lg p-2 text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white/80 disabled:opacity-40"
        title="重新读取本地库"
      >
        {loading ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />}
      </button>
      {total > 0 && (
        <button
          onClick={() => void handleClear()}
          className="rounded-lg p-2 text-white/35 transition-colors hover:bg-red-500/15 hover:text-red-300"
          title="清空本地库"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )

  const panels = (
    <>
      {helpOpen && (
        <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
          <ol className="list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-white/65">
            <li>
              复制下面的代码，在浏览器书签栏右键 → 添加网页：名称填「存到 MediaTube」，网址粘贴这段代码（以{' '}
              <code className="text-white/80">javascript:</code> 开头）。
            </li>
            <li>
              打开 ltxlib 的作品页，点一下这个书签，再点页面上的「复制 ed2k / 复制链接」——链接就会存到这里。
              每个页面点一次，不会自动翻页。
            </li>
            <li>要存别的站点时，先把该站点加进设置里的 <code className="text-white/80">javImportOrigins</code>。</li>
          </ol>
          <div className="mt-3 flex items-start gap-2">
            <textarea
              readOnly
              value={bookmarklet ? toBookmarkletUrl(bookmarklet) : '正在加载书签脚本…'}
              rows={3}
              className="min-w-0 flex-1 resize-none rounded-lg border border-white/10 bg-black/30 p-2 font-mono text-[11px] text-white/60 outline-none"
            />
            <button
              onClick={() => void copyCode()}
              disabled={!bookmarklet}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" /> {copiedCode ? '已复制' : '复制代码'}
            </button>
          </div>
        </div>
      )}

      {importOpen && (
        <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={5}
            placeholder="粘贴 magnet / ed2k 链接（每行一条，或整段复制的内容）。会按链接名里的番号自动归类。"
            className="w-full resize-y rounded-lg border border-white/10 bg-black/30 p-2.5 font-mono text-xs text-white/80 outline-none placeholder:text-white/25 focus:border-red-500/40"
          />
          <div className="mt-2 flex items-center gap-3">
            <button
              onClick={() => void handleImport()}
              disabled={importing || !text.trim()}
              className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {importing && <Spinner />}
              {importing ? '导入中…' : '导入'}
            </button>
            {note && <span className="text-[11px] text-white/55">{note}</span>}
          </div>
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-300/90">
          {error}
        </div>
      )}
    </>
  )

  // 一键采集的状态条：在跑时显示进度 + 停止；结束后显示累计与最近一次失败
  const collectBar =
    collect && (collect.running || collect.lastLine) ? (
      <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="flex items-center gap-2 text-xs font-medium text-white/85">
            {collect.running ? <Spinner /> : <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
            {collect.running ? '正在一键爬取（Chrome 窗口里自动点「批量操作 → 复制全部链接」）' : '上次爬取已结束'}
          </span>
          <span className="text-[11px] text-white/45">
            {collect.total > 0 ? `本轮 ${collect.done}/${collect.total} 个女优` : ''}
            {collect.current ? ` · 最近「${collect.current}」` : ''}
            {collect.running && collect.etaMinutes > 0 ? ` · 预计还需 ${collect.etaMinutes} 分钟` : ''}
            {` · 累计已采 ${collect.collected} 位`}
          </span>
          {collect.running && (
            <button
              onClick={() => void handleCollectStop()}
              disabled={collectBusy}
              className="ml-auto flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white/80 transition-colors hover:bg-white/15 disabled:opacity-50"
              title="结束采集并让 Chrome 退出（进度不会丢，下次继续）"
            >
              <PauseCircle className="h-3.5 w-3.5" /> 停止
            </button>
          )}
        </div>

        {collect.running && collect.total > 0 && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-red-500 transition-all duration-500"
              style={{ width: `${Math.min(100, (collect.done / collect.total) * 100)}%` }}
            />
          </div>
        )}

        {!collect.running && collect.lastError && (
          <div className="mt-1.5 text-[11px] text-amber-300/90">最近一次失败：{collect.lastError}</div>
        )}
        {collectNote && <div className="mt-1.5 text-[11px] text-amber-300/90">{collectNote}</div>}
        {newActresses > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-emerald-400/85">
            采集又完成了 {newActresses} 位女优
            <button
              onClick={() => void reload()}
              className="rounded bg-white/10 px-2 py-0.5 text-white/80 transition-colors hover:bg-white/20"
            >
              刷新列表
            </button>
          </div>
        )}
      </div>
    ) : null
  if (loading && items.length === 0) {
    return (
      <div className="mx-auto w-full max-w-[1700px] px-4 py-5 md:px-6">
        <div className="mt-5 flex items-center gap-2 text-xs text-white/40">
          <Spinner /> 正在读取本地库…
        </div>
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto w-full max-w-[1700px] px-4 py-5 md:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold">JAV 资源库</h1>
          {actions}
        </div>
        {panels}
        {collectBar}
        <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 py-20 text-center">
          <ClipboardPaste className="h-10 w-10 text-white/20" />
          <p className="mt-4 text-sm text-white/70">还没有保存任何 JAV 作品</p>
          <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
            在浏览器里用书签脚本保存 ltxlib 页面上的链接，或直接粘贴链接文本。
          </p>
          <div className="mt-5 flex items-center gap-2">
            <button
              onClick={() => setImportOpen(true)}
              className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500"
            >
              <ClipboardPaste className="h-4 w-4" /> 粘贴链接导入
            </button>
            <button
              onClick={() => setHelpOpen(true)}
              className="rounded-lg bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/15"
            >
              怎么从 ltxlib 保存
            </button>
          </div>
        </div>
      </div>
    )
  }

  // 落地页：一个搜索框（同时搜女优和片名）+ 横向女优栏 + 作品列表（点女优只筛列表，不跳页）
  return (
    <div className="mx-auto w-full max-w-[1700px] px-4 py-6 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">JAV 资源库</h1>
          <p className="mt-1 text-xs text-white/45">
            {total} 部 · {linkTotal} 条链接 · {actresses.length} 位女优；点女优只筛下面的作品，搜索框同时搜女优和片名，都在本地库里搜，不用访问站点
          </p>
        </div>
        {actions}
      </div>

      {panels}
      {collectBar}

      <div className="relative mt-5 max-w-2xl">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
        <input
          data-search-input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoFocus
          placeholder="搜女优或片名（番号 / 标题 / 女优名，多个关键词用空格分隔）"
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

      {/* 女优栏：横向一条（可展开成多行）。点女优只筛下面的列表，再点一次取消 */}
      <div className="mt-4">
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/40">
          <span>{tokens.length ? '匹配的女优' : '女优'}</span>
          <span className="tabular-nums">
            {actressMatches.length}
            {tokens.length ? `/${actresses.length}` : ''}
          </span>
          <span className="hidden text-white/25 sm:inline">· 点女优只筛下面的列表，再点一次取消</span>
          <button
            data-action="rail-toggle"
            onClick={() => setRailExpanded((value) => !value)}
            className="ml-auto rounded-lg px-2 py-1 text-[11px] text-white/45 transition-colors hover:bg-white/[0.06] hover:text-white/80"
          >
            {railExpanded ? '收起成一行' : '展开全部'}
          </button>
        </div>

        <div
          ref={railRef}
          className={`relative mt-2 flex gap-1.5 custom-scrollbar ${
            railExpanded ? 'max-h-[38vh] flex-wrap overflow-y-auto pr-1' : 'overflow-x-auto pb-1.5'
          }`}
        >
          <button data-action="all-works" onClick={() => setActress(null)} className={actressChip(!current)}>
            <span>全部作品</span>
            <span className="tabular-nums text-[10px] text-white/35">{total}</span>
          </button>
          {actressMatches.map((item) => (
            <button
              key={item.name}
              data-actress={item.name}
              onClick={() => setActress((value) => (value === item.name ? null : item.name))}
              className={actressChip(current === item.name)}
            >
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${avatarTone(item.name)}`}
              >
                {avatarInitial(item.name)}
              </span>
              <span className="max-w-[11rem] truncate">{item.name}</span>
              <span className="tabular-nums text-[10px] text-white/35">{item.count}</span>
            </button>
          ))}
          {actressMatches.length === 0 && (
            <div className="flex items-center gap-1.5 px-2 py-1.5 text-[11px] text-white/40">
              <UserRound className="h-3.5 w-3.5 text-white/20" /> 没有匹配的女优
            </div>
          )}
        </div>
      </div>

      {/* 作品列表：全部作品 / 选中女优的作品 / 搜索结果 */}
      <div className="mt-5">
        {current ? (
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold ${avatarTone(current)}`}
            >
              {avatarInitial(current)}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-white/90">{current}</h2>
              <p className="text-[11px] text-white/35">
                {scope.length} 部 · {scopeLinkCount} 条链接
                {tokens.length ? ` · 搜「${keyword}」命中 ${works.length} 部` : ''}
              </p>
            </div>
            <button
              data-action="clear-actress"
              onClick={() => setActress(null)}
              className="flex items-center gap-1 rounded-lg bg-white/[0.06] px-2.5 py-1.5 text-xs text-white/60 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" /> 回到全部作品
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2 className="text-base font-semibold text-white/90">{tokens.length ? `「${keyword}」` : '全部作品'}</h2>
            <span className="text-[11px] text-white/35">
              {works.length} 部{tokens.length ? ` · 来自 ${workActressCount} 位女优` : ''}
            </span>
            {tokens.length > 0 && (
              <span className="text-[11px] text-white/25">
                （多个关键词用空格分隔，全部命中；番号 / 标题优先，也匹配女优名）
              </span>
            )}
          </div>
        )}

        <CrawlWorksGrid
          key={`${current || 'all'}|${version}|${tokens.join(' ')}`}
          videos={works}
          exportName={current ? `JAV-${current}` : tokens.length ? `JAV-${keyword}` : 'JAV-全部'}
          showFilter={false}
          linkLabel="链接"
          emptyText="没有可显示的作品"
          coverFit="cover"
          coverAspectClass="aspect-[4/3]"
          gridClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
          onDeleteSelected={(selected) => void handleDeleteSelected(selected)}
          onOpenRole={(video) => {
            if (video.role) setActress(video.role.name)
          }}
        />

        {works.length === 0 && tokens.length > 0 && (
          <div className="mt-6 flex flex-col items-center rounded-2xl border border-dashed border-white/10 py-12 text-center">
            <Search className="h-7 w-7 text-white/15" />
            <p className="mt-3 text-sm text-white/60">
              没有匹配「{keyword}」的作品{current ? `（当前只看 ${current}）` : ''}
            </p>
            {current && (
              <button
                onClick={() => setActress(null)}
                className="mt-3 rounded-lg bg-white/10 px-3 py-1.5 text-xs text-white/80 transition-colors hover:bg-white/20"
              >
                在全部作品里搜
              </button>
            )}
            <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
              试试更短的关键词，或者换个写法（标题里可能是繁体 / 日文）。搜索只覆盖已经存到本地的作品。
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
