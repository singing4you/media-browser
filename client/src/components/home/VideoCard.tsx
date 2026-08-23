import { useState, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { FolderOpen, Trash2 } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { showInExplorer } from '../../api'
import { getStreamUrl } from '../../lib/media-utils'
import { type VideoItem } from '../../lib/mappers'
import normalizePath from 'normalize-path'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu'
import { TagSubMenu } from './TagSubMenu'

// 文件大小格式化（字节 → KB/MB/GB）
function formatSize(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`
  return `${Math.round(bytes / 1024)} KB`
}

export function VideoCard({ video }: { video: VideoItem }) {
  const { selectVideo, deleteVideo, addVideoTag, removeVideoTag, availableTags } = useMediaStore()
  const navigate = useNavigate()
  const [playPreview, setPlayPreview] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const thumbnailUrl = video.thumbnail
    ? (video.thumbnail.startsWith('http') ? video.thumbnail : `${window.location.origin}${video.thumbnail}`)
    : null
  const duration = video.metadataLoaded ? video.duration : (video.duration || '--:--')
  const videoDir = (() => {
    const normalized = normalizePath(video.path)
    const lastSlash = normalized.lastIndexOf('/')
    return lastSlash > 0 ? normalized.substring(0, lastSlash) : normalized
  })()
  // 短于 60 秒的视频标记为 SHORTS
  const isShort = video.durationSeconds > 0 && video.durationSeconds <= 60

  const handleMouseEnter = useCallback(() => {
    // 悬浮稍候再自动播放（静音），避免快速划过触发加载
    playTimerRef.current = setTimeout(() => setPlayPreview(true), 400)
  }, [])

  const handleMouseLeave = useCallback(() => {
    if (playTimerRef.current) clearTimeout(playTimerRef.current)
    setPlayPreview(false)
  }, [])

  const handleClick = () => {
    selectVideo(video)
    navigate(`/watch/${video.id}`)
  }

  // meta 行：所在目录 · 大小 · 日期
  const metaLine = [videoDir, formatSize(video.size), video.uploadDate].filter(Boolean).join(' · ')

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <motion.div
          ref={cardRef}
          className="group cursor-pointer"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onClick={handleClick}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.25 }}
        >
          <div
            className="relative rounded-xl overflow-hidden bg-neutral-800 transition-shadow duration-300 group-hover:shadow-lg group-hover:shadow-black/50"
            style={{ aspectRatio: '16/9' }}
          >
            {thumbnailUrl && (
              <img
                src={thumbnailUrl}
                alt={video.title}
                className="absolute inset-0 w-full h-full object-cover"
                loading="lazy"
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
        </motion.div>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-44">
        <TagSubMenu
          assignedTags={video.tags}
          availableTags={availableTags.map(t => t.name)}
          onAdd={tag => addVideoTag(video.path, tag)}
          onRemove={tag => removeVideoTag(video.path, tag)}
        />
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => showInExplorer(video.path)}>
          <FolderOpen />
          打开所在位置
        </ContextMenuItem>
        <ContextMenuItem
          variant="destructive"
          onSelect={async () => {
            if (window.confirm(`确定要删除 "${video.title}" 吗？\n此操作将永久删除文件，无法恢复。`)) {
              await deleteVideo(video.path)
            }
          }}
        >
          <Trash2 />
          删除
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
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
