import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useMediaStore } from '../../lib/MediaContext'
import { openExplorer, getStreamUrl, type VideoItem, type MediaFile } from '../../lib/media-adapter'

// 文件大小格式化（字节 → KB/MB/GB）
function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

export function VideoCard({ video }: { video: VideoItem }) {
  const { selectVideo, deleteVideo } = useMediaStore()
  const navigate = useNavigate()
  const [hovered, setHovered] = useState(false)
  const [playPreview, setPlayPreview] = useState(false)
  const [hoverFrameIndex, setHoverFrameIndex] = useState(0)
  const cardRef = useRef<HTMLDivElement>(null)
  const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)

  const thumbnailUrl = video.thumbnail
    ? (video.thumbnail.startsWith('http') ? video.thumbnail : `${window.location.origin}${video.thumbnail}`)
    : null
  const duration = video.metadataLoaded ? video.duration : (video.duration || '--:--')
  const videoDir = (() => {
    const normalized = video.path.replace(/\\/g, '/')
    const lastSlash = normalized.lastIndexOf('/')
    return lastSlash > 0 ? normalized.substring(0, lastSlash) : normalized
  })()
  // 短于 60 秒的视频标记为 SHORTS
  const isShort = video.durationSeconds > 0 && video.durationSeconds <= 60

  // 解析 previewFrames: "hash:count" 格式
  const previewFramesData = (() => {
    if (!video.previewFrames) return null
    const [hash, countStr] = video.previewFrames.split(':')
    const count = parseInt(countStr, 10)
    if (!hash || !count) return null
    return {
      baseUrl: `/thumbnails/clips/${hash}`,
      count,
      frames: Array.from({ length: count }, (_, i) => `/thumbnails/clips/${hash}/${i}.jpg`)
    }
  })()

  const handleMouseEnter = useCallback(() => {
    setHovered(true)
    // 悬浮稍候再自动播放（静音），避免快速划过触发加载
    playTimerRef.current = setTimeout(() => setPlayPreview(true), 400)
  }, [])

  const handleMouseLeave = useCallback(() => {
    if (playTimerRef.current) clearTimeout(playTimerRef.current)
    setHovered(false)
    setPlayPreview(false)
    setHoverFrameIndex(0)
  }, [])

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!previewFramesData || !cardRef.current) return
    const rect = cardRef.current.getBoundingClientRect()
    const x = e.clientX - rect.left
    const ratio = Math.max(0, Math.min(1, x / rect.width))
    setHoverFrameIndex(Math.floor(ratio * (previewFramesData.count - 1)))
  }, [previewFramesData])

  const handleClick = () => {
    if (contextMenu) { setContextMenu(null); return }
    selectVideo(video)
    navigate(`/watch/${video.id}`)
  }

  // meta 行：所在目录 · 大小 · 日期
  const metaLine = [videoDir, formatSize(video.size), video.uploadDate].filter(Boolean).join(' · ')

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return
    const handler = () => setContextMenu(null)
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [contextMenu])

  return (
    <motion.div
      ref={cardRef}
      className="group cursor-pointer"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onMouseMove={handleMouseMove}
      onClick={handleClick}
      onContextMenu={(e) => { e.preventDefault(); setContextMenu({ x: e.clientX, y: e.clientY }) }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.25 }}
    >
      <div
        className="relative rounded-xl overflow-hidden bg-neutral-800 transition-shadow duration-300 group-hover:shadow-lg group-hover:shadow-black/50"
        style={{ aspectRatio: '16/9' }}
      >
        {thumbnailUrl ? (
          <img
            src={thumbnailUrl}
            alt={video.title}
            className="absolute inset-0 w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <>
            <div className={`absolute inset-0 bg-gradient-to-br ${video.thumbnailGradient}`} />
            <div className="absolute inset-0" style={{ background: video.thumbnailPattern || 'none' }} />
          </>
        )}

        {/* 悬停预览帧: 根据鼠标 X 位置切换对应的截图（自动播放前的即时反馈） */}
        {previewFramesData && hovered && !playPreview && (
          <img
            src={previewFramesData.frames[hoverFrameIndex]}
            alt={`预览 ${hoverFrameIndex + 1}/${previewFramesData.count}`}
            className="absolute inset-0 w-full h-full object-cover transition-opacity duration-200 z-[5]"
          />
        )}

        {/* 悬停自动播放（静音循环，YouTube 式预览） */}
        {playPreview && (
          <video
            src={getStreamUrl(video)}
            className="absolute inset-0 w-full h-full object-cover z-[6]"
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
          />
        )}

        {/* 悬停预览进度条 */}
        {previewFramesData && hovered && !playPreview && (
          <div className="absolute bottom-0 left-0 right-0 z-10">
            <div className="h-0.5 bg-white/20">
              <div
                className="h-full bg-red-500 transition-all duration-75"
                style={{ width: `${((hoverFrameIndex + 1) / previewFramesData.count) * 100}%` }}
              />
            </div>
          </div>
        )}

        <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/10 pointer-events-none" />

        {/* 无缩略图时在封面上显示标题 */}
        {!thumbnailUrl && (
          <div className="absolute bottom-0 left-0 right-0 p-2.5 bg-gradient-to-t from-black/70 via-black/20 to-transparent pointer-events-none">
            <h3 className="text-[12px] font-medium text-white/90 line-clamp-1 leading-tight">{video.title}</h3>
          </div>
        )}

        {isShort && (
          <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-red-600 text-[9px] font-bold uppercase tracking-wider">
            SHORTS
          </div>
        )}

        <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/80 text-white/90 font-mono tabular-nums z-10">
          {duration}
        </span>
      </div>

      <div className="mt-2 px-0.5">
        <h3 className="text-[13px] font-medium text-white/90 line-clamp-2 leading-snug group-hover:text-white transition-colors">
          {video.title}
        </h3>
        <p className="text-[11px] text-white/35 mt-1 truncate" title={metaLine}>
          {metaLine}
        </p>
        {video.tags.length > 0 && (
          <div className="flex items-center flex-wrap gap-x-1.5 gap-y-1 mt-1.5">
            {video.tags.slice(0, 3).map(tag => (
              <span
                key={tag}
                className="px-1.5 py-0.5 rounded text-[9px] bg-white/[0.06] text-white/40"
              >
                {tag}
              </span>
            ))}
            {video.tags.length > 3 && (
              <span className="text-[9px] text-white/30">+{video.tags.length - 3}</span>
            )}
          </div>
        )}
      </div>

      {/* Video context menu - always rendered for instant popup */}
      <div
        className={`fixed z-[9999] min-w-[140px] bg-[#1a1a1a] border border-white/[0.08] rounded-lg shadow-2xl overflow-hidden py-1 transition-opacity duration-75 ${contextMenu ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        style={{ left: contextMenu?.x || -999, top: contextMenu?.y || -999 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
           onClick={async () => {
             setContextMenu(null)
             await openExplorer(video as unknown as MediaFile)
           }}
           className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/[0.08] transition-colors"
         >
           打开所在位置
         </button>
        <button
          onClick={async () => {
            setContextMenu(null)
            if (window.confirm(`确定要删除 "${video.title}" 吗？\n此操作将永久删除文件，无法恢复。`)) {
              await deleteVideo(video.path)
            }
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-400/80 hover:bg-white/[0.08] transition-colors"
        >
          删除
        </button>
      </div>
    </motion.div>
  )
}

export function VideoCardSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="rounded-xl bg-white/[0.06]" style={{ aspectRatio: '16/9' }} />
      <div className="mt-2 px-0.5">
        <div className="h-3 w-11/12 rounded bg-white/[0.06]" />
        <div className="h-3 w-2/3 rounded bg-white/[0.06] mt-1.5" />
        <div className="h-2.5 w-1/2 rounded bg-white/[0.04] mt-2" />
      </div>
    </div>
  )
}
