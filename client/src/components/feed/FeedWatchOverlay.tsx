// 推荐流全屏播放层（JavBoss 风格）：点击视频后打开，播放器换成移植自 JavBoss 的
// video.js 播放器（components/player/BossVideoJsPlayer），带底部渐变控制条（鼠标到底部才显示）、
// 进度条悬浮帧预览、播放列表侧栏、JavBoss 默认快捷键与热键提示、截屏。
// 打开即请求浏览器原生全屏；Esc 退出全屏即关闭；↑/↓ 切换上/下一个，播完自动播下一个。
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, FolderOpen, Heart, ListVideo, X } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { fetchSettings, fetchVideoProgress, openFile, saveVideoProgress, showInExplorer } from '../../api'
import type { AppSettings } from '../../api/types'
import type { VideoItem } from '../../lib/mappers'
import type { BossPlayerHandle } from '../player/BossVideoJsPlayer'

// video.js 播放器体积较大（≈700KB），打开视频时才按需加载，避免拖慢首屏
const BossVideoJsPlayer = lazy(() =>
  import('../player/BossVideoJsPlayer').then(m => ({ default: m.BossVideoJsPlayer })),
)

interface FeedWatchOverlayProps {
  videos: VideoItem[]
  initialId: string
  // 打开时接续的播放进度（预览/主推播放器的当前位置，秒）；仅首个视频生效
  startTime?: number
  // 关闭时回传最后播放的视频与进度，供主推/预览「接着播」
  onClose: (result?: { videoId: string; time: number }) => void
}

const DEFAULT_SETTINGS: AppSettings = {
  transcodeCacheEnabled: true,
  transcodeCacheDir: '',
  savePlaybackProgress: true,
  autoTranscode: false,
  llmBaseUrl: '',
  llmModel: '',
  llmApiKeySet: false,
  javAutoScrape: true,
  javScrapeInterval: 5,
  mediaPaths: [],
  effectiveTranscodeCacheDir: '',
  cache: { totalBytes: 0, fileCount: 0 },
}

// JavBoss 网页播放器的默认快捷键（移植自 javboss web/src/utils/playerHotkeys.js + 播放器说明）
const HOTKEY_LINES = [
  '空格：暂停 / 继续　← →：-5 / +5 秒',
  'A / Z：-1 / +1 秒　　S / X：-5 / +5 秒',
  'D / C：-30 / +30 秒　F / V：-5 / +5 分钟',
  'Q / W：音量 -5% / +5%　M：静音',
  '↑ / ↓：上一个 / 下一个　E：截图',
  'O：用默认播放器打开　ESC：退出',
]

// JavBoss 默认的播放器快捷键（键名 → 前进秒数）
const SEEK_KEYS: Record<string, number> = {
  a: -1,
  z: 1,
  s: -5,
  x: 5,
  d: -30,
  c: 30,
  f: -300,
  v: 300,
}

export function FeedWatchOverlay({ videos, initialId, startTime = 0, onClose }: FeedWatchOverlayProps) {
  const { rawVideos, setVideoFavorites } = useMediaStore()
  const [index, setIndex] = useState(() => Math.max(0, videos.findIndex(v => v.id === initialId)))
  const initialIndexRef = useRef(Math.max(0, videos.findIndex(v => v.id === initialId)))
  const rootRef = useRef<HTMLDivElement>(null)
  const uiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const progressDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const playerRef = useRef<BossPlayerHandle>(null)
  // 当前播放状态（id + 绝对进度），onProgress 实时更新，关闭时回传
  const stateRef = useRef({ id: initialId, time: startTime })
  // 悬浮 UI（顶栏）自动隐藏
  const [uiVisible, setUiVisible] = useState(true)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  // 进度接口返回后、并拿到设置后才挂载播放器（避免播放器带着错误的 startTime 创建）
  const [resumeTime, setResumeTime] = useState(startTime)
  const [resumeLoaded, setResumeLoaded] = useState(false)
  const [playlistVisible, setPlaylistVisible] = useState(false)
  const [hintVisible, setHintVisible] = useState(false)
  const video = videos[index] ?? null
  stateRef.current.id = video?.id ?? initialId
  // 收藏状态以 store 实时数据为准：播放列表是打开时的快照，收藏可能在播放层里被切换
  const isFavorite = rawVideos.find(v => v.path === video?.path)?.isFavorite ?? video?.isFavorite ?? false

  useEffect(() => {
    fetchSettings().then(s => setSettings(s ?? DEFAULT_SETTINGS))
  }, [])

  // 加载当前视频的进度（用于「接着播」），拿到结果后再渲染播放器
  useEffect(() => {
    if (!video || !settings) return
    let cancelled = false
    setResumeLoaded(false)
    const saveEnabled = settings.savePlaybackProgress
    if (!saveEnabled) {
      setResumeTime(index === initialIndexRef.current ? startTime : 0)
      setResumeLoaded(true)
      return
    }
    fetchVideoProgress(video.path).then(p => {
      if (cancelled) return
      let next = index === initialIndexRef.current ? startTime : 0
      if (p && p.position > 0 && p.duration) {
        const nearEnd = p.duration - p.position < 10 || p.position / p.duration > 0.95
        next = nearEnd ? 0 : p.position
      }
      setResumeTime(next)
      setResumeLoaded(true)
    })
    // 切视频后当前时间归零（用于关闭时回传）
    stateRef.current.time = 0
    return () => { cancelled = true }
  }, [index, settings, settings?.savePlaybackProgress, startTime, video])

  // 热键提示：每次打开 / 切换视频时显示 5 秒
  useEffect(() => {
    if (!video) return
    setHintVisible(true)
    const timer = setTimeout(() => setHintVisible(false), 5000)
    return () => clearTimeout(timer)
  }, [video?.id])

  useEffect(() => () => {
    if (progressDebounceRef.current) clearTimeout(progressDebounceRef.current)
    if (uiTimerRef.current) clearTimeout(uiTimerRef.current)
  }, [])

  const persistProgress = useCallback((path: string, time: number) => {
    if (!(settings?.savePlaybackProgress ?? true)) return
    if (progressDebounceRef.current) clearTimeout(progressDebounceRef.current)
    progressDebounceRef.current = setTimeout(() => {
      saveVideoProgress(path, time)
    }, 3000)
  }, [settings?.savePlaybackProgress])

  const saveNow = useCallback(() => {
    if (progressDebounceRef.current) clearTimeout(progressDebounceRef.current)
    if ((settings?.savePlaybackProgress ?? true) && video?.path && stateRef.current.time > 0) {
      saveVideoProgress(video.path, stateRef.current.time)
    }
  }, [settings?.savePlaybackProgress, video?.path])

  const go = useCallback((d: 1 | -1) => {
    if (d < 0 && index === 0) return
    if (d > 0 && index >= videos.length - 1) return
    saveNow()
    setIndex(i => {
      const next = i + d
      return next < 0 || next >= videos.length ? i : next
    })
  }, [index, videos.length, saveNow])

  const goTo = useCallback((target: number) => {
    if (target === index || target < 0 || target >= videos.length) return
    saveNow()
    setIndex(target)
  }, [index, videos.length, saveNow])

  // 打开即请求原生全屏（点击手势链内，浏览器允许；被拒则退化为普通覆盖层）
  useEffect(() => {
    rootRef.current?.requestFullscreen?.().catch(() => {})
  }, [])

  const handleClose = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    saveNow()
    onClose({ videoId: stateRef.current.id, time: stateRef.current.time })
  }, [onClose, saveNow])

  // Esc / F11 等任何方式退出原生全屏 → 关闭播放层
  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) handleClose()
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [handleClose])

  // 键盘快捷键：JavBoss 默认键位 + 播放层自己的 ↑/↓ 切歌、Esc 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return
      const player = playerRef.current
      const key = e.key
      const lower = key.length === 1 ? key.toLowerCase() : key
      let handled = true
      if (key === 'Escape') handleClose()
      else if (key === 'ArrowUp') { e.preventDefault(); go(-1) }
      else if (key === 'ArrowDown') { e.preventDefault(); go(1) }
      else if (key === 'ArrowLeft') { e.preventDefault(); player?.seekBy(-5) }
      else if (key === 'ArrowRight') { e.preventDefault(); player?.seekBy(5) }
      else if (key === ' ' || lower === 'k') { e.preventDefault(); player?.togglePlay() }
      else if (lower in SEEK_KEYS) { e.preventDefault(); player?.seekBy(SEEK_KEYS[lower]) }
      else if (lower === 'q') { e.preventDefault(); player?.changeVolumeBy(-0.05) }
      else if (lower === 'w') { e.preventDefault(); player?.changeVolumeBy(0.05) }
      else if (lower === 'm') { e.preventDefault(); player?.toggleMute() }
      else if (lower === 'e') { e.preventDefault(); player?.captureScreenshot() }
      else if (lower === 'o') { e.preventDefault(); if (video?.path) openFile(video.path) }
      else handled = false
      if (handled) e.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [go, handleClose, video?.path])

  // 顶栏 2.5 秒无操作隐藏（鼠标移动唤出；键盘不唤出，与底部控制条规则一致）
  const pokeUi = useCallback(() => {
    if (uiTimerRef.current) clearTimeout(uiTimerRef.current)
    setUiVisible(true)
    uiTimerRef.current = setTimeout(() => setUiVisible(false), 2500)
  }, [])
  useEffect(() => {
    pokeUi()
    return () => { if (uiTimerRef.current) clearTimeout(uiTimerRef.current) }
  }, [index, pokeUi])

  // 打开期间锁定背景滚动
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  if (!video) return null

  const showHeader = uiVisible || playlistVisible
  const headerCls = `boss-header transition-opacity duration-300 ${showHeader ? 'opacity-100' : 'opacity-0 pointer-events-none'}`

  return (
    <div ref={rootRef} className="boss-player" onMouseMove={pokeUi}>
      {/* 顶栏（覆盖在视频上，渐变底；JavBoss 播放器标题栏的移植） */}
      <header className={headerCls}>
        <button onClick={handleClose} className="boss-toolbar-button boss-close-button" title="关闭（Esc）">
          <X className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium" title={video.title}>{video.title}</h2>
          <div className="mt-0.5 flex items-center gap-2">
            <p className="truncate text-[11px] text-white/40 flex-1" title={video.path}>{video.path}</p>
            <button
              onClick={() => showInExplorer(video.path)}
              className="boss-toolbar-button !h-5 !w-5"
              title="打开所在位置"
            >
              <FolderOpen className="h-3 w-3" />
            </button>
            <button
              onClick={() => { void setVideoFavorites([video.path], !isFavorite) }}
              className={`boss-toolbar-button !h-5 !w-5 ${isFavorite ? '!text-red-500' : ''}`}
              title={isFavorite ? '取消收藏' : '收藏'}
              aria-label={isFavorite ? '取消收藏' : '收藏'}
            >
              <Heart className="h-3 w-3" fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
            <button
              onClick={() => openFile(video.path)}
              className="boss-toolbar-button !h-5 !w-5"
              title="用默认播放器打开（O）"
            >
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>

        {videos.length > 1 && (
          <>
            <button
              onClick={() => go(-1)}
              disabled={index === 0}
              className="boss-toolbar-button"
              title="上一个（↑）"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="shrink-0 font-mono text-xs tabular-nums text-white/50">
              {index + 1} / {videos.length}
            </span>
            <button
              onClick={() => go(1)}
              disabled={index >= videos.length - 1}
              className="boss-toolbar-button"
              title="下一个（↓）"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              onClick={() => setPlaylistVisible(v => !v)}
              className="boss-toolbar-button"
              aria-expanded={playlistVisible}
              title="播放列表"
            >
              <ListVideo className="h-4 w-4" />
            </button>
          </>
        )}
      </header>

      <div className="boss-main">
        {settings && resumeLoaded ? (
          <Suspense
            fallback={(
              <div className="player-shell">
                <div className="boss-loading">
                  <span className="text-sm text-slate-300">正在加载播放器…</span>
                </div>
              </div>
            )}
          >
            <BossVideoJsPlayer
              key={video.path}
              ref={playerRef}
              video={video}
              startTime={resumeTime}
              autoTranscode={settings.autoTranscode}
              onOpenExternal={() => openFile(video.path)}
              onProgress={t => {
                stateRef.current.time = t
                persistProgress(video.path, t)
              }}
              onEnded={() => go(1)}
            />
          </Suspense>
        ) : (
          <div className="player-shell">
            <div className="boss-loading">
              <span className="text-sm text-slate-300">正在加载视频…</span>
            </div>
          </div>
        )}

        {playlistVisible && videos.length > 1 && (
          <aside className="boss-playlist" aria-label="播放列表">
            <div className="px-3 pb-1.5 pt-16 text-[11px] font-medium text-white/35">
              播放列表（{videos.length}）
            </div>
            <div className="px-2 pb-3">
              {videos.map((item, i) => (
                <button
                  key={item.id}
                  onClick={() => goTo(i)}
                  className={`boss-playlist-item ${i === index ? 'is-active' : ''}`}
                  title={item.path}
                >
                  <span className="boss-playlist-number">{i + 1}</span>
                  <span className="boss-playlist-title">{item.title}</span>
                </button>
              ))}
            </div>
          </aside>
        )}
      </div>

      {/* JavBoss 默认快捷键提示（打开 / 切歌时显示 5 秒） */}
      {hintVisible && (
        <div className="pointer-events-none absolute left-3 top-16 z-30 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-2">
          <div className="boss-notice boss-hotkey-hint px-3 py-2 text-xs leading-5">
            {HOTKEY_LINES.map(line => (
              <div key={line}>{line}</div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
