import { useState, useRef, useCallback, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { FolderOpen, ExternalLink, Check, Heart } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { openFile, showInExplorer, getStreamInfo } from '../../api'
import { getStreamUrl } from '../../lib/media-utils'
import { type VideoItem } from '../../lib/mappers'
import { MediaContextMenu } from './MediaContextMenu'

interface VideoCardProps {
  video: VideoItem
  previewEnabled?: boolean
  compact?: boolean
  startTime?: number
  onOpen?: (video: VideoItem, startTime?: number) => void
  // 多选（仅经典网格传）：多选模式下点击卡片只切换选中；Ctrl/⌘+点击任意卡片也能快速多选。
  // 不传 onToggleSelect 时（推荐流）卡片行为与之前完全一致。
  selectionMode?: boolean
  selected?: boolean
  onToggleSelect?: () => void
}

export function VideoCard({ video, previewEnabled = true, compact = false, startTime = 0, onOpen, selectionMode = false, selected = false, onToggleSelect }: VideoCardProps) {
  const { selectVideo, setVideoFavorites } = useMediaStore()
  const navigate = useNavigate()
  const [playPreview, setPlayPreview] = useState(false)
  const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const previewRef = useRef<HTMLVideoElement>(null)

  // video.thumbnail 已在 mappers 层补全为绝对地址
  const thumbnailUrl = video.thumbnail ?? null
  const duration = video.metadataLoaded ? video.duration : (video.duration || '--:--')
  // 短于 60 秒的视频标记为 SHORTS
  const isShort = video.durationSeconds > 0 && video.durationSeconds <= 60

  const handleMouseEnter = useCallback(() => {
    if (!previewEnabled) return
    // 悬浮即预热编码探测（客户端会话级缓存）：点击全屏时立即选对直解/转码流，避免二次加载
    getStreamInfo(video.path).catch(() => {})
    // 悬浮稍候再自动播放（静音），避免快速划过触发加载
    playTimerRef.current = setTimeout(() => setPlayPreview(true), 400)
  }, [previewEnabled, video.path])

  const handleMouseLeave = useCallback(() => {
    if (playTimerRef.current) clearTimeout(playTimerRef.current)
    setPlayPreview(false)
  }, [])

  // 进入多选 / 关闭自动解码时，立即停掉正在播的悬停预览：
  // previewEnabled 只挡住「新的」悬停，鼠标停在卡片上切到多选时预览会继续播
  useEffect(() => {
    if (previewEnabled) return
    if (playTimerRef.current) clearTimeout(playTimerRef.current)
    setPlayPreview(false)
  }, [previewEnabled])

  const handleClick = (e: React.MouseEvent) => {
    // 多选：Ctrl/⌘+点击（任意模式）或已处于多选模式 → 只切换选中，不打开视频
    if (onToggleSelect && (selectionMode || e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      onToggleSelect()
      return
    }
    // 推荐流（抖音式）：由父层接管点击——打开全屏沉浸播放层，不跳转旧 Watch 页；
    // 带上悬停预览的播放进度（含拖动后的位置），全屏里接着播
    if (onOpen) {
      onOpen(video, previewRef.current?.currentTime ?? 0)
      return
    }
    selectVideo(video)
    navigate(`/watch/${video.id}`)
  }

  return (
    // 右键菜单由视频/文件夹共用的 MediaContextMenu 提供（结构与图片文件夹完全一致）
    <MediaContextMenu kind="video" path={video.path}>
      <motion.div
        // min-w-0：目录路径等长串不可断行时 min-content 会超过网格轨道，
        // 默认 min-width:auto 会把卡片撑出右边界（表现为"没有右边距/文字跑到外面"）
        className={`group cursor-pointer min-w-0${compact ? ' h-full min-h-0 flex flex-col' : ''}`}
        data-select-path={video.path}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onClick={handleClick}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.25 }}
      >
        {/* compact（推荐流侧栏）：缩略图弹性填满行高，object-cover 裁切，保证两张卡片精确贴合主推位高度 */}
        <div
          className={`relative rounded-xl overflow-hidden bg-neutral-800 transition-shadow duration-300 group-hover:shadow-lg group-hover:shadow-black/50${selected ? ' ring-2 ring-blue-500/80 brightness-110' : ''}${compact ? ' flex-1 min-h-0' : ''}`}
          style={compact ? undefined : { aspectRatio: '16/9' }}
        >
          {thumbnailUrl && (
            <img
              src={thumbnailUrl}
              alt={video.title}
              className="absolute inset-0 w-full h-full object-cover"
              loading="lazy"
            />
          )}

          {/* 悬停自动播放（静音循环，YouTube 式预览）；ref 用于点击全屏时带出播放进度 */}
          {playPreview && (
            <video
              ref={previewRef}
              src={getStreamUrl(video)}
              className="absolute inset-0 w-full h-full object-cover z-[6]"
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              onLoadedMetadata={e => {
                // 全屏层关闭回传的进度：悬停预览从该位置起播
                const v = e.currentTarget
                if (startTime > 0 && isFinite(v.duration) && v.duration > 0) {
                  v.currentTime = Math.min(startTime, v.duration)
                }
              }}
            />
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

          {/* 多选勾选框：右上角（SHORTS 在左上、时长在右下，互不遮挡）。
              点击由整张卡片处理，这里纯展示用 pointer-events-none，避免嵌套按钮吞掉点击 */}
          {onToggleSelect && (selectionMode || selected) && (
            <div
              className={`absolute top-2 right-2 z-20 w-5 h-5 rounded-md border flex items-center justify-center pointer-events-none transition-colors duration-150 ${
                selected ? 'bg-blue-500 border-blue-400 text-white' : 'bg-black/40 border-white/60'
              }`}
              aria-hidden="true"
            >
              {selected && <Check className="w-3 h-3" strokeWidth={3} />}
            </div>
          )}

          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/80 text-white/90 font-mono tabular-nums z-10">
            {duration}
          </span>

          {/* 收藏：不触发卡片点击（打开视频/多选） */}
          <button
            onClick={e => { e.stopPropagation(); void setVideoFavorites([video.path], !video.isFavorite) }}
            title={video.isFavorite ? '取消收藏' : '收藏'}
            aria-label={video.isFavorite ? '取消收藏' : '收藏'}
            className={`absolute bottom-2 left-2 z-10 w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
              video.isFavorite
                ? 'bg-black/40 text-red-500'
                : 'bg-black/35 text-white/70 hover:text-red-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100'
            }`}
          >
            <Heart className="w-4 h-4" fill={video.isFavorite ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className={`mt-2 px-0.5${compact ? ' shrink-0' : ''}`}>
          <h3 className={`text-[13px] font-medium text-white/90 leading-snug group-hover:text-white transition-colors ${compact ? 'line-clamp-1' : 'line-clamp-2'}`}>
            {video.title}
          </h3>
          <div className="flex items-center gap-1.5 mt-1">
            <p className="text-[11px] text-white/35 truncate flex-1" title={video.path}>
              {video.path}
            </p>
            <button
              onClick={e => { e.stopPropagation(); showInExplorer(video.path) }}
              className="shrink-0 w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-white/40 hover:text-white/70 transition-colors"
              title="打开所在位置"
            >
              <FolderOpen className="w-3 h-3" />
            </button>
            <button
              onClick={e => { e.stopPropagation(); openFile(video.path) }}
              className="shrink-0 w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-white/40 hover:text-white/70 transition-colors"
              title="用外部播放器打开"
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
          {!compact && video.tags.length > 0 && (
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
      </motion.div>
    </MediaContextMenu>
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
