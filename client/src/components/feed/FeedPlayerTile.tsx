// 推荐流的"小播放器"卡片：外观/交互与主推播放器一致，只是按网格列宽/侧栏高度缩放。
// 内容区完全交给 <HeroPlayer variant="tile">（悬停静音预览、底部缩小版控制条、点击开全屏），
// 这里只补网格卡片需要的：右键菜单、多选勾选、收藏爱心、选中高亮。
import { motion } from 'framer-motion'
import { Check, Heart } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { type VideoItem } from '../../lib/mappers'
import { HeroPlayer } from './HeroPlayer'
import { MediaContextMenu } from '../home/MediaContextMenu'

interface FeedPlayerTileProps {
  video: VideoItem
  // 是否允许悬停预览（关闭自动解码 / 多选模式时为 false）
  previewEnabled?: boolean
  // 侧栏位：填满父容器高度（不强制 16:9），画面 object-cover
  compact?: boolean
  startTime?: number
  onOpen: (video: VideoItem, startTime?: number) => void
  // 多选（与 VideoCard 一致）：多选模式下点击只切换选中；Ctrl/⌘+点击任意模式也能快速多选
  selectionMode?: boolean
  selected?: boolean
  onToggleSelect?: () => void
}

export function FeedPlayerTile({
  video,
  previewEnabled = true,
  compact = false,
  startTime = 0,
  onOpen,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: FeedPlayerTileProps) {
  const { setVideoFavorites } = useMediaStore()
  const showCheckbox = !!onToggleSelect && (selectionMode || selected)

  // 多选点击：Ctrl/⌘+点击（任意模式）或处于多选模式 → 只切换选中，不打开播放层。
  // 用捕获阶段拦截，保证先于 HeroPlayer 的"点击画面打开"处理；按钮/控制条保持原有点击行为。
  const handleClickCapture = (e: React.MouseEvent) => {
    if (!onToggleSelect) return
    const target = e.target as HTMLElement
    if (target.closest('button, a, input, [data-no-open]')) return
    if (selectionMode || e.ctrlKey || e.metaKey) {
      e.preventDefault()
      e.stopPropagation()
      onToggleSelect()
    }
  }

  return (
    <MediaContextMenu kind="video" path={video.path}>
      <motion.div
        className={`group cursor-pointer min-w-0${compact ? ' h-full min-h-0 flex' : ''}`}
        data-select-path={video.path}
        onClickCapture={handleClickCapture}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.25 }}
      >
        <div
          className={`relative min-w-0 w-full rounded-xl overflow-hidden bg-neutral-800${
            selected ? ' ring-2 ring-blue-500/80 brightness-110' : ''
          }${compact ? ' h-full min-h-0' : ''}`}
          style={compact ? undefined : { aspectRatio: '16/9' }}
        >
          <HeroPlayer
            video={video}
            variant="tile"
            previewEnabled={previewEnabled}
            startTime={startTime}
            onOpen={onOpen}
          />

          {/* 收藏：右上角；多选勾选框出现时左移让位 */}
          <button
            onClick={e => { e.stopPropagation(); void setVideoFavorites([video.path], !video.isFavorite) }}
            title={video.isFavorite ? '取消收藏' : '收藏'}
            aria-label={video.isFavorite ? '取消收藏' : '收藏'}
            style={{ right: showCheckbox ? 36 : 8 }}
            className={`absolute top-2 z-20 w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
              video.isFavorite
                ? 'bg-black/40 text-red-500'
                : 'bg-black/35 text-white/70 hover:text-red-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100'
            }`}
          >
            <Heart className="w-4 h-4" fill={video.isFavorite ? 'currentColor' : 'none'} />
          </button>

          {/* 多选勾选框：右上角；点击由整张卡片处理，这里纯展示用 pointer-events-none */}
          {showCheckbox && (
            <div
              className={`absolute top-2 right-2 z-20 w-5 h-5 rounded-md border flex items-center justify-center pointer-events-none transition-colors duration-150 ${
                selected ? 'bg-blue-500 border-blue-400 text-white' : 'bg-black/40 border-white/60'
              }`}
              aria-hidden="true"
            >
              {selected && <Check className="w-3 h-3" strokeWidth={3} />}
            </div>
          )}
        </div>
      </motion.div>
    </MediaContextMenu>
  )
}
