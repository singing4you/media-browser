// 推荐流播放器：主推位（hero）与网格/侧栏小播放器（tile）共用同一套播放与控制逻辑，只有尺寸/控制条密度不同。
// - hero：进入即静音自动播放；底部完整控制条（播放/暂停、时间、拖动进度、静音、全屏），2.5s 无操作自动隐藏；
// - tile：悬停 400ms 后挂载并静音预览（同一时刻只挂一个 <video>，不会把整个网格的视频都加载出来），
//   控制条 / 路径行随悬停显隐；
// - 两个变体点画面（按钮、控制条除外）都打开全屏沉浸播放层。
import { useState, useRef, useCallback, useEffect } from 'react'
import { Play, Pause, Volume2, VolumeX, Maximize, FolderOpen, ExternalLink } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { openFile, showInExplorer } from '../../api'
import { getStreamUrl, formatDuration } from '../../lib/media-utils'
import type { VideoItem } from '../../lib/mappers'

export interface HeroPlayerProps {
  video: VideoItem
  startTime?: number
  onOpen: (v: VideoItem, startTime?: number) => void
  // hero = 主推位；tile = 推荐流里的网格/侧栏小播放器（尺寸由父容器决定）
  variant?: 'hero' | 'tile'
  // tile 专用：是否允许悬停预览（多选模式 / 关闭自动解码时为 false）
  previewEnabled?: boolean
}

// tile 悬停多久后开始预览（避免鼠标快速划过也去加载视频）
const TILE_PREVIEW_DELAY = 400

export function HeroPlayer({ video, startTime = 0, onOpen, variant = 'hero', previewEnabled = true }: HeroPlayerProps) {
  const isHero = variant === 'hero'
  const { feedAutoDecode } = useMediaStore()
  const videoRef = useRef<HTMLVideoElement>(null)
  const progressRef = useRef<HTMLDivElement>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const startAppliedRef = useRef(false) // startTime（全屏层回传的进度）只应用一次

  const [preview, setPreview] = useState(false) // tile：悬停预览已启动
  const [playing, setPlaying] = useState(feedAutoDecode)
  const [muted, setMuted] = useState(true) // 自动播放必须静音起步，用户在控制条里开声音
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [showControls, setShowControls] = useState(true)
  const [dragging, setDragging] = useState(false)

  // 视频切换 / 自动解码开关变化时重置进度状态
  useEffect(() => {
    setCurrentTime(0)
    setDuration(0)
    setBuffered(0)
    setPlaying(isHero ? feedAutoDecode : false)
    startAppliedRef.current = false
  }, [video.path, feedAutoDecode, isHero])

  // 不允许预览（多选 / 关闭自动解码）时立即停止已启动的悬停预览
  useEffect(() => {
    if (isHero || previewEnabled) return
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    setPreview(false)
  }, [isHero, previewEnabled])

  // 卸载时清理定时器（避免鼠标移出又切走后的重复 setState）
  useEffect(() => () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
  }, [])

  // hero：播放中 2.5 秒无操作隐藏控制条
  const resetHideTimer = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    setShowControls(true)
    if (playing) {
      hideTimerRef.current = setTimeout(() => setShowControls(false), 2500)
    }
  }, [playing])

  // tile：悬停延迟启动预览；移出立即卸载视频（停止播放与解码）
  const handleMouseEnter = useCallback(() => {
    if (isHero || !previewEnabled || !feedAutoDecode) return
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    previewTimerRef.current = setTimeout(() => setPreview(true), TILE_PREVIEW_DELAY)
  }, [isHero, previewEnabled, feedAutoDecode])

  const handleMouseLeave = useCallback(() => {
    if (isHero) {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
      if (playing) setShowControls(false)
      return
    }
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    setPreview(false)
  }, [isHero, playing])

  const togglePlay = useCallback(() => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }, [])

  const toggleMute = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    const v = videoRef.current
    if (!v) return
    v.muted = !v.muted
    setMuted(v.muted)
  }, [])

  // 进度条拖动 seek（直推流支持 Range，拖动即时生效）
  const seekToClientX = useCallback((clientX: number) => {
    const bar = progressRef.current
    const v = videoRef.current
    if (!bar || !v || !duration) return
    const rect = bar.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const t = ratio * duration
    v.currentTime = t
    setCurrentTime(t)
  }, [duration])

  const handleProgressMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(true)
    seekToClientX(e.clientX)
    const onMove = (ev: MouseEvent) => seekToClientX(ev.clientX)
    const onUp = (ev: MouseEvent) => {
      seekToClientX(ev.clientX)
      setDragging(false)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }, [seekToClientX])

  // 点击画面打开全屏播放层；按钮 / 控制条 / 信息行里的交互元素不触发
  const handleRootClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement
    if (target.closest('button, a, [data-no-open]')) return
    onOpen(video, videoRef.current?.currentTime ?? 0)
  }, [onOpen, video])

  const progress = duration > 0 ? (currentTime / duration) * 100 : 0
  const bufferedProgress = duration > 0 ? (buffered / duration) * 100 : 0

  // 是否挂载 <video>：hero 一直挂（喂 poster 之前）；tile 只在悬停预览时挂
  const videoMounted = feedAutoDecode && (isHero || (previewEnabled && preview))
  const controlsVisible = isHero ? (showControls || !feedAutoDecode) : videoMounted
  const infoVisible = isHero ? (showControls || !feedAutoDecode) : true
  const pathRowVisible = isHero ? showControls : videoMounted

  // 尺寸相关样式：tile 是一套缩小版控制条/信息层
  const rounded = isHero ? 'rounded-2xl' : 'rounded-xl'
  const controlPad = isHero ? 'px-3 pb-1.5' : 'px-2 pb-1'
  const controlGap = isHero ? 'gap-2.5' : 'gap-1.5'
  const iconBtn = isHero ? 'w-7 h-7' : 'w-6 h-6'
  const iconSize = isHero ? 'w-4 h-4' : 'w-3.5 h-3.5'
  const timeText = isHero ? 'text-[11px]' : 'text-[10px]'
  const barHeight = isHero ? 'h-[3px]' : 'h-[2px]'
  const knob = isHero ? 'w-2.5 h-2.5' : 'w-2 h-2'
  const infoPos = isHero ? 'bottom-9 left-4 right-14' : 'bottom-7 left-2.5 right-2.5'
  const titleCls = isHero ? 'text-base font-semibold line-clamp-1' : 'text-[13px] font-medium line-clamp-1 leading-snug'
  const subCls = isHero ? 'text-xs text-white/50 mt-1 line-clamp-1' : 'text-[10px] text-white/45 mt-0.5 line-clamp-1'
  const pathCls = isHero ? 'text-[11px] text-white/40 truncate flex-1' : 'text-[10px] text-white/40 truncate flex-1'
  const smallBtn = isHero ? 'w-6 h-6' : 'w-5 h-5'
  const smallIcon = isHero ? 'w-3.5 h-3.5' : 'w-3 h-3'
  const durationCls = isHero
    ? 'top-3 left-3 px-1.5 py-0.5 text-[10px]'
    : 'top-2 left-2 px-1.5 py-0.5 text-[9px]'
  const objectFit = isHero ? 'object-contain' : 'object-cover'

  return (
    <div
      className={`relative w-full h-full overflow-hidden bg-black group ${rounded}`}
      onMouseMove={isHero ? resetHideTimer : undefined}
      onMouseEnter={isHero ? undefined : handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={handleRootClick}
    >
      {/* 封面：tile 未开始预览时显示；hero 关闭自动解码时显示 */}
      {!videoMounted && video.thumbnail && (
        <img
          src={video.thumbnail}
          alt={video.title}
          className={`absolute inset-0 w-full h-full ${objectFit}`}
          draggable={false}
        />
      )}

      {/* 视频流：tile 悬停预览 / hero 自动播放时才挂载；不支持的编码会停在 poster，进全屏走转码 */}
      {videoMounted && (
        <video
          key={video.path}
          ref={videoRef}
          src={getStreamUrl(video)}
          poster={video.thumbnail ?? undefined}
          className={`absolute inset-0 w-full h-full ${objectFit} cursor-pointer`}
          autoPlay
          muted={muted}
          loop
          playsInline
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onLoadedMetadata={e => {
            const v = e.currentTarget
            setDuration(v.duration || 0)
            // 全屏层关闭回传的进度：接着播（只应用一次）
            if (!startAppliedRef.current) {
              startAppliedRef.current = true
              if (startTime > 0 && isFinite(v.duration) && v.duration > 0) {
                v.currentTime = Math.min(startTime, v.duration)
                setCurrentTime(v.currentTime)
              }
            }
          }}
          onTimeUpdate={e => { if (!dragging) setCurrentTime(e.currentTarget.currentTime) }}
          onProgress={e => {
            const v = e.currentTarget
            if (v.buffered.length > 0) setBuffered(v.buffered.end(v.buffered.length - 1))
          }}
        />
      )}

      {/* 关闭自动解码时显示中央播放键（点击进入全屏播放层） */}
      {!feedAutoDecode && (
        <div
          className="absolute inset-0 flex items-center justify-center cursor-pointer"
          onClick={e => { e.stopPropagation(); onOpen(video) }}
        >
          <div className={`${isHero ? 'w-16 h-16' : 'w-11 h-11'} rounded-full bg-black/60 flex items-center justify-center hover:bg-red-600/90 transition-colors`}>
            <Play className={`${isHero ? 'w-7 h-7' : 'w-5 h-5'} text-white ml-1`} fill="currentColor" />
          </div>
        </div>
      )}

      {/* 底部信息渐变层 + 标题/日期/标签/路径 */}
      <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent pointer-events-none ${isHero ? 'h-28' : 'h-24'}`} />
      <div className={`absolute ${infoPos} transition-opacity duration-300 ${infoVisible ? 'opacity-100' : 'opacity-0'}`}>
        <h2 className={titleCls}>{video.title}</h2>
        <p className={subCls}>
          {[video.uploadDate, ...video.tags].filter(Boolean).join(' · ')}
        </p>
        <div
          data-no-open
          className={`flex items-center gap-1.5 mt-1 transition-opacity duration-200 ${pathRowVisible ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        >
          <p className={pathCls} title={video.path}>{video.path}</p>
          <button
            onClick={e => { e.stopPropagation(); showInExplorer(video.path) }}
            className={`shrink-0 ${smallBtn} rounded-md hover:bg-white/10 flex items-center justify-center text-white/50 hover:text-white/80 transition-colors`}
            title="打开所在位置"
          >
            <FolderOpen className={smallIcon} />
          </button>
          <button
            onClick={e => { e.stopPropagation(); openFile(video.path) }}
            className={`shrink-0 ${smallBtn} rounded-md hover:bg-white/10 flex items-center justify-center text-white/50 hover:text-white/80 transition-colors`}
            title="用外部播放器打开"
          >
            <ExternalLink className={smallIcon} />
          </button>
        </div>
      </div>

      {/* 底部控制条：播放/暂停 + 时间 + 可拖动进度条 + 静音 + 全屏（tile 为缩小版，随悬停显示） */}
      {feedAutoDecode && (
        <div
          data-no-open
          className={`absolute inset-x-0 bottom-0 transition-opacity duration-300 ${controlPad} ${controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        >
          <div className={`flex items-center ${controlGap}`}>
            <button
              onClick={e => { e.stopPropagation(); togglePlay() }}
              className={`shrink-0 ${iconBtn} flex items-center justify-center text-white/90 hover:text-white`}
              title={playing ? '暂停' : '播放'}
            >
              {playing ? <Pause className={iconSize} fill="currentColor" /> : <Play className={`${iconSize} ml-0.5`} fill="currentColor" />}
            </button>

            <span className={`shrink-0 ${timeText} text-white/70 font-mono tabular-nums`}>
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </span>

            {/* 进度条：点击 / 拖动直接定位 */}
            <div
              ref={progressRef}
              className="relative flex-1 h-3 flex items-center cursor-pointer group/bar"
              onMouseDown={handleProgressMouseDown}
            >
              <div className={`relative w-full ${barHeight} bg-white/20 rounded-full overflow-visible`}>
                <div className="absolute h-full bg-white/25 rounded-full" style={{ width: `${bufferedProgress}%` }} />
                <div className="absolute h-full bg-red-500 rounded-full" style={{ width: `${progress}%` }} />
                <div
                  className={`absolute top-1/2 -translate-y-1/2 ${knob} bg-red-500 rounded-full shadow transition-opacity ${dragging ? 'opacity-100' : 'opacity-0 group-hover/bar:opacity-100'}`}
                  style={{ left: `calc(${progress}% - 5px)` }}
                />
              </div>
            </div>

            <button
              onClick={toggleMute}
              className={`shrink-0 ${iconBtn} flex items-center justify-center text-white/70 hover:text-white`}
              title={muted ? '取消静音' : '静音'}
            >
              {muted ? <VolumeX className={iconSize} /> : <Volume2 className={iconSize} />}
            </button>

            <button
              onClick={e => { e.stopPropagation(); onOpen(video, videoRef.current?.currentTime ?? 0) }}
              className={`shrink-0 ${iconBtn} flex items-center justify-center text-white/70 hover:text-white`}
              title="全屏播放"
            >
              <Maximize className={iconSize} />
            </button>
          </div>
        </div>
      )}

      <span className={`absolute px-1.5 py-0.5 rounded font-medium bg-black/70 text-white/90 font-mono tabular-nums pointer-events-none ${durationCls}`}>
        {video.duration}
      </span>
    </div>
  )
}
