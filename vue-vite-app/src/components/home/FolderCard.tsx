import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Image as ImageIcon } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { openFolderInExplorer, deleteFileOrFolder, type ImageFolderInfo } from '../../lib/media-adapter'

// 图片文件夹卡片：封面、count 角标、标签增删、右键菜单（打开/删除）
export function FolderCard({ folder }: { folder: ImageFolderInfo }) {
  const { folderTagsMap, tagFilter, setTagFilter, addFolderTag, removeFolderTag, setImageFolder, availableTags, triggerScan } = useMediaStore()
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const [tagAdding, setTagAdding] = useState(false)
  const [tagInputValue, setTagInputValue] = useState('')

  const folderTags = folderTagsMap[folder.path] || []

  // Close context menu on outside click
  useEffect(() => {
    if (!contextMenu) return
    const handler = () => setContextMenu(null)
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [contextMenu])

  return (
    <motion.div
      className="group aspect-square rounded-xl overflow-hidden bg-neutral-800 hover:bg-neutral-700/80 transition-all relative hover:shadow-lg hover:shadow-black/40"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.25 }}
      title={folder.path}
      onContextMenu={(e) => { e.preventDefault(); setContextMenu({ x: e.clientX, y: e.clientY }) }}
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
          {/* Tag pills */}
          <div className="flex flex-wrap gap-1 mt-1.5">
            {folderTags.slice(0, 3).map(tag => (
              <span
                key={tag}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9px] bg-white/10 text-white/50 group/tagpill"
              >
                <span
                  onClick={(e) => { e.stopPropagation(); setTagFilter(tagFilter === tag ? null : tag) }}
                  className="cursor-pointer hover:text-white transition-colors"
                >
                  {tag}
                </span>
                <button
                  onClick={async (e) => { e.stopPropagation(); await removeFolderTag(folder.path, tag) }}
                  className="opacity-0 group-hover/tagpill:opacity-100 hover:text-red-400 transition-all text-[8px]"
                >
                  ×
                </button>
              </span>
            ))}
            <span
              onClick={(e) => { e.stopPropagation(); setTagAdding(prev => !prev); setTagInputValue('') }}
              className="px-1.5 py-0.5 rounded text-[9px] bg-white/5 text-white/30 hover:bg-white/15 hover:text-white/50 cursor-pointer transition-colors"
            >
              +标签
            </span>
          </div>
          {tagAdding && (
            <div className="mt-1 flex gap-1" onClick={e => e.stopPropagation()}>
              <select
                value=""
                onChange={async (e) => {
                  if (e.target.value) {
                    await addFolderTag(folder.path, e.target.value)
                    setTagAdding(false)
                  }
                }}
                className="flex-1 text-[10px] bg-white/10 text-white rounded px-1 py-0.5 outline-none border border-white/20"
              >
                <option value="">选择...</option>
                {availableTags
                  .filter(t => !folderTags.includes(t.name))
                  .map(t => (
                    <option key={t.name} value={t.name}>{t.name}</option>
                  ))}
              </select>
              <input
                value={tagInputValue}
                onChange={e => setTagInputValue(e.target.value)}
                placeholder="新标签"
                className="w-16 text-[10px] bg-white/10 text-white rounded px-1 py-0.5 outline-none border border-white/20 placeholder:text-white/30"
                onKeyDown={async (e) => {
                  if (e.key === 'Enter' && tagInputValue.trim()) {
                    await addFolderTag(folder.path, tagInputValue.trim())
                    setTagAdding(false)
                    setTagInputValue('')
                  }
                }}
              />
            </div>
          )}
        </div>
      </button>
      {/* count 角标 */}
      <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-black/70 text-white/80 tabular-nums z-10 pointer-events-none">
        {folder.count} 张
      </span>

      {/* Folder context menu - always rendered for instant popup */}
      <div
        className={`fixed z-[9999] min-w-[140px] bg-[#1a1a1a] border border-white/[0.08] rounded-lg shadow-2xl overflow-hidden py-1 transition-opacity duration-75 ${contextMenu ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'}`}
        style={{ left: contextMenu?.x || -999, top: contextMenu?.y || -999 }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={async () => {
            setContextMenu(null)
            await openFolderInExplorer(folder.path)
          }}
          className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/[0.08] transition-colors"
        >
          打开所在位置
        </button>
        <button
          onClick={async () => {
            setContextMenu(null)
            if (window.confirm(`确定要删除文件夹 "${folder.name}" 吗？\n该文件夹下的所有图片将被删除。`)) {
               const ok = await deleteFileOrFolder(folder.path, true)
               if (ok) {
                 triggerScan()
               } else {
                 alert('删除失败，请检查路径: ' + folder.path)
               }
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
