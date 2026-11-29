// JavBoss 风格播放器：用 video.js 承载播放（移植自 JavBoss 的网页播放器），
// 数据仍走 MediaTube：/api/stream（浏览器能直解）或 /api/stream/transcode（不能直解时边转边播），
// 进度读 /api/videos/progress、写由上层（FeedWatchOverlay）负责。
// 底部控制条只在鼠标进入底部热区时显示（键盘快捷键不会唤出，与 JavBoss 补丁一致），
// 进度条悬浮显示 /api/frame 抽帧预览。
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import videojs from 'video.js'
import 'video.js/dist/video-js.css'
import './boss-player.css'
import { API_BASE } from '../../config'
import { getStreamInfo, type StreamInfo } from '../../api'
import { formatDuration, getStreamUrl, getTranscodeUrl } from '../../lib/media-utils'
import type { VideoItem } from '../../lib/mappers'

type VjsPlayer = ReturnType<typeof videojs>

const VOLUME_STORAGE_KEY = 'mediatube.player.volume'
const CONTROL_BOTTOM_ZONE = 96 // 底部热区高度（px）

function loadVolume(): number {
  try {
    const raw = localStorage.getItem(VOLUME_STORAGE_KEY)
    const value = raw === null ? NaN : Number(raw)
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1
  } catch {
    return 1
  }
}

function saveVolume(volume: number) {
  try {
    localStorage.setItem(VOLUME_STORAGE_KEY, String(volume))
  } catch {
    /* 隐私模式等场景下忽略 */
  }
}

function playSafe(player: VjsPlayer) {
  try {
    const result = player.play()
    if (result && typeof result.catch === 'function') result.catch(() => {})
  } catch {
    /* 自动播放被拦截时忽略 */
  }
}

function screenshotName(video: VideoItem, time: number): string {
  const base = video.title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) || 'screenshot'
  const m = Math.floor(time / 60)
  const s = Math.floor(time % 60)
  return `${base}_${String(m).padStart(2, '0')}-${String(s).padStart(2, '0')}.png`
}

export interface BossPlayerHandle {
  togglePlay: () => void
  seekBy: (delta: number) => void
  changeVolumeBy: (delta: number) => void
  toggleMute: () => void
  toggleFullscreen: () => void
  captureScreenshot: () => void
  getCurrentTime: () => number
}

interface BossPlayerProps {
  video: VideoItem
  // 打开时接续的播放进度（秒）：由上层在进度接口返回后再挂载播放器
  startTime?: number
  // 设置面板里的「自动转码」；false 时遇到需要转码的视频给出提示
  autoTranscode: boolean
  onProgress?: (absTime: number) => void
  onEnded?: () => void
  onOpenExternal?: () => void
}

// 把 video.js 的方法改写成「绝对时间轴」：转码流是 ffmpeg 管道输出，本身是相对 start 秒的，
// 这里对上层（进度条/时间显示）暴露原始视频的绝对时间，seek 则换一个 ?t= 起点重新拉流。
function installTranscodeShim(
  player: VjsPlayer,
  options: {
    duration: number
    offsetRef: { current: number }
    pendingSeekRef: { current: number | null }
    playlistPath: string
    onReload: () => void
    onSourceChange: (src: string) => void
  },
) {
  const tech = player.tech(true) as unknown as {
    currentTime?: () => number
    buffered?: () => TimeRanges
  }
  const baseDuration = options.duration
  const reloadAt = (abs: number) => {
    options.offsetRef.current = abs
    options.onReload()
    options.onSourceChange(getTranscodeUrl(options.playlistPath, abs))
  }

  player.duration = ((_seconds?: number) => baseDuration) as VjsPlayer['duration']
  player.currentTime = ((seconds?: number | string) => {
    if (seconds === undefined) {
      const rel = tech?.currentTime ? tech.currentTime() : 0
      return options.offsetRef.current + (Number.isFinite(rel) ? rel : 0)
    }
    const target = Math.max(0, Math.min(baseDuration || Number(seconds) || 0, Number(seconds) || 0))
    const cache = (player as unknown as { cache_?: { currentTime?: number } }).cache_
    if (cache) cache.currentTime = target
    if (player.scrubbing()) {
      // 拖拽中只更新显示，松手（scrubbing(false)）时才真正换流
      options.pendingSeekRef.current = target
      return target
    }
    reloadAt(target)
    return target
  }) as VjsPlayer['currentTime']
  player.buffered = (() => {
    const ranges: Array<[number, number]> = []
    const native = tech?.buffered ? tech.buffered() : null
    if (native) {
      for (let i = 0; i < native.length; i++) {
        ranges.push([options.offsetRef.current + native.start(i), options.offsetRef.current + native.end(i)])
      }
    }
    return {
      length: ranges.length,
      start: (i: number) => ranges[i]?.[0] ?? 0,
      end: (i: number) => ranges[i]?.[1] ?? 0,
    } as unknown as TimeRanges
  }) as VjsPlayer['buffered']

  const originalScrubbing = player.scrubbing.bind(player)
  player.scrubbing = ((isScrubbing?: boolean) => {
    const result = originalScrubbing(isScrubbing)
    if (isScrubbing === false && options.pendingSeekRef.current !== null) {
      const target = options.pendingSeekRef.current
      options.pendingSeekRef.current = null
      reloadAt(target)
    }
    return result
  }) as VjsPlayer['scrubbing']
}

export const BossVideoJsPlayer = forwardRef<BossPlayerHandle, BossPlayerProps>(function BossVideoJsPlayer(
  { video, startTime = 0, autoTranscode, onProgress, onEnded, onOpenExternal },
  ref,
) {
  const rootRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<VjsPlayer | null>(null)
  const startTimeRef = useRef(startTime)
  const offsetRef = useRef(Math.floor(startTime))
  const durationRef = useRef(0)
  const transcodeRef = useRef(false)
  const pendingSeekRef = useRef<number | null>(null)
  const resumePlayRef = useRef(false)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const videoRef = useRef(video)
  const progressRef = useRef(onProgress)
  const endedRef = useRef(onEnded)
  const externalRef = useRef(onOpenExternal)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [forceTranscode, setForceTranscode] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const [preview, setPreview] = useState<{ x: number; time: number } | null>(null)
  const [notice, setNotice] = useState('')

  startTimeRef.current = startTime
  videoRef.current = video
  progressRef.current = onProgress
  endedRef.current = onEnded
  externalRef.current = onOpenExternal

  const showNotice = useCallback((message: string) => {
    setNotice(message)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(''), 2600)
  }, [])

  const readAbsTime = useCallback(() => {
    const player = playerRef.current
    if (!player) return 0
    if (transcodeRef.current) {
      const tech = player.tech(true) as unknown as { currentTime?: () => number }
      return offsetRef.current + (tech?.currentTime ? tech.currentTime() : 0)
    }
    return player.currentTime() ?? 0
  }, [])

  useImperativeHandle(ref, () => ({
    togglePlay: () => {
      const player = playerRef.current
      if (!player) return
      if (player.paused()) playSafe(player)
      else player.pause()
    },
    seekBy: (delta: number) => {
      const player = playerRef.current
      if (!player) return
      const target = Math.max(0, readAbsTime() + delta)
      player.currentTime(target)
    },
    changeVolumeBy: (delta: number) => {
      const player = playerRef.current
      if (!player) return
      player.volume(Math.min(1, Math.max(0, (player.volume() ?? 1) + delta)))
    },
    toggleMute: () => {
      const player = playerRef.current
      if (!player) return
      player.muted(!player.muted())
    },
    toggleFullscreen: () => {
      const player = playerRef.current
      if (!player) return
      if (player.isFullscreen()) player.exitFullscreen()
      else player.requestFullscreen()
    },
    captureScreenshot: () => {
      const player = playerRef.current
      const tech = player?.tech(true) as unknown as { el?: () => HTMLVideoElement }
      const videoEl = tech?.el ? tech.el() : null
      if (!videoEl || !videoEl.videoWidth) {
        showNotice('截图失败')
        return
      }
      try {
        const canvas = document.createElement('canvas')
        canvas.width = videoEl.videoWidth
        canvas.height = videoEl.videoHeight
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('canvas context unavailable')
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height)
        canvas.toBlob(blob => {
          if (!blob) return
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = screenshotName(videoRef.current, readAbsTime())
          a.click()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
          showNotice('已保存截图')
        }, 'image/png')
      } catch {
        showNotice('截图失败')
      }
    },
    getCurrentTime: readAbsTime,
  }), [readAbsTime, showNotice])

  // 播放器生命周期：切视频 / 重试 / 强制转码时重建（video.js 实例与 <video-js> 节点一起销毁）
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let disposed = false
    let player: VjsPlayer | null = null
    let onDocMove: ((event: MouseEvent) => void) | null = null
    let onDocLeave: (() => void) | null = null
    let onProgressMove: ((event: MouseEvent) => void) | null = null
    let onProgressLeave: (() => void) | null = null
    let progressControl: Element | null = null

    setLoading(true)
    setError(null)
    setBlocked(false)
    setPreview(null)

    const path = video.path
    const startAt = Math.max(0, startTimeRef.current || 0)
    offsetRef.current = Math.floor(startAt)
    pendingSeekRef.current = null
    resumePlayRef.current = false
    transcodeRef.current = false
    durationRef.current = 0

    const setup = (info: StreamInfo | null) => {
      if (disposed) return
      const needsTranscode = !!info?.needsTranscode
      if (needsTranscode && !autoTranscode && !forceTranscode) {
        setBlocked(true)
        setLoading(false)
        return
      }
      transcodeRef.current = needsTranscode
      durationRef.current = info?.duration || 0

      const el = document.createElement('video-js')
      el.classList.add('vjs-big-play-centered')
      container.appendChild(el)
      player = videojs(el, {
        controls: true,
        autoplay: true,
        preload: 'auto',
        fill: true,
        playsinline: true,
        poster: videoRef.current.thumbnail ?? undefined,
        userActions: { hotkeys: false },
        controlBar: {
          pictureInPictureToggle: false,
          fullscreenToggle: false,
          playbackRateMenuButton: false,
          remainingTimeDisplay: false,
        },
      })
      playerRef.current = player
      const current = player

      // 控制条底部热区：鼠标在底部才显示；键盘不会触发（见 overlay 的快捷键处理）
      onDocMove = (event: MouseEvent) => {
        const shell = rootRef.current
        if (!shell || !current.el()) return
        const rect = shell.getBoundingClientRect()
        const inBottom =
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.bottom - CONTROL_BOTTOM_ZONE &&
          event.clientY <= rect.bottom
        current.el().classList.toggle('boss-controls-visible', inBottom)
        if (!inBottom) setPreview(null)
      }
      onDocLeave = () => {
        if (!current.el()) return
        current.el().classList.remove('boss-controls-visible')
        setPreview(null)
      }
      document.addEventListener('mousemove', onDocMove, { passive: true })
      document.addEventListener('mouseleave', onDocLeave)

      current.ready(() => {
        if (disposed) return
        current.volume(loadVolume())
        current.on('volumechange', () => saveVolume(current.volume() ?? 1))
        current.on('waiting', () => setLoading(true))
        current.on('playing', () => setLoading(false))
        current.on('canplay', () => {
          setLoading(false)
          if (resumePlayRef.current) {
            resumePlayRef.current = false
            playSafe(current)
          }
        })
        current.on('error', () => {
          setError('视频加载失败，试试用默认播放器打开')
          setLoading(false)
        })
        current.on('ended', () => endedRef.current?.())
        current.on('timeupdate', () => {
          const time = readAbsTime()
          if (Number.isFinite(time) && time >= 0) progressRef.current?.(time)
        })

        if (needsTranscode) {
          installTranscodeShim(current, {
            duration: durationRef.current,
            offsetRef,
            pendingSeekRef,
            playlistPath: path,
            onReload: () => {
              resumePlayRef.current = !current.paused()
              setLoading(true)
            },
            onSourceChange: src => current.src({ src, type: 'video/mp4' }),
          })
        }

        // 进度条悬浮帧预览（JavBoss 的 seek 预览移植）
        progressControl = current.el().querySelector('.vjs-progress-control')
        if (progressControl) {
          onProgressMove = (event: MouseEvent) => {
            const shell = rootRef.current
            const seekBar = progressControl?.querySelector('.vjs-progress-holder')
            if (!shell || !seekBar) return
            const rect = seekBar.getBoundingClientRect()
            const shellRect = shell.getBoundingClientRect()
            const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
            const duration = current.duration() ?? 0
            if (!Number.isFinite(duration) || duration <= 0) return
            setPreview({ x: event.clientX - shellRect.left, time: ratio * duration })
          }
          onProgressLeave = () => setPreview(null)
          progressControl.addEventListener('mousemove', onProgressMove as EventListener)
          progressControl.addEventListener('mouseleave', onProgressLeave)
        }

        if (needsTranscode) {
          current.src({ src: getTranscodeUrl(path, offsetRef.current), type: 'video/mp4' })
        } else {
          // 显式给 type：video.js 需要靠类型选 tech；URL 是 /api/stream?path=... 没有扩展名，
          // 不传 type 时 video.js 会当成「没有可播放的 source」直接报错
          current.src({ src: getStreamUrl(videoRef.current), type: 'video/mp4' })
          current.one('loadedmetadata', () => {
            const duration = current.duration() ?? 0
            if (startAt > 0.5 && Number.isFinite(duration) && duration > startAt) {
              current.currentTime(startAt)
            }
          })
        }
        playSafe(current)
      })
    }

    getStreamInfo(path).then(setup).catch(() => setup(null))

    return () => {
      disposed = true
      if (onDocMove) document.removeEventListener('mousemove', onDocMove)
      if (onDocLeave) document.removeEventListener('mouseleave', onDocLeave)
      if (progressControl && onProgressMove) {
        progressControl.removeEventListener('mousemove', onProgressMove as EventListener)
      }
      if (progressControl && onProgressLeave) {
        progressControl.removeEventListener('mouseleave', onProgressLeave)
      }
      try {
        player?.dispose()
      } catch {
        /* 已销毁 */
      }
      playerRef.current = null
    }
    // video.path 变化 / 手动重试 / 用户强制转码时才重建播放器
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video.path, retryNonce, forceTranscode, autoTranscode, readAbsTime])

  useEffect(() => () => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
  }, [])

  const previewUrl = video.path && preview
    ? `${API_BASE}/api/frame?path=${encodeURIComponent(video.path)}&t=${Math.round(preview.time)}`
    : ''

  return (
    <div ref={rootRef} className={`player-shell ${loading && !error && !blocked ? 'player-starting' : ''}`}>
      <div ref={containerRef} data-vjs-player className="h-full w-full" />

      {preview && previewUrl && (
        <div className="boss-preview" style={{ left: `clamp(96px, ${preview.x}px, calc(100% - 96px))` }}>
          <img src={previewUrl} alt="" draggable={false} />
          <span>{formatDuration(preview.time)}</span>
        </div>
      )}

      {notice && (
        <div className="boss-notice absolute left-3 top-3 z-20 px-3 py-1.5 text-sm font-medium">
          {notice}
        </div>
      )}

      {loading && !error && !blocked && (
        <div className="boss-loading">
          <span className="text-sm text-slate-300">正在加载视频…</span>
        </div>
      )}

      {blocked && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 px-6 text-center">
          <p className="text-sm text-white/80">浏览器无法直接播放此格式</p>
          <p className="mt-1 text-xs text-white/40">自动转码已关闭（可在「设置」里打开）</p>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => externalRef.current?.()}
              className="rounded-lg bg-blue-600/80 px-4 py-2 text-sm text-white transition-colors hover:bg-blue-600"
            >
              用默认播放器打开
            </button>
            <button
              type="button"
              onClick={() => setForceTranscode(true)}
              className="rounded-lg bg-white/10 px-4 py-2 text-sm text-white/80 transition-colors hover:bg-white/20"
            >
              仍要转码播放
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 px-6 text-center">
          <p className="text-sm text-white/80">{error}</p>
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRetryNonce(n => n + 1)}
              className="rounded-lg bg-white/10 px-4 py-2 text-sm text-white/80 transition-colors hover:bg-white/20"
            >
              重试
            </button>
            <button
              type="button"
              onClick={() => externalRef.current?.()}
              className="rounded-lg bg-blue-600/80 px-4 py-2 text-sm text-white transition-colors hover:bg-blue-600"
            >
              用默认播放器打开
            </button>
          </div>
        </div>
      )}
    </div>
  )
})
