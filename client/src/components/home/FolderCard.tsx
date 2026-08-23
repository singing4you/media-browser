import { motion } from 'framer-motion'
import { Image as ImageIcon, FolderOpen, Trash2 } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { showInExplorer, deleteFileOrFolder } from '../../api'
import { type ImageFolderInfo } from '../../api/types'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
} from '@/components/ui/context-menu'
import { TagSubMenu } from './TagSubMenu'

// 图片文件夹卡片：封面、count 角标、标签 pill（点击筛选）；标签增删走右键菜单「分类」
export function FolderCard({ folder }: { folder: ImageFolderInfo }) {
  const { folderTagsMap, toggleTagFilter, addFolderTag, removeFolderTag, setImageFolder, availableTags, triggerScan } = useMediaStore()

  const folderTags = folderTagsMap[folder.path] || []

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <motion.div
          className="group aspect-square rounded-xl overflow-hidden bg-neutral-800 hover:bg-neutral-700/80 transition-all relative hover:shadow-lg hover:shadow-black/40"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          whileHover={{ y: -2 }}
          transition={{ duration: 0.25 }}
          title={folder.path}
        >
          <button
            onClick={() => setImageFolder(folder.path)}
            className="absolute inset-0 z-0 w-full h-full"
          >
            {folder.thumbnail ? (
              <img
                src={folder.thumbnail}
                alt={folder.name}
                className="w-full h-full object-cover opacity-60 group-hover:opacity-80 transition-opacity"
                loading="lazy"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <ImageIcon className="w-10 h-10 text-white/20" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent pointer-events-none" />
            <div className="absolute bottom-0 left-0 right-0 p-3 text-left">
              <h3 className="text-sm font-medium text-white truncate" title={folder.path}>{folder.name}</h3>
              {folderTags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {folderTags.slice(0, 3).map(tag => (
                    <span
                      key={tag}
                      onClick={(e) => { e.stopPropagation(); toggleTagFilter(tag) }}
                      className="px-1.5 py-0.5 rounded text-[9px] bg-white/10 text-white/50 cursor-pointer hover:text-white transition-colors"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </button>
          {/* count 角标 */}
          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-black/70 text-white/80 tabular-nums z-10 pointer-events-none">
            {folder.count} 张
          </span>
        </motion.div>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-44">
        <TagSubMenu
          assignedTags={folderTags}
          availableTags={availableTags.map(t => t.name)}
          onAdd={tag => addFolderTag(folder.path, tag)}
          onRemove={tag => removeFolderTag(folder.path, tag)}
        />
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => showInExplorer(folder.path, true)}>
          <FolderOpen />
          打开所在位置
        </ContextMenuItem>
        <ContextMenuItem
          variant="destructive"
          onSelect={async () => {
            if (window.confirm(`确定要删除文件夹 "${folder.name}" 吗？\n该文件夹下的所有图片将被删除。`)) {
              const ok = await deleteFileOrFolder(folder.path, true)
              if (ok) {
                triggerScan()
              } else {
                alert('删除失败，请检查路径: ' + folder.path)
              }
            }
          }}
        >
          <Trash2 />
          删除（含全部图片）
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
