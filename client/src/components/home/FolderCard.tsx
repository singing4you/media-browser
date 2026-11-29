import { motion } from 'framer-motion'
import { Image as ImageIcon, FolderOpen, Check, Heart } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { showInExplorer } from '../../api'
import { type ImageFolderInfo } from '../../api/types'
import { MediaContextMenu } from './MediaContextMenu'

interface FolderCardProps {
  folder: ImageFolderInfo
  // 多选（仅图库网格传）：多选模式下点击卡片只切换选中；Ctrl/⌘+点击任意卡片也能快速多选。
  // 不传 onToggleSelect 时卡片行为与之前完全一致（点击进入文件夹）。
  selectionMode?: boolean
  selected?: boolean
  onToggleSelect?: () => void
}

// 图片文件夹卡片：16:9 封面 + 数量角标 + 标题/路径 + 标签 chips（点击筛选）。
// 右键菜单由视频/文件夹共用的 MediaContextMenu 提供（与视频卡片结构完全一致）。
export function FolderCard({ folder, selectionMode = false, selected = false, onToggleSelect }: FolderCardProps) {
  const { folderTagsMap, toggleTagFilter, setImageFolder, setFolderFavorites } = useMediaStore()

  const folderTags = folderTagsMap[folder.path] || []

  const handleClick = (e: React.MouseEvent) => {
    // 多选：Ctrl/⌘+点击（任意模式）或已处于多选模式 → 只切换选中，不进入文件夹
    if (onToggleSelect && (selectionMode || e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      onToggleSelect()
      return
    }
    // 进入文件夹，沿用旧版图片浏览（ImageCard / ImageLightbox）
    setImageFolder(folder.path)
  }

  return (
    <MediaContextMenu kind="folder" path={folder.path}>
      <motion.div
        // min-w-0：长路径不可断行时 min-content 会把卡片撑出网格轨道（与 VideoCard 同因）
        className="group cursor-pointer min-w-0"
        data-select-path={folder.path}
        onClick={handleClick}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        whileHover={{ y: -2 }}
        transition={{ duration: 0.25 }}
      >
        <div
          className={`relative rounded-xl overflow-hidden bg-neutral-800 transition-shadow duration-300 group-hover:shadow-lg group-hover:shadow-black/50${selected ? ' ring-2 ring-blue-500/80 brightness-110' : ''}`}
          style={{ aspectRatio: '16/9' }}
        >
          {folder.thumbnail ? (
            <img
              src={folder.thumbnail}
              alt={folder.name}
              className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
              loading="lazy"
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center">
              <ImageIcon className="w-8 h-8 text-white/20" />
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-black/10 pointer-events-none" />

          {/* 数量角标：右下角（多选勾选框在右上角，互不遮挡） */}
          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/80 text-white/90 tabular-nums z-10 pointer-events-none">
            {folder.count} 张
          </span>

          {/* 收藏：封面左下角（避让右下数量角标）；不触发卡片点击（进入文件夹/多选） */}
          <button
            onClick={e => { e.stopPropagation(); void setFolderFavorites([folder.path], !folder.isFavorite) }}
            title={folder.isFavorite ? '取消收藏' : '收藏'}
            aria-label={folder.isFavorite ? '取消收藏' : '收藏'}
            className={`absolute bottom-2 left-2 z-10 w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
              folder.isFavorite
                ? 'bg-black/40 text-red-500'
                : 'bg-black/35 text-white/70 hover:text-red-400 opacity-100 sm:opacity-0 sm:group-hover:opacity-100'
            }`}
          >
            <Heart className="w-4 h-4" fill={folder.isFavorite ? 'currentColor' : 'none'} />
          </button>

          {/* 多选勾选框：与 VideoCard 一致，多选模式或已选中时才显示；点击由整张卡片处理，
              这里纯展示用 pointer-events-none，避免嵌套按钮吞掉点击 */}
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
        </div>

        <div className="mt-2 px-0.5">
          <h3 className="text-[13px] font-medium text-white/90 leading-snug group-hover:text-white transition-colors line-clamp-2">
            {folder.name}
          </h3>
          <div className="flex items-center gap-1.5 mt-1">
            <p className="text-[11px] text-white/35 truncate flex-1" title={folder.path}>
              {folder.path}
            </p>
            <button
              onClick={e => { e.stopPropagation(); showInExplorer(folder.path, true) }}
              className="shrink-0 w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-white/40 hover:text-white/70 transition-colors"
              title="打开所在位置"
            >
              <FolderOpen className="w-3 h-3" />
            </button>
          </div>
          {folderTags.length > 0 && (
            <div className="flex items-center flex-wrap gap-x-1.5 gap-y-1 mt-1.5">
              {folderTags.slice(0, 3).map(tag => (
                <button
                  key={tag}
                  type="button"
                  onClick={e => { e.stopPropagation(); toggleTagFilter(tag) }}
                  title={`按标签筛选：${tag}`}
                  className="px-1.5 py-0.5 rounded text-[9px] bg-white/[0.06] text-white/40 hover:bg-white/[0.12] hover:text-white/70 transition-colors"
                >
                  {tag}
                </button>
              ))}
              {folderTags.length > 3 && (
                <span className="text-[9px] text-white/30">+{folderTags.length - 3}</span>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </MediaContextMenu>
  )
}
