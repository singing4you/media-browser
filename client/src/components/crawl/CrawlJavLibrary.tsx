// 资源页签 · JAV 来源：本地保存的 JAV 作品（番号 / 标题 / 女优 / 封面 / 磁力或 ed2k 链接）。
// 链接来源只有两种：① 用户在浏览器里运行书签脚本，把页面上已经显示出来的链接存进来；
// ② 在这里粘贴文本。后端只负责解析与保存，不会去访问任何 JAV 站点。
import { useCallback, useEffect, useMemo, useState } from 'react'
import { BookOpen, ClipboardPaste, Copy, RefreshCw, Trash2 } from 'lucide-react'
import {
  fetchJavLibrary,
  importJavText,
  deleteJavItem,
  clearJavLibrary,
  fetchJavBookmarklet,
} from '../../api'
import type { JavLibraryItem, JavLink } from '../../api/types'
import { Spinner } from '../home/Spinner'
import { CrawlWorksGrid, type WorksVideo } from './CrawlWorksGrid'
import { copyToClipboard } from './crawl-utils'

function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  const gb = bytes / 1024 ** 3
  if (gb >= 1) return `${gb.toFixed(1)}G`
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))}M`
}

// 库里的作品 → 共用网格需要的形状。javKey 留着，删除时按它定位
function toWorksVideo(item: JavLibraryItem): WorksVideo & { javKey: string } {
  let hash = 0
  for (const ch of item.key) hash = (hash * 31 + ch.codePointAt(0)!) % 2_000_000_000
  const title =
    item.code && item.title && !item.title.toUpperCase().startsWith(item.code)
      ? `${item.code} ${item.title}`
      : item.title || item.code || item.key
  return {
    id: hash || 1,
    title,
    date: item.date || new Date(item.updatedAt).toISOString().slice(0, 10),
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

export function CrawlJavLibrary() {
  const [items, setItems] = useState<JavLibraryItem[]>([])
  const [total, setTotal] = useState(0)
  const [linkTotal, setLinkTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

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

  const videos = useMemo(() => items.map(toWorksVideo), [items])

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
    const keys = selected.map((video) => (video as WorksVideo & { javKey?: string }).javKey).filter(Boolean) as string[]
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

  return (
    <div className="mx-auto w-full max-w-[1700px] px-4 py-5 md:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-semibold">JAV 资源库</h1>
        <span className="text-xs text-white/40">
          {total} 部 · {linkTotal} 条链接
        </span>

        <div className="ml-auto flex flex-wrap items-center gap-2">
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
      </div>

      <p className="mt-1 text-[11px] leading-relaxed text-white/35">
        链接由你在浏览器里保存（书签脚本把页面上已经显示出来的链接发过来），或者在这里粘贴。MediaTube 只存在本机，不会去访问 JAV 站点。
      </p>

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
        <div className="mt-3 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-300/90">
          {error}
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="mt-5 flex items-center gap-2 text-xs text-white/40">
          <Spinner /> 正在读取本地库…
        </div>
      ) : items.length > 0 ? (
        <CrawlWorksGrid
          videos={videos}
          exportName="JAV-链接"
          linkLabel="链接"
          emptyText="没有可显示的作品"
          onDeleteSelected={(selected) => void handleDeleteSelected(selected)}
        />
      ) : (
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
      )}
    </div>
  )
}
