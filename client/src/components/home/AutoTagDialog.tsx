// AI 自动打标签弹窗：① 配置范围和候选标签 → ② 分批调用 LLM 分析 → ③ 审核建议并应用
// 同一套流程同时服务视频（video_files）与图片文件夹（image_folders），两套标签体系互相独立；
// 分析阶段每批 10 个目标（服务端单次上限 50），单批失败不中断其余批次，结束后可只重试失败项；
// 取消/关闭弹窗会 abort 在途请求，已完成的批次结果保留（标注「已取消」）。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Sparkles, X, Loader2, Check, Search, Plus, AlertTriangle, ArrowLeft, Film, RefreshCw, Tag, Expand,
} from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { useDialogSize } from '../../lib/useDialogSize'
import { useBackdropDismiss } from '../../lib/useBackdropDismiss'
import { fetchSettings, suggestAutoTags } from '../../api'
import type { AppSettings, BatchTagAssignment } from '../../api/types'

const BATCH_SIZE = 10

type Step = 'setup' | 'analyzing' | 'review' | 'done'
type Scope = 'selected' | 'filtered' | 'all'

// 统一的目标项：视频取标题/缩略图，图片取文件夹名/封面，后续逻辑不再区分类型
interface TargetItem {
  path: string
  name: string
  thumbnail: string | null
}

// 单个目标的审核结果（服务端 results 已按输入顺序对齐，这里按 path 存以便重试时合并）
interface RowResult {
  path: string
  tags: string[]
  reason: string
}

// 模块内专用：路径 → 去扩展名的文件名（缩略图缺失 / 库中暂时查不到目标时兜底展示）
function fileNameOf(path: string): string {
  const parts = path.split(/[\\/]/)
  const name = parts[parts.length - 1] || path
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(0, dot) : name
}

// 模块内专用：范围单选卡片（三处复用，提取避免三份重复 JSX）
function ScopeOption({
  active, disabled, title, count, desc, onClick,
}: {
  active: boolean
  disabled: boolean
  title: string
  count: number
  desc: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full text-left flex items-start gap-3 px-3.5 py-2.5 rounded-xl border transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
        active
          ? 'border-violet-500/40 bg-violet-500/[0.08]'
          : 'border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.06]'
      }`}
    >
      <span
        className={`mt-0.5 shrink-0 w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
          active ? 'border-violet-400' : 'border-white/25'
        }`}
      >
        {active && <span className="w-1.5 h-1.5 rounded-full bg-violet-400" />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">{title}</span>
          <span className="text-[11px] tabular-nums text-white/45">{count} 个</span>
        </span>
        <span className="block text-[10px] text-white/30 mt-0.5 leading-relaxed">{desc}</span>
      </span>
    </button>
  )
}

// 模块内专用：审核页单个目标行（缩略图 + 建议标签 + 补标签下拉）；视频与图片文件夹共用
function ReviewTargetRow({
  item, result, checked, candidateTags, onToggleChecked, onRemoveTag, onAddTag,
}: {
  item?: TargetItem
  result: RowResult
  checked: boolean
  candidateTags: string[]
  onToggleChecked: () => void
  onRemoveTag: (tag: string) => void
  onAddTag: (tag: string) => void
}) {
  const [adding, setAdding] = useState(false)
  const [keyword, setKeyword] = useState('')
  // 下拉浮层用 fixed 定位挂到 body，避免被结果列表的 overflow 裁剪；空间不足时向上展开
  const [dropPos, setDropPos] = useState<{ left: number; top: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // 点击下拉浮层以外的位置时收起；列表滚动/窗口尺寸变化也收起（浮层是 fixed 定位）
  useEffect(() => {
    if (!adding) return
    const onDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node) &&
        buttonRef.current && !buttonRef.current.contains(e.target as Node)) {
        setAdding(false)
      }
    }
    const onScroll = () => setAdding(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [adding])

  const toggleAdd = () => {
    if (adding) {
      setAdding(false)
      return
    }
    const rect = buttonRef.current?.getBoundingClientRect()
    if (rect) {
      const width = 208
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
      const top = window.innerHeight - rect.bottom < 220
        ? Math.max(8, rect.top - 212)
        : rect.bottom + 4
      setDropPos({ left, top })
    }
    setKeyword('')
    setAdding(true)
  }

  const q = keyword.trim().toLowerCase()
  const addable = candidateTags.filter(t => !result.tags.some(cur => cur.toLowerCase() === t.toLowerCase()))
  const visibleAddable = q ? addable.filter(t => t.toLowerCase().includes(q)) : addable
  const exactExists = result.tags.some(t => t.toLowerCase() === q) || addable.some(t => t.toLowerCase() === q)

  const addTag = (tag: string) => {
    const next = tag.trim()
    if (!next) return
    onAddTag(next)
    setKeyword('')
    setAdding(false)
  }

  const dropdown = adding && dropPos ? createPortal(
    <div
      ref={dropdownRef}
      style={{ position: 'fixed', left: dropPos.left, top: dropPos.top }}
      className="w-52 rounded-lg bg-[#24252f] border border-white/10 shadow-2xl z-[120] p-1"
    >
      <input
        autoFocus
        value={keyword}
        onChange={e => setKeyword(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            if (q) addTag(visibleAddable[0] || keyword)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setAdding(false)
          }
        }}
        placeholder="搜索或输入新标签，回车添加"
        className="w-full bg-white/[0.06] rounded-md px-2 py-1 text-[11px] outline-none border border-transparent focus:border-violet-500/40 placeholder:text-white/25"
      />
      <div className="max-h-40 overflow-y-auto custom-scrollbar-thin mt-1">
        {visibleAddable.map(tagName => (
          <button
            key={tagName}
            type="button"
            onClick={() => addTag(tagName)}
            className="w-full text-left px-2 py-1 rounded text-[11px] text-white/65 hover:bg-white/[0.08] hover:text-white transition-colors"
          >
            {tagName}
          </button>
        ))}
        {q && !exactExists && (
          <button
            type="button"
            onClick={() => addTag(keyword)}
            className="w-full text-left px-2 py-1 rounded text-[11px] text-violet-300 hover:bg-violet-500/10 transition-colors"
          >
            使用新标签「{keyword.trim()}」
          </button>
        )}
        {visibleAddable.length === 0 && !q && (
          <p className="px-2 py-1.5 text-[10px] text-white/25">没有可添加的候选标签</p>
        )}
      </div>
    </div>,
    document.body,
  ) : null

  return (
    <div
      className={`flex items-start gap-3 px-3 py-2.5 rounded-xl border transition-colors ${
        checked ? 'bg-white/[0.045] border-white/[0.08]' : 'bg-white/[0.02] border-transparent hover:bg-white/[0.035]'
      }`}
    >
      <button
        type="button"
        onClick={onToggleChecked}
        aria-pressed={checked}
        aria-label={checked ? '不应用该条目的建议' : '应用该条目的建议'}
        className={`mt-0.5 shrink-0 w-4 h-4 rounded-[4px] border flex items-center justify-center transition-colors ${
          checked ? 'bg-violet-600 border-violet-600 text-white' : 'border-white/25 text-transparent hover:border-white/50'
        }`}
      >
        <Check className="w-3 h-3" />
      </button>

      <div className="shrink-0 w-[104px] rounded-lg overflow-hidden bg-neutral-800" style={{ aspectRatio: '16/9' }}>
        {item?.thumbnail ? (
          <img src={item.thumbnail} alt={item.name} className="w-full h-full object-cover" loading="lazy" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-white/20">
            <Film className="w-4 h-4" />
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-xs font-medium text-white/85 truncate" title={result.path}>
          {item?.name || fileNameOf(result.path)}
        </p>
        <p className="text-[10px] text-white/25 truncate mt-0.5" title={result.path}>{result.path}</p>

        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
          {result.tags.map(tagName => (
            <span
              key={tagName}
              className="group/tag inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-violet-500/15 text-violet-200 text-[10px] border border-violet-500/20"
            >
              {tagName}
              <button
                type="button"
                onClick={() => onRemoveTag(tagName)}
                className="text-violet-300/50 hover:text-red-400 transition-colors"
                title={`移除建议标签「${tagName}」`}
              >
                <X className="w-2.5 h-2.5" />
              </button>
            </span>
          ))}
          {result.tags.length === 0 && (
            <span className="text-[10px] text-white/30">未识别，可手动补充</span>
          )}

          <div>
            <button
              ref={buttonRef}
              type="button"
              onClick={toggleAdd}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-[10px] text-white/45 hover:text-white/75 transition-colors"
            >
              <Plus className="w-2.5 h-2.5" />
              标签
            </button>
            {dropdown}
          </div>
        </div>

        {result.reason && (
          <p className="text-[10px] text-white/30 mt-1 leading-relaxed line-clamp-2">理由：{result.reason}</p>
        )}
      </div>
    </div>
  )
}

export function AutoTagDialog({
  open, onClose, currentFilterPaths, kind = 'video', initialScope,
}: {
  open: boolean
  onClose: () => void
  currentFilterPaths: string[]
  // 'video' = 视频文件；'image' = 图片文件夹（两套标签体系互相独立）
  kind?: 'video' | 'image'
  // 打开时优先使用的分析范围（右键 AI / 其它入口指定）；不传则按「已选 → 当前筛选 → 全部」自动选
  initialScope?: Scope
}) {
  const {
    rawVideos, imageFoldersData, selectedPaths: selectedVideoPaths, selectedFolderPaths,
    availableTags, addTagsToVideos, addTagsToFolders, setSettingsOpen: openSettings,
  } = useMediaStore()
  const { ref: dialogRef, resizingRef, startResize, style: dialogStyle } = useDialogSize(
    'mediatube.autotag.size',
    { width: 920, height: 640 },
  )

  const [step, setStep] = useState<Step>('setup')
  const [scope, setScope] = useState<Scope>('all')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [settingsLoading, setSettingsLoading] = useState(true)
  const [settingsError, setSettingsError] = useState('')
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set())
  const [tagSearch, setTagSearch] = useState('')
  const [allowNewTags, setAllowNewTags] = useState(false)

  // 分析/审核状态
  const [analyzedPaths, setAnalyzedPaths] = useState<string[]>([])
  const [results, setResults] = useState<Record<string, RowResult>>({})
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [onlyWithTags, setOnlyWithTags] = useState(true)
  const [aborted, setAborted] = useState(false)
  const [batchErrors, setBatchErrors] = useState<string[]>([])
  const [failedPaths, setFailedPaths] = useState<string[]>([])
  const [progress, setProgress] = useState({ done: 0, total: 0, current: '' })
  const [elapsed, setElapsed] = useState(0)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState('')
  const [applied, setApplied] = useState({ targets: 0, tags: 0 })

  const abortRef = useRef<AbortController | null>(null)
  const startedAtRef = useRef(0)
  // 候选标签是否已初始化（打开时标签可能还没加载完，加载完成后补做一次全选）
  const tagsInitRef = useRef(false)

  const isImage = kind === 'image'
  // 面向用户的单位称呼：视频 / 图片文件夹
  const targetLabel = isImage ? '图片文件夹' : '视频'

  // 统一目标项：后续范围计算/分析/审核都只看 { path, name, thumbnail }
  const targets = useMemo<TargetItem[]>(
    () => (isImage
      ? imageFoldersData.map(f => ({ path: f.path, name: f.name, thumbnail: f.thumbnail }))
      : rawVideos.map(v => ({ path: v.path, name: v.title, thumbnail: v.thumbnail ?? null }))),
    [isImage, rawVideos, imageFoldersData],
  )
  const targetByPath = useMemo(() => new Map(targets.map(t => [t.path, t])), [targets])
  // 已选集合按类型取：视频用 selectedPaths，图片用 selectedFolderPaths
  const selectedPathSet = isImage ? selectedFolderPaths : selectedVideoPaths
  const selectedTargetPaths = useMemo(
    () => targets.filter(t => selectedPathSet.has(t.path)).map(t => t.path),
    [targets, selectedPathSet],
  )
  const filteredPaths = useMemo(
    () => currentFilterPaths.filter(p => targetByPath.has(p)),
    [currentFilterPaths, targetByPath],
  )
  const allPaths = useMemo(() => targets.map(t => t.path), [targets])
  const scopePaths = scope === 'selected' ? selectedTargetPaths : scope === 'filtered' ? filteredPaths : allPaths
  // 路径 → 展示名（进度条 / 失败文案用；目标暂时不在列表时回退文件名）
  const nameOfPath = useCallback(
    (path: string) => targetByPath.get(path)?.name || fileNameOf(path),
    [targetByPath],
  )

  const llmConfigured = Boolean(
    settings?.llmBaseUrl?.trim() && settings?.llmModel?.trim() && settings?.llmApiKeySet,
  )

  const { backdropProps, dialogProps } = useBackdropDismiss(() => {
    if (resizingRef.current) return
    // 分析中关闭：先 abort 在途请求，避免继续消耗 token
    if (step === 'analyzing') abortRef.current?.abort()
    onClose()
  })

  const loadSettings = useCallback(() => {
    setSettingsLoading(true)
    setSettingsError('')
    fetchSettings()
      .then(s => {
        if (s) {
          setSettings(s)
        } else {
          setSettings(null)
          setSettingsError('读取设置失败，请检查后端服务是否正常运行')
        }
      })
      .finally(() => setSettingsLoading(false))
  }, [])

  // 打开时重置到配置步骤，并读取服务端 LLM 配置
  useEffect(() => {
    if (!open) return
    setStep('setup')
    setResults({})
    setChecked(new Set())
    setAnalyzedPaths([])
    setAborted(false)
    setBatchErrors([])
    setFailedPaths([])
    setApplyError('')
    setElapsed(0)
    setTagSearch('')
    setOnlyWithTags(true)
    setAllowNewTags(false)
    // 外部指定了范围（如右键 AI 的作用域）就直接用；否则按「已选 → 当前筛选 → 全部」自动选
    if (initialScope) {
      setScope(initialScope)
    } else {
      const selectedCount = targets.filter(t => selectedPathSet.has(t.path)).length
      setScope(selectedCount > 0 ? 'selected' : currentFilterPaths.length > 0 ? 'filtered' : 'all')
    }
    // 候选标签默认全选（标签列表在应用启动时已加载）
    setSelectedTags(new Set(availableTags.map(t => t.name)))
    tagsInitRef.current = availableTags.length > 0
    loadSettings()
    // 只在打开时初始化：目标列表 / availableTags 后续变化不应重置用户的选择
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 打开时标签还没加载完：等 availableTags 到达后补一次默认全选（只补一次，不覆盖用户操作）
  useEffect(() => {
    if (!open || tagsInitRef.current || availableTags.length === 0) return
    tagsInitRef.current = true
    setSelectedTags(new Set(availableTags.map(t => t.name)))
  }, [open, availableTags])

  // 分析中每秒刷新已用时
  useEffect(() => {
    if (step !== 'analyzing') return
    const id = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000))
    }, 500)
    return () => clearInterval(id)
  }, [step])

  // 打开时把焦点交给弹窗容器（Esc 由 window 监听处理；不抢输入框焦点）
  useEffect(() => {
    if (!open) return
    const id = setTimeout(() => dialogRef.current?.focus(), 0)
    return () => clearTimeout(id)
  }, [open, dialogRef])

  // Esc 关闭（分析中先 abort）；重命名输入等由内部 stopPropagation 自行处理
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      if (step === 'analyzing') abortRef.current?.abort()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, step, onClose])

  // 卸载时兜底 abort，防止组件销毁后仍有请求在飞
  useEffect(() => () => { abortRef.current?.abort() }, [])

  // 分批分析：单批失败收集错误继续后续批次；取消后保留已完成结果
  const runAnalysis = useCallback(async (paths: string[]) => {
    if (paths.length === 0) return
    const controller = new AbortController()
    abortRef.current = controller
    startedAtRef.current = Date.now()
    setStep('analyzing')
    setAborted(false)
    setBatchErrors([])
    setFailedPaths([])
    setApplyError('')
    setElapsed(0)
    setProgress({ done: 0, total: paths.length, current: '' })

    const candidateTags = [...selectedTags]
    const collected: Record<string, RowResult> = {}
    const failed: string[] = []
    const errors: string[] = []

    for (let i = 0; i < paths.length; i += BATCH_SIZE) {
      if (controller.signal.aborted) break
      const batch = paths.slice(i, i + BATCH_SIZE)
      setProgress({ done: i, total: paths.length, current: nameOfPath(batch[0]) })
      try {
        const res = await suggestAutoTags(kind, batch, candidateTags, allowNewTags, controller.signal)
        for (const r of res.results) collected[r.path] = { path: r.path, tags: r.tags, reason: r.reason || '' }
        // 服务端跳过的不合法路径（理论上不会出现，防御性处理）：进失败列表，可重试
        if (res.errors?.length) {
          for (const e of res.errors) {
            failed.push(e.path)
            errors.push(`${nameOfPath(e.path)}：${e.error}`)
          }
        }
      } catch (err) {
        if (controller.signal.aborted) break
        failed.push(...batch)
        errors.push(
          `第 ${Math.floor(i / BATCH_SIZE) + 1} 批（${batch.length} 个${targetLabel}）分析失败：${
            err instanceof Error ? err.message : '未知错误'
          }`,
        )
      }
      setProgress({ done: Math.min(i + batch.length, paths.length), total: paths.length, current: '' })
    }

    const attempted = Object.keys(collected).length + failed.length
    const wasAborted = controller.signal.aborted && attempted < paths.length
    abortRef.current = null

    setResults(prev => ({ ...prev, ...collected }))
    // 有建议的行默认勾选；重试/已勾选的行保持勾选
    setChecked(prev => {
      const next = new Set(prev)
      for (const [path, r] of Object.entries(collected)) {
        if (r.tags.length > 0) next.add(path)
      }
      return next
    })
    setBatchErrors(errors)
    setFailedPaths(failed)
    setAborted(wasAborted)
    setStep('review')
  }, [kind, selectedTags, allowNewTags, nameOfPath, targetLabel])

  // 审核页：按分析顺序展示有结果的行（未分析到的行不展示，避免全空占位）
  const rows = useMemo(
    () => analyzedPaths.map(p => results[p]).filter((r): r is RowResult => Boolean(r)),
    [analyzedPaths, results],
  )
  const rowsWithTags = useMemo(() => rows.filter(r => r.tags.length > 0), [rows])
  const visibleRows = onlyWithTags ? rowsWithTags : rows
  const checkedRows = useMemo(
    () => rows.filter(r => checked.has(r.path) && r.tags.length > 0),
    [rows, checked],
  )
  const applyTargetCount = checkedRows.length
  const applyTagCount = checkedRows.reduce((sum, r) => sum + r.tags.length, 0)
  const unrecognizedCount = rows.length - rowsWithTags.length
  const progressPercent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0

  // 候选标签搜索过滤（已选项不受搜索影响）
  const visibleCandidateTags = useMemo(() => {
    const q = tagSearch.trim().toLowerCase()
    return q ? availableTags.filter(t => t.name.toLowerCase().includes(q)) : availableTags
  }, [availableTags, tagSearch])

  const toggleCandidateTag = (name: string) => {
    setSelectedTags(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const handleStart = () => {
    if (!llmConfigured || scopePaths.length === 0) return
    setResults({})
    setChecked(new Set())
    setAnalyzedPaths(scopePaths)
    void runAnalysis(scopePaths)
  }

  const handleRetry = () => {
    if (failedPaths.length === 0) return
    void runAnalysis(failedPaths)
  }

  // 审核页：补选/移除建议标签（移除后无标签则取消勾选）
  const addSuggestedTag = (path: string, tagName: string) => {
    const name = tagName.trim()
    if (!name) return
    setResults(prev => {
      const cur = prev[path]
      if (!cur || cur.tags.some(t => t.toLowerCase() === name.toLowerCase())) return prev
      return { ...prev, [path]: { ...cur, tags: [...cur.tags, name] } }
    })
    setChecked(prev => new Set(prev).add(path))
  }

  const removeSuggestedTag = (path: string, tagName: string) => {
    const cur = results[path]
    if (!cur) return
    const tags = cur.tags.filter(t => t !== tagName)
    setResults(prev => ({ ...prev, [path]: { ...prev[path], tags } }))
    // 标签被删空后该行不再可应用，同步取消勾选
    if (tags.length === 0) {
      setChecked(prevChecked => {
        if (!prevChecked.has(path)) return prevChecked
        const next = new Set(prevChecked)
        next.delete(path)
        return next
      })
    }
  }

  const handleApply = async () => {
    if (applyTargetCount === 0 || applying) return
    setApplying(true)
    setApplyError('')
    try {
      const assignments: BatchTagAssignment[] = checkedRows.map(r => ({ path: r.path, tags: r.tags }))
      // 视频写 video_files、图片文件夹写 image_folders（两套标签互不影响）
      const applyTags = isImage ? addTagsToFolders : addTagsToVideos
      const ok = await applyTags(assignments)
      if (!ok) throw new Error('写入标签失败，请确认后端服务正常后重试')
      setApplied({ targets: applyTargetCount, tags: applyTagCount })
      setStep('done')
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : '应用标签失败，请重试')
    } finally {
      setApplying(false)
    }
  }

  if (!open) return null

  return createPortal(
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
        aria-label="AI 自动打标签"
        className="relative min-w-[320px] min-h-[400px] max-w-[95vw] max-h-[95vh] flex flex-col bg-[#1e1f29] rounded-2xl border border-white/10 shadow-2xl outline-none"
        {...dialogProps}
      >
        {/* 头部 */}
        <div className="shrink-0 flex items-center gap-2.5 px-5 py-4 border-b border-white/[0.06]">
          <div className="w-7 h-7 rounded-lg bg-violet-500/15 flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-violet-300" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-semibold">AI 自动打标签</h2>
            {step !== 'done' && (
              <p className="text-[10px] text-white/30 mt-0.5">
                {step === 'setup' ? '① 选择范围和候选标签' : step === 'analyzing' ? '② 模型分析中' : '③ 审核并应用建议'}
              </p>
            )}
          </div>
          <button
            onClick={() => {
              if (step === 'analyzing') abortRef.current?.abort()
              onClose()
            }}
            className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/50 transition-colors shrink-0"
            title="关闭"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* ============ 步骤 1：配置 / 范围 ============ */}
        {step === 'setup' && (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
              {/* LLM 配置状态 */}
              {settingsLoading ? (
                <div className="flex items-center gap-2 px-3.5 py-3 rounded-xl bg-white/[0.04] border border-white/[0.06] text-xs text-white/40">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  正在检测 LLM 配置…
                </div>
              ) : !llmConfigured ? (
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-4 flex items-start gap-3">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-medium text-amber-200">
                      {settingsError ? '无法读取 LLM 配置' : '尚未配置 LLM'}
                    </p>
                    <p className="text-[10px] text-white/40 mt-1 leading-relaxed">
                      {settingsError
                        ? '读取服务端设置失败，请确认后端服务正常运行后重新检测；若确实未配置，请前往设置填写。'
                        : 'AI 自动打标签需要调用 OpenAI 兼容接口。请在「设置 → AI 自动打标签」中填写 API 地址、模型和 API Key（Key 只保存在服务端，不会下发到浏览器）。'}
                    </p>
                    {settingsError && <p className="text-[10px] text-red-400 mt-1.5 leading-relaxed">{settingsError}</p>}
                    <div className="flex items-center gap-2 mt-2.5">
                      <button
                        onClick={() => { openSettings(true); onClose() }}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-medium transition-colors"
                      >
                        去设置
                      </button>
                      <button
                        onClick={loadSettings}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-white/55 text-[11px] font-medium transition-colors"
                      >
                        <RefreshCw className="w-3 h-3" />
                        重新检测
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                  <p className="text-[11px] text-white/45 min-w-0 truncate">
                    <span className="text-white/70">{settings?.llmModel}</span>
                    <span className="mx-1.5 text-white/20">·</span>
                    <span className="font-mono text-[10px]">{settings?.llmBaseUrl}</span>
                  </p>
                  <button
                    onClick={loadSettings}
                    className="ml-auto shrink-0 flex items-center gap-1 text-[10px] text-white/30 hover:text-white/65 transition-colors"
                    title="重新读取服务端配置"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    重新检测
                  </button>
                </div>
              )}

              {/* 分析范围 */}
              <section className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4">
                <div className="flex items-center justify-between mb-2.5">
                  <h3 className="text-xs font-semibold text-white/80">分析范围</h3>
                  <span className="text-[10px] text-white/25">库中共 {allPaths.length} 个{targetLabel}</span>
                </div>
                <div className="space-y-2">
                  <ScopeOption
                    active={scope === 'selected'}
                    disabled={selectedTargetPaths.length === 0}
                    title={`已选择的${targetLabel}`}
                    count={selectedTargetPaths.length}
                    desc={selectedTargetPaths.length > 0
                      ? (isImage ? '图库中多选/勾选的文件夹' : '网格中多选/勾选的视频')
                      : `尚未选择${targetLabel}`}
                    onClick={() => setScope('selected')}
                  />
                  <ScopeOption
                    active={scope === 'filtered'}
                    disabled={filteredPaths.length === 0}
                    title="当前筛选结果"
                    count={filteredPaths.length}
                    desc={isImage ? '搜索与标签过滤后的文件夹' : '搜索、标签与时长/大小过滤后的视频'}
                    onClick={() => setScope('filtered')}
                  />
                  <ScopeOption
                    active={scope === 'all'}
                    disabled={allPaths.length === 0}
                    title={`全部${targetLabel}`}
                    count={allPaths.length}
                    desc={`库中所有${targetLabel}（数量多时分析耗时较长）`}
                    onClick={() => setScope('all')}
                  />
                </div>
              </section>

              {/* 候选标签 */}
              <section className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-4">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-white/40" />
                    <h3 className="text-xs font-semibold text-white/80">候选标签</h3>
                    <span className="text-[10px] text-white/30">
                      已选 {selectedTags.size} / {availableTags.length}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => setSelectedTags(new Set(availableTags.map(t => t.name)))}
                      className="text-[10px] text-white/35 hover:text-white/70 transition-colors"
                    >
                      全选
                    </button>
                    <button
                      onClick={() => setSelectedTags(new Set())}
                      className="text-[10px] text-white/35 hover:text-white/70 transition-colors"
                    >
                      清空
                    </button>
                  </div>
                </div>

                {availableTags.length > 8 && (
                  <div className="relative mb-2">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-white/25 pointer-events-none" />
                    <input
                      value={tagSearch}
                      onChange={e => setTagSearch(e.target.value)}
                      placeholder="搜索标签"
                      spellCheck={false}
                      className="w-full bg-white/[0.06] rounded-lg pl-7 pr-2.5 py-1.5 text-[11px] outline-none border border-transparent focus:border-violet-500/40 placeholder:text-white/25"
                    />
                  </div>
                )}

                {availableTags.length === 0 ? (
                  <p className="text-[10px] text-white/30 leading-relaxed">
                    库里还没有标签。可开启下方「允许模型创建新标签」，让模型根据路径新建标签；也可以先回到{isImage ? '图库' : '网格'}手动打一些标签。
                  </p>
                ) : visibleCandidateTags.length === 0 ? (
                  <p className="text-[10px] text-white/25">没有匹配的标签</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto custom-scrollbar">
                    {visibleCandidateTags.map(t => {
                      const active = selectedTags.has(t.name)
                      return (
                        <button
                          key={t.name}
                          onClick={() => toggleCandidateTag(t.name)}
                          className={`px-2 py-1 rounded-md text-[11px] border transition-colors ${
                            active
                              ? 'bg-violet-500/20 text-violet-200 border-violet-500/30'
                              : 'bg-white/[0.05] text-white/40 border-transparent hover:bg-white/[0.1] hover:text-white/70'
                          }`}
                          title={active ? '点击取消选择' : '点击加入候选'}
                        >
                          {t.name}
                        </button>
                      )
                    })}
                  </div>
                )}

                {availableTags.length > 0 && selectedTags.size === 0 && !allowNewTags && (
                  <p className="text-[10px] text-amber-400/70 mt-2 leading-relaxed">
                    未选择任何候选标签，且未允许创建新标签：模型将没有可用标签。
                  </p>
                )}
              </section>

              {/* 允许新标签 */}
              <div className="flex items-center justify-between gap-3 px-1">
                <div className="min-w-0">
                  <p className="text-xs font-medium">允许模型创建新标签</p>
                  <p className="text-[10px] text-white/35 mt-0.5 leading-relaxed">
                    关闭时模型只能从勾选标签里选，分类更可控
                  </p>
                </div>
                <button
                  role="switch"
                  aria-checked={allowNewTags}
                  onClick={() => setAllowNewTags(v => !v)}
                  className={`shrink-0 w-9 h-5 rounded-full transition-colors relative ${
                    allowNewTags ? 'bg-violet-600' : 'bg-white/[0.15]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0 w-4 h-4 rounded-full bg-white transition-transform ${
                      allowNewTags ? 'translate-x-[18px]' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="shrink-0 px-5 py-3.5 border-t border-white/[0.06] flex items-center justify-between gap-3">
              <p className="text-[10px] text-white/30 min-w-0 leading-relaxed">
                {scopePaths.length === 0
                  ? `当前范围没有${targetLabel}`
                  : `将为 ${scopePaths.length} 个${targetLabel}分析标签`}
                {!llmConfigured && !settingsLoading && ' · 请先配置 LLM'}
              </p>
              <button
                onClick={handleStart}
                disabled={!llmConfigured || scopePaths.length === 0 || settingsLoading}
                className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium transition-colors disabled:opacity-40 disabled:hover:bg-violet-600"
              >
                <Sparkles className="w-3.5 h-3.5" />
                开始分析（{scopePaths.length} 个{targetLabel}）
              </button>
            </div>
          </>
        )}

        {/* ============ 步骤 2：分析中 ============ */}
        {step === 'analyzing' && (
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-10">
            <div className="w-full max-w-md">
              <div className="flex items-center gap-2 mb-3">
                <Loader2 className="w-4 h-4 animate-spin text-violet-300" />
                <p className="text-xs text-white/70">
                  正在分析 <span className="tabular-nums">{progress.done}</span>/
                  <span className="tabular-nums">{progress.total}</span>
                </p>
                <span className="ml-auto text-[10px] text-white/30 tabular-nums">
                  已用时 {elapsed >= 60 ? `${Math.floor(elapsed / 60)} 分 ${elapsed % 60} 秒` : `${elapsed} 秒`}
                </span>
              </div>

              <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-violet-500 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              <p className="text-[10px] text-white/30 mt-2 truncate">
                当前：{progress.current || '准备中…'}
              </p>
              {batchErrors.length > 0 && (
                <p className="text-[10px] text-amber-400/80 mt-1.5">
                  已有 {batchErrors.length} 个批次失败，结束后可只重试失败项
                </p>
              )}

              <div className="flex items-center justify-center mt-7">
                <button
                  onClick={() => abortRef.current?.abort()}
                  className="px-4 py-2 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium transition-colors"
                >
                  取消分析
                </button>
              </div>
              <p className="text-[10px] text-white/25 text-center mt-3 leading-relaxed">
                取消后保留已完成部分，可继续审核已得到的建议
              </p>
            </div>
          </div>
        )}

        {/* ============ 步骤 3：审核结果 ============ */}
        {step === 'review' && (
          <>
            <div className="shrink-0 px-5 pt-4 pb-2 space-y-2">
              <div className="flex items-center gap-2 flex-wrap text-[11px] text-white/45">
                <span>
                  共 <span className="text-white/80 font-medium tabular-nums">{rows.length}</span> 个{targetLabel}
                </span>
                <span className="text-white/15">·</span>
                <span>
                  <span className="text-emerald-400/90 font-medium tabular-nums">{rowsWithTags.length}</span> 个获得建议
                </span>
                <span className="text-white/15">·</span>
                <span>
                  <span className="text-white/60 font-medium tabular-nums">{unrecognizedCount}</span> 个未识别
                </span>
                {failedPaths.length > 0 && (
                  <>
                    <span className="text-white/15">·</span>
                    <span className="text-amber-400/80">{failedPaths.length} 个{targetLabel}分析失败</span>
                  </>
                )}
                <span className="ml-auto text-[10px] text-white/25">
                  已勾选 {applyTargetCount} 个
                </span>
              </div>

              {aborted && (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2 text-[11px] text-amber-200/80 leading-relaxed">
                  已取消，仅显示已完成部分的建议。可返回修改后重新分析。
                </div>
              )}

              {batchErrors.length > 0 && (
                <div className="rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] text-red-300">
                        {batchErrors.length} 个批次失败
                        {failedPaths.length > 0 && `（${failedPaths.length} 个${targetLabel}）`}
                      </p>
                      <ul className="mt-1 space-y-0.5">
                        {batchErrors.slice(0, 3).map((msg, i) => (
                          <li key={i} className="text-[10px] text-white/35 break-words">{msg}</li>
                        ))}
                        {batchErrors.length > 3 && (
                          <li className="text-[10px] text-white/25">…（共 {batchErrors.length} 条）</li>
                        )}
                      </ul>
                    </div>
                    <button
                      onClick={handleRetry}
                      disabled={failedPaths.length === 0}
                      className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.14] text-[10px] font-medium transition-colors disabled:opacity-40"
                    >
                      <RefreshCw className="w-3 h-3" />
                      重试失败项
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 控制条 */}
            <div className="shrink-0 px-5 py-2 border-y border-white/[0.06] flex items-center gap-2 flex-wrap">
              <button
                onClick={() => setChecked(new Set(rowsWithTags.map(r => r.path)))}
                disabled={rowsWithTags.length === 0}
                className="px-2.5 py-1 rounded-md text-[11px] bg-white/[0.06] hover:bg-white/[0.12] text-white/60 hover:text-white/85 transition-colors disabled:opacity-30"
              >
                全选
              </button>
              <button
                onClick={() => setChecked(new Set())}
                disabled={applyTargetCount === 0}
                className="px-2.5 py-1 rounded-md text-[11px] bg-white/[0.06] hover:bg-white/[0.12] text-white/60 hover:text-white/85 transition-colors disabled:opacity-30"
              >
                全不选
              </button>
              <div className="ml-auto flex items-center gap-2">
                <span className="text-[10px] text-white/25">只看有建议的</span>
                <button
                  role="switch"
                  aria-checked={onlyWithTags}
                  onClick={() => setOnlyWithTags(v => !v)}
                  className={`shrink-0 w-8 h-4 rounded-full transition-colors relative ${
                    onlyWithTags ? 'bg-violet-600' : 'bg-white/[0.15]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0 w-3 h-3 rounded-full bg-white transition-transform ${
                      onlyWithTags ? 'translate-x-[16px]' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* 结果列表 */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-4 py-3 space-y-1.5">
              {rows.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <Sparkles className="w-8 h-8 text-white/15 mb-3" />
                  <p className="text-xs text-white/40">本次没有可审核的分析结果</p>
                  <p className="text-[10px] text-white/25 mt-1.5">可返回修改重新分析，或检查 LLM 配置后重试</p>
                </div>
              ) : visibleRows.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <p className="text-xs text-white/40">没有{targetLabel}获得标签建议</p>
                  <p className="text-[10px] text-white/25 mt-1.5">
                    可关闭「只看有建议的」查看全部结果，或返回修改候选标签后重新分析
                  </p>
                </div>
              ) : (
                visibleRows.map(r => (
                  <ReviewTargetRow
                    key={r.path}
                    item={targetByPath.get(r.path)}
                    result={r}
                    checked={checked.has(r.path)}
                    candidateTags={availableTags.map(t => t.name)}
                    onToggleChecked={() => {
                      setChecked(prev => {
                        const next = new Set(prev)
                        if (next.has(r.path)) next.delete(r.path)
                        else next.add(r.path)
                        return next
                      })
                    }}
                    onRemoveTag={tagName => removeSuggestedTag(r.path, tagName)}
                    onAddTag={tagName => addSuggestedTag(r.path, tagName)}
                  />
                ))
              )}
            </div>

            {/* 底部操作 */}
            <div className="shrink-0 px-5 py-3.5 border-t border-white/[0.06]">
              {applyError && (
                <p className="text-[10px] text-red-400 mb-2 leading-relaxed">{applyError}</p>
              )}
              <div className="flex items-center justify-between gap-3">
                <button
                  onClick={() => { setApplyError(''); setStep('setup') }}
                  disabled={applying}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-white/65 transition-colors disabled:opacity-40"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  返回修改
                </button>
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    onClick={handleApply}
                    disabled={applyTargetCount === 0 || applying}
                    className="shrink-0 flex items-center gap-1.5 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-medium transition-colors disabled:opacity-40 disabled:hover:bg-violet-600"
                  >
                    {applying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    应用标签（{applyTargetCount} 个{targetLabel} · {applyTagCount} 个标签）
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        {/* ============ 完成态 ============ */}
        {step === 'done' && (
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-6 text-center">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 flex items-center justify-center mb-4">
              <Check className="w-7 h-7 text-emerald-400" />
            </div>
            <p className="text-sm font-medium text-white/85">
              已为 {applied.targets} 个{targetLabel}添加 {applied.tags} 个标签
            </p>
            <p className="text-[11px] text-white/35 mt-2 leading-relaxed">
              标签已写入数据库，可在{isImage ? '图库文件夹卡片' : '视频卡片'}或「标签管理」中查看和调整
            </p>
            <button
              onClick={onClose}
              className="mt-6 px-5 py-2 rounded-lg bg-white/[0.1] hover:bg-white/[0.16] text-xs font-medium transition-colors"
            >
              完成
            </button>
          </div>
        )}

        {/* 右下角拖拽把手 */}
        <div
          onMouseDown={startResize}
          className="absolute bottom-0 right-0 w-7 h-7 flex items-end justify-end p-1.5 cursor-se-resize text-white/30 hover:text-white/50"
        >
          <Expand className="w-3.5 h-3.5" />
        </div>
      </div>
    </div>,
    document.body,
  )
}
