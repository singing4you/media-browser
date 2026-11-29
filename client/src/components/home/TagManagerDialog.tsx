// 标签管理弹窗：按当前 Tab 自动切换数据源（视频 = rawVideos，图片 = imageFoldersData）。
// 左侧标签列表（含未标注入口，标签行右键可重命名/删除），右侧查看该标签下的条目并支持
// 移除单个条目上的标签、点击条目打开（推荐流打开新版全屏层 / 经典跳播放页 / 文件夹进入图库）。
// 右侧顶部常驻条目搜索：搜名称/路径/标签，勾选后可右键「打标签」批量标注（复用网格同一套右键菜单）。
// 头部提供「AI 自动打标签」入口：按当前 Tab 打开对应类型的 AutoTagDialog（叠在本弹窗之上）。
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  Tags, X, Search, Film, Image as ImageIcon, Pencil, Trash2, Check, Loader2, Tag, ChevronRight, Expand, Sparkles,
} from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { useDialogSize } from '../../lib/useDialogSize'
import { useBackdropDismiss } from '../../lib/useBackdropDismiss'
import { AutoTagDialog } from './AutoTagDialog'
import { MediaContextMenu } from './MediaContextMenu'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu'
import type { VideoItem } from '../../lib/mappers'

// 当前右侧选中的对象：某个标签 / 未标注条目 / 未选择
type Selection = { kind: 'tag'; name: string } | { kind: 'untagged' } | null

// 统一条目：视频取 title/thumbnail，图片取文件夹 name/thumbnail；video 仅视频条目保留（点击播放用）
interface TagTarget {
  path: string
  name: string
  thumbnail: string | null
  tags: string[]
  video?: VideoItem
}

// 模块内专用：条目行（标签视图与未标注视图共用）
// 与搜索结果行一致：整行复用统一右键菜单（打标签 / AI / 打开位置 / 删除）；
// Ctrl/⌘+点击切换多选（本地集合），右键作用域 = 选中且多选时的全部选中项，否则当前条目。
function TagTargetRow({
  target, showTags, isImage, isSelected, contextScope, onOpen, onToggleSelect, onRemoveTag,
}: {
  target: TagTarget
  showTags: boolean
  isImage: boolean
  isSelected: boolean
  contextScope: string[]
  onOpen: () => void
  onToggleSelect: () => void
  onRemoveTag?: (tagName: string) => void
}) {
  const unit = isImage ? '文件夹' : '视频'
  return (
    <MediaContextMenu kind={isImage ? 'folder' : 'video'} path={target.path} scopePaths={contextScope}>
      <div
        role="button"
        tabIndex={0}
        title="Ctrl/⌘+点击多选，右键批量标注"
        onClick={e => {
          // Ctrl/⌘+点击只切换本地多选，不打开条目；普通点击照常打开
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            onToggleSelect()
            return
          }
          onOpen()
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpen()
          }
        }}
        className={`group flex items-start gap-3 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
          isSelected ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/30' : 'hover:bg-white/[0.05]'
        }`}
      >
        <div className="shrink-0 rounded-lg overflow-hidden bg-neutral-800" style={{ width: 96, height: 54 }}>
          {target.thumbnail ? (
            <img src={target.thumbnail} alt={target.name} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-white/20">
              {isImage ? <ImageIcon className="w-4 h-4" /> : <Film className="w-4 h-4" />}
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium text-white/85 truncate group-hover:text-white transition-colors">
            {target.name}
          </p>
          <p className="text-[10px] text-white/25 truncate mt-0.5" title={target.path}>{target.path}</p>
          {showTags && target.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {target.tags.map(tagName => (
                <span
                  key={tagName}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] text-white/55"
                >
                  {tagName}
                  {onRemoveTag && (
                    <button
                      type="button"
                      onClick={e => { e.stopPropagation(); onRemoveTag(tagName) }}
                      className="text-white/30 hover:text-red-400 transition-colors"
                      title={`从该${unit}移除标签「${tagName}」`}
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>

        {isSelected
          ? <Check className="w-3.5 h-3.5 shrink-0 self-center text-sky-300" />
          : <ChevronRight className="w-3.5 h-3.5 shrink-0 self-center text-white/20 opacity-0 group-hover:opacity-100 transition-opacity" />}
      </div>
    </MediaContextMenu>
  )
}

// 模块内专用：搜索结果行（勾选框 + 缩略图 + 名称/路径/标签 chips + 右键菜单）
// 勾选框只切换本地勾选，不触发打开；右键菜单与网格卡片共用 MediaContextMenu，
// 作用域 = 勾选且多选时的全部勾选项，否则只作用当前条目（右键「打标签」即批量标注）。
function SearchResultRow({
  target, checked, isImage, contextScope, onToggleChecked, onOpen,
}: {
  target: TagTarget
  checked: boolean
  isImage: boolean
  // 右键菜单批量作用域（由父组件按勾选状态算好）
  contextScope: string[]
  onToggleChecked: () => void
  onOpen: () => void
}) {
  const visibleTags = target.tags.slice(0, 5)
  const hiddenTagCount = target.tags.length - visibleTags.length
  return (
    <MediaContextMenu kind={isImage ? 'folder' : 'video'} path={target.path} scopePaths={contextScope}>
      <div
        role="button"
        tabIndex={0}
        title="Ctrl/⌘+点击多选，右键批量标注"
        onClick={e => {
          // Ctrl/⌘+点击整行也可多选（与 checkbox 等价）
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault()
            onToggleChecked()
            return
          }
          onOpen()
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onOpen()
          }
        }}
        className={`group flex items-start gap-2.5 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
          checked ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/30' : 'hover:bg-white/[0.05]'
        }`}
      >
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onToggleChecked() }}
          aria-pressed={checked}
          aria-label={checked ? '取消勾选该条目' : '勾选该条目用于批量标注'}
          className={`mt-0.5 shrink-0 w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors ${
            checked ? 'bg-sky-500 border-sky-500 text-white' : 'border-white/25 text-transparent hover:border-white/50'
          }`}
        >
          <Check className="w-3 h-3" />
        </button>

        <div className="shrink-0 rounded-lg overflow-hidden bg-neutral-800" style={{ width: 80, height: 45 }}>
          {target.thumbnail ? (
            <img src={target.thumbnail} alt={target.name} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-white/20">
              {isImage ? <ImageIcon className="w-4 h-4" /> : <Film className="w-4 h-4" />}
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium text-white/85 truncate group-hover:text-white transition-colors">
            {target.name}
          </p>
          <p className="text-[10px] text-white/25 truncate mt-0.5" title={target.path}>{target.path}</p>
          {target.tags.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 mt-1.5">
              {visibleTags.map(tagName => (
                <span
                  key={tagName}
                  className="px-1.5 py-0.5 rounded bg-white/[0.07] text-[10px] text-white/50 truncate max-w-[140px]"
                  title={tagName}
                >
                  {tagName}
                </span>
              ))}
              {hiddenTagCount > 0 && (
                <span className="text-[10px] text-white/30">+{hiddenTagCount}</span>
              )}
            </div>
          )}
        </div>

        <ChevronRight className="w-3.5 h-3.5 shrink-0 self-center text-white/20 opacity-0 group-hover:opacity-100 transition-opacity" />
      </div>
    </MediaContextMenu>
  )
}

export function TagManagerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const {
    currentTab, rawVideos, videos, imageFoldersData, filteredImageFolders, availableTags,
    removeVideoTag, removeFolderTag, renameTagByName, deleteTagByName, selectVideo, setImageFolder,
    viewMode, setFeedWatchVideoId, autoTagRequest,
  } = useMediaStore()
  const navigate = useNavigate()
  const { ref: dialogRef, resizingRef, startResize, style: dialogStyle } = useDialogSize(
    'mediatube.tagManager.size',
    { width: 960, height: 640 },
  )

  const [selection, setSelection] = useState<Selection>(null)
  const [search, setSearch] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [renameInput, setRenameInput] = useState('')
  const [renameError, setRenameError] = useState('')
  const [busy, setBusy] = useState(false)
  // 嵌套的 AI 自动打标签弹窗（同一弹窗内打开，关闭后本弹窗保持打开）
  const [autoTagOpen, setAutoTagOpen] = useState(false)
  // 条目搜索 + 勾选（用于右键批量标注；不写入 store，关闭/切 Tab 即清空）
  const [itemQuery, setItemQuery] = useState('')
  const [itemSelection, setItemSelection] = useState<Set<string>>(new Set())

  const close = () => {
    if (resizingRef.current) return
    onClose()
  }
  const { backdropProps, dialogProps } = useBackdropDismiss(close)

  const activeTag = selection?.kind === 'tag' ? selection.name : null
  // 数据源随 Tab 切换：视频 = rawVideos，图片 = imageFoldersData（标签体系在 store 层已按类型隔离）
  const isImage = currentTab === 'images'
  const targetLabel = isImage ? '文件夹' : '视频'
  // AI 自动打标签的「当前筛选结果」范围：传当前 Tab 的筛选后列表（搜索/标签/排序等），
  // 让从标签管理打开的 AI 仍能选「当前筛选」，而不是恒为 0。
  const currentFilterPaths = (isImage ? filteredImageFolders : videos).map(item => item.path)

  // 统一条目列表：后续计数/筛选/渲染都只看 { path, name, thumbnail, tags }
  const targets = useMemo<TagTarget[]>(
    () => (isImage
      ? imageFoldersData.map(f => ({ path: f.path, name: f.name, thumbnail: f.thumbnail, tags: f.tags }))
      : rawVideos.map(v => ({ path: v.path, name: v.title, thumbnail: v.thumbnail ?? null, tags: v.tags, video: v }))),
    [isImage, rawVideos, imageFoldersData],
  )

  // 标签在当前数据源中的实时数量：移除某个条目上的标签后左侧计数立即同步，
  // 不必等下一次标签列表刷新（availableTags 只在打标签成功后刷新）
  const liveTagCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const t of targets) {
      for (const name of t.tags) counts.set(name, (counts.get(name) || 0) + 1)
    }
    return counts
  }, [targets])

  // 标签按条目数降序（数量相同按名称排序，保证稳定）。
  // 以本地数据实时计数为准：移除最后一个条目上的标签后该标签直接消失，不残留过期计数
  const sortedTags = useMemo(
    () => [...liveTagCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh')),
    [liveTagCounts],
  )

  // 当前查看的标签被删只剩 0 个条目时回到概览，避免右侧空白
  useEffect(() => {
    if (selection?.kind === 'tag' && !liveTagCounts.has(selection.name)) setSelection(null)
  }, [selection, liveTagCounts])
  const filteredTags = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? sortedTags.filter(t => t.name.toLowerCase().includes(q)) : sortedTags
  }, [sortedTags, search])

  const untaggedTargets = useMemo(() => targets.filter(t => t.tags.length === 0), [targets])
  const tagTargets = useMemo(
    () => (activeTag ? targets.filter(t => t.tags.includes(activeTag)) : []),
    [targets, activeTag],
  )

  // 条目搜索：名称 / 路径 / 标签（大小写不敏感 includes）；有输入时右栏切到搜索结果视图
  const trimmedItemQuery = itemQuery.trim()
  const showSearchResults = trimmedItemQuery.length > 0
  const itemSearchResults = useMemo(() => {
    const q = trimmedItemQuery.toLowerCase()
    if (!q) return [] as TagTarget[]
    return targets.filter(t =>
      t.name.toLowerCase().includes(q) ||
      t.path.toLowerCase().includes(q) ||
      t.tags.some(tag => tag.toLowerCase().includes(q))
    )
  }, [targets, trimmedItemQuery])

  // 搜索结果中「当前可见且已勾选」的条目：批量作用域/计数只算当前搜索结果里的，
  // 避免改了关键词后右键把不可见的旧勾选项一起带上。
  const selectedSearchPaths = useMemo(
    () => itemSearchResults.filter(t => itemSelection.has(t.path)).map(t => t.path),
    [itemSearchResults, itemSelection],
  )

  // 未标注 / 已标注列表里的多选作用域：只算当前视图内已勾选的条目
  const untaggedScopePaths = useMemo(
    () => untaggedTargets.filter(t => itemSelection.has(t.path)).map(t => t.path),
    [untaggedTargets, itemSelection],
  )
  const tagScopePaths = useMemo(
    () => tagTargets.filter(t => itemSelection.has(t.path)).map(t => t.path),
    [tagTargets, itemSelection],
  )

  // 切换左侧视图（某个标签 / 未标注）时清空多选，避免把不可见条目带进右键批量作用域
  useEffect(() => {
    setItemSelection(new Set())
  }, [activeTag, selection?.kind])

  // 打开弹窗 / 切换 Tab 时清空条目搜索与勾选（视频与文件夹的勾选互不串）
  useEffect(() => {
    if (!open) return
    setItemQuery('')
    setItemSelection(new Set())
  }, [open, currentTab])

  // 数据源变化（删除标签/条目等）后剔除已不存在的勾选项，避免批量范围带上隐形条目
  useEffect(() => {
    setItemSelection(prev => {
      if (prev.size === 0) return prev
      const valid = new Set(targets.map(t => t.path))
      let changed = false
      const next = new Set<string>()
      for (const p of prev) {
        if (valid.has(p)) next.add(p)
        else changed = true
      }
      return changed ? next : prev
    })
  }, [targets])

  // 打开时重置状态与焦点（重新打开时不要残留上次的嵌套 AI 弹窗）
  useEffect(() => {
    if (!open) return
    setSelection(null)
    setSearch('')
    setRenaming(false)
    setRenameInput('')
    setRenameError('')
    setBusy(false)
    setAutoTagOpen(false)
  }, [open])

  // 焦点交给本弹窗容器；嵌套 / 全局 AI 弹窗关闭后把焦点收回来
  useEffect(() => {
    if (!open || autoTagOpen || autoTagRequest) return
    const id = setTimeout(() => dialogRef.current?.focus(), 0)
    return () => clearTimeout(id)
  }, [open, autoTagOpen, autoTagRequest, dialogRef])

  // Esc：嵌套 AI（本弹窗内的或全局右键 AI）打开时交给它处理；重命名中先取消重命名；否则关闭
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // Radix 右键菜单/下拉自身处理 Esc 时会 preventDefault，此时只关菜单、不关弹窗
      if (e.defaultPrevented) return
      // 两层弹窗都监听 window Escape：AutoTagDialog 在后注册且负责关闭自身，
      // 这里必须跳过，否则按一次 Esc 会把标签管理一起关掉
      if (autoTagOpen || autoTagRequest) return
      e.stopPropagation()
      if (renaming) {
        setRenaming(false)
        setRenameInput('')
        setRenameError('')
        return
      }
      if (!resizingRef.current) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, renaming, autoTagOpen, autoTagRequest, onClose, resizingRef])

  // 左栏标签行的右键「重命名」：选中该标签并直接进入就地编辑
  // （若当前在搜索结果视图，先清空条目搜索，否则右栏不会渲染重命名输入框）
  const startRenameTag = (tagName: string) => {
    setItemQuery('')
    setSelection({ kind: 'tag', name: tagName })
    setRenaming(true)
    setRenameInput(tagName)
    setRenameError('')
  }

  const cancelRename = () => {
    setRenaming(false)
    setRenameInput('')
    setRenameError('')
  }

  const commitRename = async () => {
    if (!activeTag || busy) return
    const next = renameInput.trim()
    if (!next) {
      setRenameError('标签名不能为空')
      return
    }
    if (next === activeTag) {
      cancelRename()
      return
    }
    if (availableTags.some(t => t.name !== activeTag && t.name.toLowerCase() === next.toLowerCase())) {
      setRenameError('已存在同名标签（不区分大小写）')
      return
    }
    setBusy(true)
    setRenameError('')
    try {
      await renameTagByName(activeTag, next)
      setSelection({ kind: 'tag', name: next })
      cancelRename()
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : '重命名失败，请重试')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteTag = async (tagName: string) => {
    if (busy) return
    const count = targets.filter(t => t.tags.includes(tagName)).length
    if (!window.confirm(`确定删除标签「${tagName}」吗？\n将从 ${count} 个${targetLabel}上移除该标签，操作不可撤销。`)) return
    setBusy(true)
    try {
      await deleteTagByName(tagName)
      // 只有删的是当前正查看的标签时才回到概览（右键删其它标签不打断当前视图）
      if (activeTag === tagName) setSelection(null)
      cancelRename()
    } finally {
      setBusy(false)
    }
  }

  const openTarget = (target: TagTarget) => {
    if (isImage) {
      // 图片模式：进入该文件夹的图库
      setImageFolder(target.path)
      onClose()
      return
    }
    if (!target.video) return
    if (viewMode === 'feed') {
      // 推荐流（默认界面）：交给 FeedHome 打开新版全屏播放层，不跳旧版 /watch
      setFeedWatchVideoId(target.video.id)
      onClose()
      return
    }
    // 经典界面：保持原有跳转播放页
    selectVideo(target.video)
    navigate(`/watch/${target.video.id}`)
    onClose()
  }

  // 移除某个条目上的标签：视频 / 文件夹走各自的 store 方法（标签体系独立）
  const removeTargetTag = (target: TagTarget, tagName: string) => {
    if (isImage) void removeFolderTag(target.path, tagName)
    else void removeVideoTag(target.path, tagName)
  }

  // 搜索结果勾选：仅切换本地集合，不触发打开
  const toggleItemSelection = (path: string) => {
    setItemSelection(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  const selectAllSearchResults = () => setItemSelection(new Set(itemSearchResults.map(t => t.path)))
  const clearItemSelection = () => setItemSelection(new Set())

  if (!open) return null

  const showOverview = selection === null
  const showUntagged = selection?.kind === 'untagged'

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        {...backdropProps}
      >
      <div
        ref={dialogRef}
        style={dialogStyle}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="标签管理"
        className="relative min-w-[320px] min-h-[400px] max-w-[95vw] max-h-[95vh] flex flex-col bg-[#1e1f29] rounded-2xl border border-white/10 shadow-2xl outline-none"
        {...dialogProps}
      >
        {/* 头部（窗口被拖窄时自动换行，避免新增的 AI 按钮把关闭按钮挤出可视区） */}
        <div className="shrink-0 flex flex-wrap items-center gap-x-2.5 gap-y-2 px-5 py-4 border-b border-white/[0.06]">
          <div className="w-7 h-7 rounded-lg bg-sky-500/15 flex items-center justify-center shrink-0">
            <Tags className="w-4 h-4 text-sky-300" />
          </div>
          <h2 className="text-sm font-semibold flex-1 min-w-0">标签管理</h2>
          <span className="text-[10px] text-white/30 shrink-0">
            {sortedTags.length} 个标签 · {untaggedTargets.length} 个未标注
          </span>
          <button
            onClick={() => setAutoTagOpen(true)}
            className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 text-xs font-medium text-violet-200 transition-colors"
            title={`用 AI 为${isImage ? '图片文件夹' : '视频'}自动推荐标签`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI 自动打标签
          </button>
          <button
            onClick={close}
            className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/50 transition-colors shrink-0"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          {/* 左侧：标签列表 */}
          <aside className="w-[240px] shrink-0 border-r border-white/[0.06] flex flex-col min-h-0">
            <div className="shrink-0 p-3 border-b border-white/[0.06]">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-white/25 pointer-events-none" />
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="搜索标签"
                  spellCheck={false}
                  className="w-full bg-white/[0.06] rounded-lg pl-7 pr-2.5 py-1.5 text-xs outline-none border border-transparent focus:border-sky-500/40 placeholder:text-white/25"
                />
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2">
              {filteredTags.map(t => {
                const active = activeTag === t.name
                return (
                  // 标签行右键：重命名（就地编辑）/ 删除（带 confirm）；左键仍是选中查看
                  <ContextMenu key={t.name}>
                    <ContextMenuTrigger asChild>
                      <button
                        onClick={() => { setSelection({ kind: 'tag', name: t.name }); cancelRename() }}
                        className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                          active
                            ? 'bg-white/[0.09] text-white'
                            : 'text-white/55 hover:bg-white/[0.05] hover:text-white/85'
                        }`}
                      >
                        <Tag className={`w-3 h-3 shrink-0 ${active ? 'text-sky-300' : 'text-white/30'}`} />
                        <span className="flex-1 min-w-0 truncate text-xs">{t.name}</span>
                        <span className="shrink-0 text-[10px] tabular-nums text-white/30">{t.count}</span>
                      </button>
                    </ContextMenuTrigger>
                    {/* 弹窗本身是 z-[100] 的 portal，右键菜单需比它更高才不会被遮罩盖住 */}
                    <ContextMenuContent className="w-40 z-[130]">
                      <ContextMenuItem onSelect={() => startRenameTag(t.name)}>
                        <Pencil />
                        重命名
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                      <ContextMenuItem variant="destructive" onSelect={() => { void handleDeleteTag(t.name) }}>
                        <Trash2 />
                        删除标签
                      </ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                )
              })}

              {filteredTags.length === 0 && (
                <p className="px-2.5 py-3 text-[10px] text-white/25 leading-relaxed">
                  {sortedTags.length === 0 ? '还没有标签' : '没有匹配的标签'}
                </p>
              )}

              {/* 额外入口：未标注条目 */}
              <div className="mt-1.5 pt-1.5 border-t border-white/[0.06]">
                <button
                  onClick={() => { setSelection({ kind: 'untagged' }); cancelRename() }}
                  className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-left transition-colors ${
                    showUntagged
                      ? 'bg-white/[0.09] text-white'
                      : 'text-white/55 hover:bg-white/[0.05] hover:text-white/85'
                  }`}
                >
                  {isImage
                    ? <ImageIcon className={`w-3 h-3 shrink-0 ${showUntagged ? 'text-sky-300' : 'text-white/30'}`} />
                    : <Film className={`w-3 h-3 shrink-0 ${showUntagged ? 'text-sky-300' : 'text-white/30'}`} />}
                  <span className="flex-1 min-w-0 truncate text-xs">未标注{targetLabel}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-white/30">{untaggedTargets.length}</span>
                </button>
              </div>
            </div>
          </aside>

          {/* 右侧：主区 */}
          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            {/* 条目搜索：跨所有模式常驻在右栏顶部；有输入时进入搜索结果视图 */}
            <div className="shrink-0 px-4 py-2.5 border-b border-white/[0.06]">
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/25 pointer-events-none" />
                <input
                  value={itemQuery}
                  onChange={e => {
                    setItemQuery(e.target.value)
                    // 进入搜索结果视图时，正在就地编辑的标签重命名先取消，避免状态被藏起来
                    if (e.target.value.trim() && renaming) cancelRename()
                  }}
                  placeholder="搜索视频/文件夹（名称、路径或标签）"
                  spellCheck={false}
                  className="w-full bg-white/[0.06] rounded-lg pl-8 pr-8 py-1.5 text-xs outline-none border border-transparent focus:border-sky-500/40 placeholder:text-white/25"
                />
                {itemQuery && (
                  <button
                    onClick={() => setItemQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 rounded flex items-center justify-center text-white/30 hover:text-white/70 hover:bg-white/10 transition-colors"
                    title="清空搜索"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {showSearchResults ? (
              <>
                <div className="shrink-0 px-5 py-3 border-b border-white/[0.06]">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h3 className="text-sm font-semibold">搜索结果</h3>
                    <span className="text-[11px] text-white/40">{itemSearchResults.length} 项</span>
                    <div className="ml-auto flex items-center gap-1.5">
                      <button
                        onClick={selectAllSearchResults}
                        disabled={itemSearchResults.length === 0}
                        className="px-2.5 py-1 rounded-md text-[11px] bg-white/[0.06] hover:bg-white/[0.12] text-white/60 hover:text-white/85 transition-colors disabled:opacity-30"
                      >
                        全选
                      </button>
                      <button
                        onClick={clearItemSelection}
                        disabled={itemSelection.size === 0}
                        className="px-2.5 py-1 rounded-md text-[11px] bg-white/[0.06] hover:bg-white/[0.12] text-white/60 hover:text-white/85 transition-colors disabled:opacity-30"
                      >
                        全不选
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-white/30 mt-1.5">
                    {selectedSearchPaths.length > 0
                      ? `已选 ${selectedSearchPaths.length} 项 · 右键可批量标注`
                      : '勾选条目后可右键「打标签」批量标注'}
                  </p>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 space-y-1">
                  {itemSearchResults.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Search className="w-8 h-8 text-white/15 mb-3" />
                      <p className="text-xs text-white/40">没有匹配的{targetLabel}</p>
                      <p className="text-[10px] text-white/25 mt-1.5">可换关键词，支持名称、路径或标签搜索</p>
                    </div>
                  ) : (
                    itemSearchResults.map(t => (
                      <SearchResultRow
                        key={t.path}
                        target={t}
                        checked={itemSelection.has(t.path)}
                        isImage={isImage}
                        contextScope={selectedSearchPaths.includes(t.path) && selectedSearchPaths.length > 1 ? selectedSearchPaths : [t.path]}
                        onToggleChecked={() => toggleItemSelection(t.path)}
                        onOpen={() => openTarget(t)}
                      />
                    ))
                  )}
                </div>
              </>
            ) : showOverview ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center px-8">
                <div className="w-12 h-12 rounded-2xl bg-white/[0.04] flex items-center justify-center mb-4">
                  <Tags className="w-6 h-6 text-white/20" />
                </div>
                <p className="text-sm text-white/70">
                  共 <span className="text-white/90 font-medium tabular-nums">{sortedTags.length}</span> 个标签
                  <span className="mx-1.5 text-white/15">·</span>
                  <span className="text-white/90 font-medium tabular-nums">{targets.length}</span> 个{targetLabel}
                  <span className="mx-1.5 text-white/15">·</span>
                  <span className="text-white/90 font-medium tabular-nums">{untaggedTargets.length}</span> 个未标注
                </p>
                <p className="text-[11px] text-white/30 mt-2 leading-relaxed">
                  选择左侧标签查看对应{targetLabel}；可重命名 / 删除标签，或移除某个{targetLabel}上的标签
                </p>
                <p className="text-[10px] text-white/20 mt-1 leading-relaxed">
                  列表/搜索结果里 Ctrl/⌘+点击可多选，右键「打标签」批量标注
                </p>
                {sortedTags.length === 0 && (
                  <p className="text-[10px] text-white/20 mt-3 leading-relaxed max-w-sm">
                    {isImage
                      ? '还没有标签。右键文件夹卡片可用「打标签」批量加标签，或点右上角「AI 自动打标签」让模型推荐。'
                      : '还没有标签。右键视频卡片可用「打标签」批量加标签，或点右上角「AI 自动打标签」让模型推荐。'}
                  </p>
                )}
              </div>
            ) : showUntagged ? (
              <>
                <div className="shrink-0 px-5 py-4 border-b border-white/[0.06]">
                  <div className="flex items-baseline gap-2">
                    <h3 className="text-sm font-semibold">未标注{targetLabel}</h3>
                    <span className="text-[11px] text-white/40">{untaggedTargets.length} 个{targetLabel}</span>
                  </div>
                  <div className="mt-2 rounded-lg border border-sky-500/15 bg-sky-500/[0.05] px-3 py-2 text-[10px] text-white/40 leading-relaxed">
                    Ctrl/⌘+点击条目可多选，右键「打标签」批量标注；也可点右上角「AI 自动打标签」
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 space-y-1">
                  {untaggedTargets.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Check className="w-8 h-8 text-emerald-400/40 mb-3" />
                      <p className="text-xs text-white/40">所有{targetLabel}都已标注</p>
                    </div>
                  ) : (
                    untaggedTargets.map(t => (
                      <TagTargetRow
                        key={t.path}
                        target={t}
                        showTags={false}
                        isImage={isImage}
                        isSelected={itemSelection.has(t.path)}
                        contextScope={untaggedScopePaths.includes(t.path) && untaggedScopePaths.length > 1 ? untaggedScopePaths : [t.path]}
                        onOpen={() => openTarget(t)}
                        onToggleSelect={() => toggleItemSelection(t.path)}
                      />
                    ))
                  )}
                </div>
              </>
            ) : activeTag ? (
              <>
                <div className="shrink-0 px-5 py-4 border-b border-white/[0.06]">
                  <div className="flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      {renaming ? (
                        <div className="flex items-center gap-2">
                          <input
                            autoFocus
                            value={renameInput}
                            onChange={e => { setRenameInput(e.target.value); setRenameError('') }}
                            onKeyDown={e => {
                              if (e.key === 'Enter') { e.preventDefault(); void commitRename() }
                              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelRename() }
                            }}
                            spellCheck={false}
                            className="flex-1 min-w-0 bg-white/[0.06] rounded-lg px-2.5 py-1.5 text-xs outline-none border border-transparent focus:border-sky-500/40"
                          />
                          <button
                            onClick={() => void commitRename()}
                            disabled={busy}
                            className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-[11px] font-medium transition-colors disabled:opacity-40"
                          >
                            {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                            确定
                          </button>
                          <button
                            onClick={cancelRename}
                            disabled={busy}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] transition-colors disabled:opacity-40"
                          >
                            取消
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-baseline gap-2 min-w-0">
                            <h3 className="text-sm font-semibold truncate" title={activeTag}>{activeTag}</h3>
                            <span className="text-[11px] text-white/40 shrink-0">{tagTargets.length} 个{targetLabel}</span>
                          </div>
                          <p className="text-[10px] text-white/25 mt-1">Ctrl/⌘+点击多选，右键「打标签」批量标注</p>
                        </>
                      )}
                      {renameError && (
                        <p className="text-[10px] text-red-400 mt-1.5 leading-relaxed">{renameError}</p>
                      )}
                    </div>

                    {!renaming && (
                      <div className="shrink-0 flex items-center gap-1.5">
                        <button
                          onClick={() => startRenameTag(activeTag)}
                          disabled={busy}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-white/60 hover:text-white/85 transition-colors disabled:opacity-40"
                        >
                          <Pencil className="w-3 h-3" />
                          重命名
                        </button>
                        <button
                          onClick={() => void handleDeleteTag(activeTag)}
                          disabled={busy}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-[11px] text-red-300 transition-colors disabled:opacity-40"
                        >
                          {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                          删除标签
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3 space-y-1">
                  {tagTargets.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-16 text-center">
                      <Tag className="w-8 h-8 text-white/15 mb-3" />
                      <p className="text-xs text-white/40">该标签下还没有{targetLabel}</p>
                      <p className="text-[10px] text-white/25 mt-1.5">
                        {isImage
                          ? '可在文件夹卡片右键「打标签」添加该标签，或删除这个标签'
                          : '可在视频卡片右键「打标签」添加该标签，或删除这个标签'}
                      </p>
                    </div>
                  ) : (
                    tagTargets.map(t => (
                      <TagTargetRow
                        key={t.path}
                        target={t}
                        showTags
                        isImage={isImage}
                        isSelected={itemSelection.has(t.path)}
                        contextScope={tagScopePaths.includes(t.path) && tagScopePaths.length > 1 ? tagScopePaths : [t.path]}
                        onOpen={() => openTarget(t)}
                        onToggleSelect={() => toggleItemSelection(t.path)}
                        onRemoveTag={tagName => removeTargetTag(t, tagName)}
                      />
                    ))
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>

        {/* 右下角拖拽把手 */}
        <div
          onMouseDown={startResize}
          className="absolute bottom-0 right-0 w-7 h-7 flex items-end justify-end p-1.5 cursor-se-resize text-white/30 hover:text-white/50"
        >
          <Expand className="w-3.5 h-3.5" />
        </div>
      </div>
      </div>

      {/* 嵌套在标签管理之上的 AI 自动打标签：两者同为 portal + z-[100]，AutoTagDialog 后挂载到 body
          所以覆盖在上层；关闭它只收起这一层，标签管理保持打开，应用标签后列表由 store 实时派生自动刷新 */}
      <AutoTagDialog
        open={autoTagOpen}
        onClose={() => setAutoTagOpen(false)}
        currentFilterPaths={currentFilterPaths}
        kind={isImage ? 'image' : 'video'}
      />
    </>,
    document.body,
  )
}
