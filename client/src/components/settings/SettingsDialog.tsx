// 设置面板：左侧分类导航 + 右侧内容区（桌面级设置界面）。
// 界面/播放偏好写 localStorage（useFeedConfig），服务端配置走 /api/settings 持久化；
// 扫描路径来自启动时读取的 .env 的 MEDIA_PATHS，只读展示（改了要重启后端）。
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  X, Check, Loader2, Trash2, FolderOpen, Expand,
  Settings2, SlidersHorizontal, Monitor, PlayCircle, ScanLine,
  HardDriveDownload, Sparkles, Tags, RefreshCw, Clapperboard, AlertTriangle,
} from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { useDialogSize } from '../../lib/useDialogSize'
import { useBackdropDismiss } from '../../lib/useBackdropDismiss'
import {
  fetchSettings, updateSettings, clearTranscodeCache, showInExplorer, testLlmConnection,
  fetchJavStatus, triggerJavScan, retryJavFailed,
} from '../../api'
import { CategoryDialog } from '../feed/CategoryDialog'
import type { AppSettings, JavStatus, LlmTestResult } from '../../api/types'

// 字节 → 可读文本（缓存占用展示）
function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB'
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

// 输入框统一外观（设置面板内多处复用）
const INPUT_CLS =
  'w-full bg-black/25 rounded-lg px-3 py-2 text-xs font-mono outline-none border border-white/[0.08] ' +
  'focus:border-red-500/50 focus:ring-2 focus:ring-red-500/10 placeholder:text-white/25 ' +
  'disabled:opacity-40 transition-colors'

// 次级按钮 / 主按钮外观
const BTN_SECONDARY =
  'shrink-0 inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-white/[0.07] border border-white/[0.07] ' +
  'hover:bg-white/[0.13] text-xs font-medium text-white/85 transition-colors disabled:opacity-40 disabled:pointer-events-none'
const BTN_PRIMARY =
  'shrink-0 inline-flex items-center gap-1.5 px-3.5 h-8 rounded-lg bg-red-600 hover:bg-red-500 ' +
  'text-xs font-medium text-white transition-colors disabled:opacity-40 disabled:pointer-events-none'

// 开关
function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`shrink-0 w-10 h-6 rounded-full transition-colors relative disabled:opacity-40 ${
        checked ? 'bg-red-500' : 'bg-white/[0.15]'
      }`}
    >
      <span
        className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}

// 分组卡片：标题 + 说明 + 内容
function SectionCard({ icon, title, description, aside, children }: {
  icon: React.ReactNode
  title: string
  description?: string
  aside?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="rounded-xl border border-white/[0.07] bg-white/[0.025] overflow-hidden">
      <div className="px-5 pt-4 pb-3 border-b border-white/[0.05]">
        <div className="flex items-center gap-2 text-white/85">
          <span className="text-white/45">{icon}</span>
          <h3 className="text-[13px] font-semibold">{title}</h3>
          {aside && <span className="ml-auto shrink-0">{aside}</span>}
        </div>
        {description && <p className="text-[11px] text-white/35 mt-1 leading-relaxed">{description}</p>}
      </div>
      <div className="px-5 py-4 space-y-4">{children}</div>
    </section>
  )
}

// 左文右控件的设置行
function SettingRow({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <p className="text-xs font-medium text-white/85">{title}</p>
        {hint && <p className="text-[11px] text-white/35 mt-0.5 leading-relaxed">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

// 标签式输入字段
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium text-white/85 mb-1.5">{label}</p>
      {children}
      {hint && <p className="text-[10px] text-white/25 mt-1.5 leading-relaxed">{hint}</p>}
    </div>
  )
}

// JAV 页统计小方块（数量 + 说明）
function JavStat({ label, value, tone }: { label: string; value: string | number; tone?: 'ok' | 'warn' | 'bad' }) {
  const toneCls =
    tone === 'ok' ? 'text-emerald-300'
      : tone === 'warn' ? 'text-amber-300'
        : tone === 'bad' ? 'text-red-300'
          : 'text-white/85'
  return (
    <div className="rounded-lg border border-white/[0.06] bg-black/20 px-3 py-2">
      <p className={`text-sm font-semibold tabular-nums ${toneCls}`}>{value}</p>
      <p className="text-[10px] text-white/35 mt-0.5">{label}</p>
    </div>
  )
}

// 盘符根目录（如 D:）在界面上补个反斜杠，避免看起来像半截路径
const displayPath = (p: string) => (/^[a-zA-Z]:$/.test(p) ? p + '\\' : p)

const NAV_ITEMS = [
  { id: 'general', label: '通用', icon: SlidersHorizontal },
  { id: 'playback', label: '播放与解码', icon: PlayCircle },
  { id: 'library', label: '扫描与媒体库', icon: ScanLine },
  { id: 'cache', label: '转码缓存', icon: HardDriveDownload },
  { id: 'ai', label: 'AI 自动打标签', icon: Sparkles },
  { id: 'jav', label: 'JAV 元数据', icon: Clapperboard },
] as const

type SettingsTab = typeof NAV_ITEMS[number]['id']

const TAB_META: Record<SettingsTab, { title: string; description: string }> = {
  general: { title: '通用', description: '界面模式与推荐流类别的默认行为。' },
  playback: { title: '播放与解码', description: '自动播放、播放进度与浏览器不能直解的视频如何处理。' },
  library: { title: '扫描与媒体库', description: '媒体库索引哪些目录，以及手动同步磁盘。' },
  cache: { title: '转码缓存', description: '浏览器不能直解的视频转码后落盘，避免每次重播都重新转码。' },
  ai: { title: 'AI 自动打标签', description: '配置 OpenAI 兼容接口，按视频路径自动推荐标签。' },
  jav: { title: 'JAV 元数据', description: '从文件名识别番号，后台限速抓取封面、演员、厂商等信息并自动追加标签。' },
}

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { viewMode, setViewMode, feedAutoDecode, setFeedAutoDecode, scanning, triggerScan } = useMediaStore()
  // 新版布局默认尺寸更大（storage key 升到 v2，避免沿用旧版偏小的记忆尺寸）
  const { ref: dialogRef, resizingRef, startResize, style: dialogStyle } = useDialogSize(
    'mediatube.settings.size.v2',
    { width: 920, height: 700 },
    { minWidth: 640, minHeight: 520 },
  )
  const { backdropProps, dialogProps } = useBackdropDismiss(() => {
    if (resizingRef.current) return
    onClose()
  })
  const [tab, setTab] = useState<SettingsTab>('general')
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [dirInput, setDirInput] = useState('')
  const [saving, setSaving] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [dirError, setDirError] = useState('')
  const [savedTick, setSavedTick] = useState(false)
  const [categoryOpen, setCategoryOpen] = useState(false)
  // LLM 配置：Key 输入框始终从空开始（服务端只会返回「是否已配置」，不下发明文）
  const [llmBaseUrl, setLlmBaseUrl] = useState('')
  const [llmModel, setLlmModel] = useState('')
  const [llmKey, setLlmKey] = useState('')
  const [llmSaving, setLlmSaving] = useState(false)
  const [llmTesting, setLlmTesting] = useState(false)
  const [llmLoading, setLlmLoading] = useState(false)
  const [llmError, setLlmError] = useState('')
  const [llmSavedTick, setLlmSavedTick] = useState(false)
  const [llmTest, setLlmTest] = useState<LlmTestResult | null>(null)
  // JAV 元数据：队列状态 / 手动操作 / 抓取间隔输入（状态只在打开设置面板且停在 JAV 页时轮询）
  const [javStatus, setJavStatus] = useState<JavStatus | null>(null)
  const [javAction, setJavAction] = useState<'scan' | 'retry' | null>(null)
  const [javError, setJavError] = useState('')
  const [javMessage, setJavMessage] = useState('')
  const [javIntervalInput, setJavIntervalInput] = useState('5')

  // JAV 队列状态：后端不可用时 javStatus 为 null，界面显示读取失败提示
  const refreshJavStatus = useCallback(() => {
    fetchJavStatus().then(s => {
      if (s) {
        setJavStatus(s)
        setJavError('')
      } else {
        setJavError('读取 JAV 状态失败，请检查后端服务是否正常运行')
      }
    })
  }, [])

  // 打开时加载服务端设置
  useEffect(() => {
    if (!open) return
    setDirError('')
    setLlmError('')
    setLlmTest(null)
    setLlmKey('')
    setLlmLoading(true)
    fetchSettings().then(s => {
      if (s) {
        setSettings(s)
        setDirInput(s.transcodeCacheDir)
        setLlmBaseUrl(s.llmBaseUrl)
        setLlmModel(s.llmModel)
        setJavIntervalInput(String(s.javScrapeInterval ?? 5))
      } else {
        setLlmError('读取设置失败，请检查后端服务是否正常运行')
      }
    }).finally(() => setLlmLoading(false))
  }, [open])

  // 打开且停在 JAV 页时每 2 秒刷新队列状态；离开页面 / 关闭弹窗立即清理定时器
  useEffect(() => {
    if (!open || tab !== 'jav') return
    refreshJavStatus()
    const timer = window.setInterval(refreshJavStatus, 2000)
    return () => window.clearInterval(timer)
  }, [open, tab, refreshJavStatus])

  if (!open) return null

  // 保存转码缓存设置（开关 / 目录共用）；失败时把服务端校验信息展示出来
  const save = async (patch: Parameters<typeof updateSettings>[0]) => {
    setSaving(true)
    setDirError('')
    try {
      const next = await updateSettings(patch)
      setSettings(next)
      setDirInput(next.transcodeCacheDir)
      setJavIntervalInput(String(next.javScrapeInterval ?? 5))
      setSavedTick(true)
      setTimeout(() => setSavedTick(false), 1500)
    } catch (err) {
      setDirError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  const saveDir = () => {
    const dir = dirInput.trim()
    if (dir === (settings?.transcodeCacheDir ?? '')) return
    save({ transcodeCacheDir: dir })
  }

  // 立即识别并排队 / 重试失败：操作后刷新状态（具体数量看状态区）
  const runJavAction = async (action: 'scan' | 'retry') => {
    if (javAction) return
    setJavAction(action)
    setJavError('')
    setJavMessage('')
    try {
      let result: { success: boolean; retried?: number; status?: JavStatus } | null
      if (action === 'scan') result = await triggerJavScan()
      else result = await retryJavFailed()
      if (!result) throw new Error('请求失败，请确认后端服务正常运行')
      if (result.status) setJavStatus(result.status)
      setJavMessage(
        action === 'scan'
          ? '已触发识别并排队，后台会按间隔逐个抓取'
          : `已重新排队 ${result.retried ?? 0} 个失败番号`,
      )
      refreshJavStatus()
    } catch (err) {
      setJavError(err instanceof Error ? err.message : '操作失败')
    } finally {
      setJavAction(null)
    }
  }

  // 保存抓取间隔：2-60 秒，非法值回退到边界（与后端校验保持一致）
  const saveJavInterval = () => {
    if (!settings) return
    const raw = Number(javIntervalInput)
    const interval = Number.isFinite(raw) ? Math.min(60, Math.max(2, Math.round(raw))) : 5
    setJavIntervalInput(String(interval))
    if (interval !== settings.javScrapeInterval) save({ javScrapeInterval: interval })
  }

  const handleClearCache = async () => {
    if (!window.confirm('确定清空所有转码缓存吗？下次播放需要重新转码。')) return
    setClearing(true)
    const result = await clearTranscodeCache()
    setClearing(false)
    if (result) setSettings((prev: AppSettings | null) => prev ? { ...prev, cache: result.cache } : prev)
  }

  // 保存 LLM 配置：Key 输入为空时省略字段（服务端保持原 Key），非空才更新
  const saveLlm = async () => {
    if (!settings || llmSaving) return
    setLlmSaving(true)
    setLlmError('')
    setLlmTest(null)
    const key = llmKey.trim()
    try {
      const next = await updateSettings({
        llmBaseUrl: llmBaseUrl.trim(),
        llmModel: llmModel.trim(),
        ...(key ? { llmApiKey: key } : {}),
      })
      setSettings(next)
      setLlmBaseUrl(next.llmBaseUrl)
      setLlmModel(next.llmModel)
      setLlmKey('')
      setLlmSavedTick(true)
      setTimeout(() => setLlmSavedTick(false), 1500)
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setLlmSaving(false)
    }
  }

  // 测试连接用服务端已保存的配置（未保存的输入不会生效）
  const handleTestLlm = async () => {
    setLlmTesting(true)
    setLlmError('')
    setLlmTest(null)
    const result = await testLlmConnection()
    setLlmTest(result)
    setLlmTesting(false)
  }

  const handleClearLlmKey = async () => {
    if (!window.confirm('确定清除已保存的 API Key 吗？清除后 AI 自动打标签将不可用，直到重新填写。')) return
    setLlmSaving(true)
    setLlmError('')
    setLlmTest(null)
    try {
      const next = await updateSettings({ llmApiKey: '' })
      setSettings(next)
      setLlmKey('')
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : '清除 Key 失败')
    } finally {
      setLlmSaving(false)
    }
  }

  const mediaPaths = settings?.mediaPaths ?? []

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6"
      {...backdropProps}
    >
      <div
        ref={dialogRef}
        style={dialogStyle}
        className="relative min-w-[640px] min-h-[520px] max-w-[95vw] max-h-[92vh] flex flex-col bg-[#1a1b23] rounded-2xl border border-white/10 shadow-[0_32px_80px_-12px_rgba(0,0,0,0.85)] overflow-hidden"
        {...dialogProps}
      >
        {/* 标题栏 */}
        <header className="flex items-center gap-3 px-6 h-[68px] shrink-0 border-b border-white/[0.06] bg-[#1e1f29]">
          <div className="w-9 h-9 shrink-0 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-center">
            <Settings2 className="w-[18px] h-[18px] text-red-400" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-tight">设置</h2>
            <p className="text-[11px] text-white/35 leading-tight mt-0.5 truncate">
              界面偏好、播放行为、扫描范围、转码缓存与 AI 配置
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭设置"
            className="ml-auto shrink-0 w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-white/45 hover:text-white/80 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="flex-1 flex min-h-0">
          {/* 左侧分类导航 */}
          <nav className="w-[188px] shrink-0 border-r border-white/[0.06] bg-[#16171e] py-3 px-2 flex flex-col">
            <div className="space-y-0.5">
              {NAV_ITEMS.map(item => {
                const Icon = item.icon
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    onClick={() => setTab(item.id)}
                    className={`relative w-full flex items-center gap-2.5 px-3 h-9 rounded-lg text-left text-[12.5px] font-medium transition-colors ${
                      active ? 'bg-white/[0.07] text-white' : 'text-white/45 hover:text-white/75 hover:bg-white/[0.04]'
                    }`}
                  >
                    {active && <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-full bg-red-500" />}
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-red-400' : 'text-white/35'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                )
              })}
            </div>
            <div className="mt-auto px-3 pt-4 border-t border-white/[0.05]">
              <p className="text-[10px] leading-relaxed text-white/25">
                保存后立即生效（扫描路径除外，需重启后端）
              </p>
            </div>
          </nav>

          {/* 右侧内容区 */}
          <main className="flex-1 min-w-0 overflow-y-auto custom-scrollbar px-7 py-6">
            <div className="mb-4">
              <h3 className="text-sm font-semibold">{TAB_META[tab].title}</h3>
              <p className="text-[11px] text-white/35 mt-1 leading-relaxed">{TAB_META[tab].description}</p>
            </div>

            <div className="space-y-4">
              {tab === 'general' && (
                <>
                  <SectionCard icon={<Monitor className="w-4 h-4" />} title="界面" description="决定打开应用时使用哪套界面。">
                    <SettingRow
                      title="默认界面模式"
                      hint="推荐流为默认界面（后续功能只在推荐流维护）；经典界面仅兼容保留"
                    >
                      <div className="flex items-center bg-black/25 rounded-lg p-0.5 border border-white/[0.06]">
                        {([['classic', '经典'], ['feed', '推荐流']] as const).map(([mode, label]) => (
                          <button
                            key={mode}
                            onClick={() => setViewMode(mode)}
                            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                              viewMode === mode ? 'bg-red-600 text-white shadow' : 'text-white/45 hover:text-white/75'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </SettingRow>
                  </SectionCard>

                  <SectionCard icon={<Tags className="w-4 h-4" />} title="推荐流类别" description="增删改类别，并按视频标签绑定每个类别展示的内容。">
                    <SettingRow title="类别管理" hint="类别只影响推荐流的分类栏，不会修改视频本身的标签">
                      <button onClick={() => setCategoryOpen(true)} className={BTN_SECONDARY}>
                        <Tags className="w-3.5 h-3.5" />
                        管理类别
                      </button>
                    </SettingRow>
                  </SectionCard>
                </>
              )}

              {tab === 'playback' && (
                <>
                  <SectionCard icon={<PlayCircle className="w-4 h-4" />} title="自动播放" description="控制推荐流主推位与网格卡片的预览行为。">
                    <SettingRow
                      title="自动播放视频"
                      hint="推荐流主推位自动播放、网格卡片悬停预览；关闭后只显示封面，更省带宽。该偏好保存在本机浏览器"
                    >
                      <Switch checked={feedAutoDecode} onChange={setFeedAutoDecode} />
                    </SettingRow>
                  </SectionCard>

                  <SectionCard icon={<SlidersHorizontal className="w-4 h-4" />} title="播放行为" description="这些设置保存在服务端，换浏览器也一致。">
                    <SettingRow title="记住播放进度" hint="每个视频自动保存看到哪，下次打开从该位置继续播放">
                      <Switch
                        checked={settings?.savePlaybackProgress ?? true}
                        disabled={!settings || saving}
                        onChange={v => save({ savePlaybackProgress: v })}
                      />
                    </SettingRow>
                    <SettingRow title="自动转码" hint="浏览器不能直解的视频自动实时转码；关闭时提示用系统默认播放器打开">
                      <Switch
                        checked={settings?.autoTranscode ?? false}
                        disabled={!settings || saving}
                        onChange={v => save({ autoTranscode: v })}
                      />
                    </SettingRow>
                  </SectionCard>
                </>
              )}

              {tab === 'library' && (
                <>
                  <SectionCard
                    icon={<ScanLine className="w-4 h-4" />}
                    title="扫描路径"
                    description="媒体库索引的根目录。配置在项目根目录 .env 的 MEDIA_PATHS（分号分隔的绝对路径），修改后需重启后端才生效。"
                    aside={
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.06] text-[10px] font-medium text-white/45">
                        只读 · 共 {mediaPaths.length} 个
                      </span>
                    }
                  >
                    {!settings ? (
                      <p className="text-[11px] text-white/30">正在读取服务端配置…</p>
                    ) : mediaPaths.length === 0 ? (
                      <p className="text-[11px] text-white/30">尚未配置扫描路径（MEDIA_PATHS 为空），媒体库不会索引任何文件。</p>
                    ) : (
                      <ul className="space-y-1.5">
                        {mediaPaths.map(p => (
                          <li
                            key={p}
                            className="group flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-black/20 px-3 py-2"
                          >
                            <FolderOpen className="w-3.5 h-3.5 shrink-0 text-white/30" />
                            <code className="flex-1 min-w-0 truncate text-[11.5px] text-white/75" title={p}>{displayPath(p)}</code>
                            <button
                              onClick={() => showInExplorer(p, true)}
                              className="shrink-0 text-[10px] text-white/30 hover:text-white/80 transition-colors"
                            >
                              打开
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="text-[10px] text-white/25 leading-relaxed">
                      写入盘符根目录（如 <code className="font-mono">D:\</code>）会递归索引整块磁盘，包括下载目录里无关的媒体文件。
                    </p>
                  </SectionCard>

                  <SectionCard icon={<RefreshCw className="w-4 h-4" />} title="同步磁盘" description="把磁盘上的变化同步进数据库：新文件入库，已删除的文件移出媒体库。">
                    <SettingRow title="立即扫描" hint={`扫描范围：上方列出的 ${mediaPaths.length} 个根目录`}>
                      <button onClick={() => triggerScan()} disabled={scanning} className={BTN_SECONDARY}>
                        {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                        {scanning ? '扫描中…' : '开始扫描'}
                      </button>
                    </SettingRow>
                  </SectionCard>
                </>
              )}

              {tab === 'cache' && (
                <SectionCard icon={<HardDriveDownload className="w-4 h-4" />} title="转码缓存" description="浏览器不能直解的视频转码后落盘，下次播放 / 拖动进度条直接命中缓存。">
                  <SettingRow title="自动保存转码结果" hint="关闭后每次播放都要重新实时转码">
                    <Switch
                      checked={settings?.transcodeCacheEnabled ?? true}
                      disabled={!settings || saving}
                      onChange={v => save({ transcodeCacheEnabled: v })}
                    />
                  </SettingRow>

                  <Field label="缓存目录" hint="需填绝对路径（如 D:\cache\transcode），留空使用默认目录。修改后新转码写入新目录，已有缓存不迁移。">
                    <div className="flex items-center gap-2">
                      <input
                        value={dirInput}
                        onChange={e => setDirInput(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') saveDir() }}
                        placeholder="留空使用默认目录"
                        spellCheck={false}
                        className={INPUT_CLS}
                      />
                      <button onClick={saveDir} disabled={saving || !settings} className={BTN_SECONDARY}>
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : savedTick ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : null}
                        保存
                      </button>
                    </div>
                    {dirError && <p className="text-[10px] text-red-400 mt-1.5 leading-relaxed">{dirError}</p>}
                    {settings && (
                      <button
                        onClick={() => showInExplorer(settings.effectiveTranscodeCacheDir, true)}
                        className="mt-2 inline-flex items-center gap-1.5 text-[10px] text-white/35 hover:text-white/70 transition-colors"
                      >
                        <FolderOpen className="w-3 h-3 shrink-0" />
                        <span className="font-mono break-all text-left">{settings.effectiveTranscodeCacheDir}</span>
                      </button>
                    )}
                  </Field>

                  <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/[0.05]">
                    <div>
                      <p className="text-xs font-medium text-white/85">当前占用</p>
                      <p className="text-[11px] text-white/35 mt-0.5">
                        {settings ? `${formatBytes(settings.cache.totalBytes)} · ${settings.cache.fileCount} 个文件` : '—'}
                      </p>
                    </div>
                    <button
                      onClick={handleClearCache}
                      disabled={clearing || !settings || settings.cache.fileCount === 0}
                      className="shrink-0 inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-medium transition-colors disabled:opacity-30 disabled:pointer-events-none"
                    >
                      {clearing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      清理缓存
                    </button>
                  </div>
                </SectionCard>
              )}

              {tab === 'ai' && (
                <SectionCard
                  icon={<Sparkles className="w-4 h-4" />}
                  title="模型连接"
                  description="调用 OpenAI 兼容接口，根据视频路径自动推荐标签。API Key 只保存在服务端 data/settings.json，不会下发到浏览器。"
                >
                  <div className="grid grid-cols-2 gap-4">
                    <Field label="API 地址">
                      <input
                        value={llmBaseUrl}
                        onChange={e => setLlmBaseUrl(e.target.value)}
                        placeholder="https://api.deepseek.com"
                        spellCheck={false}
                        disabled={!settings}
                        className={INPUT_CLS}
                      />
                    </Field>
                    <Field label="模型" hint="如 deepseek-chat、gpt-4o-mini，需与 API 地址对应">
                      <input
                        value={llmModel}
                        onChange={e => setLlmModel(e.target.value)}
                        placeholder="deepseek-chat"
                        spellCheck={false}
                        disabled={!settings}
                        className={INPUT_CLS}
                      />
                    </Field>
                  </div>

                  <Field
                    label="API Key"
                    hint={settings?.llmApiKeySet ? 'API Key 已配置（仅服务端可见，不会下发）。留空保存则保持不变' : '尚未配置 API Key'}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="password"
                        value={llmKey}
                        onChange={e => setLlmKey(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') void saveLlm() }}
                        placeholder={settings?.llmApiKeySet ? '已设置（留空保持不变）' : 'sk-...'}
                        autoComplete="off"
                        spellCheck={false}
                        disabled={!settings}
                        className={INPUT_CLS}
                      />
                      {settings?.llmApiKeySet && (
                        <button
                          onClick={handleClearLlmKey}
                          disabled={llmSaving}
                          className="shrink-0 px-3 h-8 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-xs font-medium transition-colors disabled:opacity-40"
                        >
                          清除 Key
                        </button>
                      )}
                    </div>
                  </Field>

                  <div className="flex items-center gap-2 pt-1">
                    <button onClick={() => void saveLlm()} disabled={llmSaving || llmLoading || !settings} className={BTN_PRIMARY}>
                      {llmSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : llmSavedTick ? <Check className="w-3.5 h-3.5" /> : null}
                      保存配置
                    </button>
                    <button
                      onClick={() => void handleTestLlm()}
                      disabled={llmTesting || llmLoading || !settings?.llmApiKeySet || !settings.llmBaseUrl || !settings.llmModel}
                      title="使用服务端已保存的配置测试"
                      className={BTN_SECONDARY}
                    >
                      {llmTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                      测试连接
                    </button>
                    <span className="text-[10px] text-white/25 ml-1">保存后可测试；测试使用服务端已保存的配置</span>
                  </div>

                  {llmLoading && (
                    <p className="flex items-center gap-1.5 text-[10px] text-white/30 leading-relaxed">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      正在读取服务端配置…
                    </p>
                  )}
                  {llmError && <p className="text-[10px] text-red-400 leading-relaxed">{llmError}</p>}
                  {llmTest && (llmTest.success ? (
                    <p className="text-[10px] text-emerald-400 leading-relaxed">
                      连接成功
                      {llmTest.model ? ` · ${llmTest.model}` : ''}
                      {typeof llmTest.latencyMs === 'number' ? ` · ${llmTest.latencyMs}ms` : ''}
                    </p>
                  ) : (
                    <p className="text-[10px] text-red-400 leading-relaxed">连接失败：{llmTest.error || '未知错误'}</p>
                  ))}
                </SectionCard>
              )}

              {tab === 'jav' && (
                <>
                  {/* 抓取器未构建：醒目提示（没有 helper 时队列无法运行） */}
                  {javStatus?.helperAvailable === false && (
                    <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-4 py-3 flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-amber-200">抓取器尚未构建，JAV 元数据功能不可用</p>
                        <p className="text-[10px] text-white/40 mt-1 leading-relaxed break-all">
                          需要先在项目根目录运行{' '}
                          <code className="font-mono text-amber-200/90">npm run build:jav-helper</code>
                          ，生成 server/bin/javprovider.exe 后点下方「立即识别并排队」即可开始抓取。
                        </p>
                      </div>
                    </div>
                  )}

                  <SectionCard
                    icon={<Clapperboard className="w-4 h-4" />}
                    title="抓取队列"
                    description="从文件名识别番号，后台按设置的间隔逐个抓取（限速，不会并发请求）。"
                    aside={javStatus ? (
                      <span className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${
                        javStatus.running
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                          : 'bg-white/[0.06] text-white/45 border-white/10'
                      }`}>
                        {javStatus.running ? '队列运行中' : '队列空闲'}
                      </span>
                    ) : undefined}
                  >
                    {!javStatus && !javError && (
                      <p className="flex items-center gap-1.5 text-[11px] text-white/30">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        正在读取 JAV 状态…
                      </p>
                    )}
                    {javError && <p className="text-[10px] text-red-400 leading-relaxed">{javError}</p>}

                    {javStatus && (
                      <>
                        <div className="grid grid-cols-3 gap-2">
                          <JavStat
                            label="已识别视频 / 视频总数"
                            value={`${javStatus.counts.videosWithCode} / ${javStatus.counts.totalVideos}`}
                          />
                          <JavStat label="番号总数" value={javStatus.counts.codes} />
                          <JavStat label="已抓取 (ok)" value={javStatus.counts.ok} tone="ok" />
                          <JavStat
                            label="待抓取"
                            value={javStatus.counts.pending}
                            tone={javStatus.counts.pending > 0 ? 'warn' : undefined}
                          />
                          <JavStat
                            label="抓取失败"
                            value={javStatus.counts.failed}
                            tone={javStatus.counts.failed > 0 ? 'bad' : undefined}
                          />
                          <JavStat label="本次进程（成功 / 失败）" value={`${javStatus.succeeded} / ${javStatus.failed}`} />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-white/35">
                          <span>已处理：<span className="text-white/70 tabular-nums">{javStatus.processed}</span></span>
                          <span>间隔：<span className="text-white/70 tabular-nums">{javStatus.interval}</span> 秒</span>
                          <span>当前：<span className="text-white/70 font-mono">{javStatus.currentCode || '—'}</span></span>
                          <span>
                            最近一次成功：
                            <span className="text-white/70">
                              {javStatus.lastOkAt ? new Date(javStatus.lastOkAt).toLocaleString('zh-CN', { hour12: false }) : '—'}
                            </span>
                          </span>
                        </div>
                        {javStatus.lastError && (
                          <p className="text-[10px] text-red-400/80 leading-relaxed break-words">最近错误：{javStatus.lastError}</p>
                        )}

                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            onClick={() => void runJavAction('scan')}
                            disabled={!!javAction}
                            className={BTN_PRIMARY}
                          >
                            {javAction === 'scan'
                              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              : <Clapperboard className="w-3.5 h-3.5" />}
                            立即识别并排队
                          </button>
                          <button
                            onClick={() => void runJavAction('retry')}
                            disabled={!!javAction || javStatus.counts.failed === 0}
                            className={BTN_SECONDARY}
                          >
                            {javAction === 'retry'
                              ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              : <RefreshCw className="w-3.5 h-3.5" />}
                            重试失败{javStatus.counts.failed > 0 ? `（${javStatus.counts.failed}）` : ''}
                          </button>
                        </div>
                        {javMessage && <p className="text-[10px] text-emerald-400/80 leading-relaxed">{javMessage}</p>}
                      </>
                    )}
                  </SectionCard>

                  <SectionCard
                    icon={<RefreshCw className="w-4 h-4" />}
                    title="自动抓取"
                    description="扫描后自动识别番号并排队；关闭后不再自动处理，可手动点上一栏的「立即识别并排队」。"
                  >
                    <SettingRow title="自动抓取元数据" hint="关闭后后台队列不再自动处理新识别的番号">
                      <Switch
                        checked={settings?.javAutoScrape ?? true}
                        disabled={!settings || saving}
                        onChange={v => save({ javAutoScrape: v })}
                      />
                    </SettingRow>

                    <Field
                      label="抓取间隔（秒）"
                      hint="2-60 秒，值越大对抓取源越友好；保存时超出范围会回退到边界值。"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={2}
                          max={60}
                          value={javIntervalInput}
                          onChange={e => setJavIntervalInput(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') saveJavInterval() }}
                          disabled={!settings}
                          className={INPUT_CLS}
                        />
                        <button onClick={saveJavInterval} disabled={!settings || saving} className={BTN_SECONDARY}>
                          {savedTick
                            ? <Check className="w-3.5 h-3.5 text-emerald-400" />
                            : <Check className="w-3.5 h-3.5" />}
                          保存
                        </button>
                      </div>
                      {dirError && <p className="text-[10px] text-red-400 mt-1.5 leading-relaxed">{dirError}</p>}
                    </Field>
                  </SectionCard>

                  <SectionCard
                    icon={<Tags className="w-4 h-4" />}
                    title="自动标签"
                    description="抓取成功后按元数据自动给视频追加标签，与现有标签体系共用。"
                  >
                    <ul className="space-y-1 text-[11px] text-white/45 leading-relaxed">
                      <li>· <span className="font-mono text-white/70">JAV</span>：所有识别到番号的视频</li>
                      <li>· <span className="font-mono text-white/70">{'女优-<演员>'}</span> 与 <span className="font-mono text-white/70">{'厂商-<厂商>'}</span></li>
                      <li>· <span className="font-mono text-white/70">{'系列-<系列>'}</span> 与 <span className="font-mono text-white/70">{'类型-<类型>'}</span></li>
                    </ul>
                    <p className="text-[10px] text-white/25 leading-relaxed">
                      这些标签会直接出现在视频卡片、右键「打标签」与标签筛选里，不需要额外处理。
                    </p>
                  </SectionCard>
                </>
              )}
            </div>
          </main>
        </div>

        {/* 底栏 */}
        <footer className="flex items-center justify-between gap-4 px-6 h-14 shrink-0 border-t border-white/[0.06] bg-[#1e1f29]">
          <p className="text-[10px] text-white/25 leading-relaxed truncate">
            界面与自动播放偏好保存在本机浏览器；播放进度、自动转码、转码缓存与 AI 配置保存在服务端。
          </p>
          <button onClick={onClose} className={BTN_SECONDARY}>完成</button>
        </footer>

        {/* 右下角拖拽调整大小 */}
        <div
          onMouseDown={startResize}
          className="absolute bottom-0 right-0 w-7 h-7 flex items-end justify-end p-1.5 cursor-se-resize text-white/25 hover:text-white/50"
        >
          <Expand className="w-3.5 h-3.5" />
        </div>
      </div>

      <CategoryDialog open={categoryOpen} onClose={() => setCategoryOpen(false)} />
    </div>,
    document.body
  )
}
