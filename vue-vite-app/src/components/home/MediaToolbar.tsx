import { useState, useEffect, useRef } from 'react'
import { useMediaStore, type SortMode } from '../../lib/MediaContext'

const SORT_OPTIONS: { mode: SortMode; label: string }[] = [
  { mode: 'default', label: '默认' },
  { mode: 'random', label: '随机' },
  { mode: 'name', label: '名称' },
  { mode: 'size', label: '大小' },
  { mode: 'date', label: '时间' },
]

// 顶部工具条：标签 chips（点击过滤 / 右键管理）+ 排序下拉（视频 Tab）
export function MediaToolbar() {
  const { currentTab, sortMode, setSortMode, tagFilter, setTagFilter, allUsedTags, deleteTagByName, renameTagByName } = useMediaStore()
  const [contextMenu, setContextMenu] = useState<{ tag: string; x: number; y: number } | null>(null)
  const [renamingTag, setRenamingTag] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)

  // Close context menu on outside click / Escape
  useEffect(() => {
    if (!contextMenu) return
    const handler = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.tag-context-menu')) setContextMenu(null)
    }
    const escHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null)
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', escHandler)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', escHandler)
    }
  }, [contextMenu])

  const handleStartRename = (tag: string) => {
    setRenamingTag(tag)
    setRenameValue(tag)
    setContextMenu(null)
    setTimeout(() => renameInputRef.current?.focus(), 50)
  }

  const handleCommitRename = async () => {
    if (renamingTag && renameValue.trim() && renameValue.trim() !== renamingTag) {
      await renameTagByName(renamingTag, renameValue.trim())
    }
    setRenamingTag(null)
    setRenameValue('')
  }

  const chipClass = (active: boolean) =>
    `shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
      active ? 'bg-white text-neutral-900' : 'bg-white/[0.07] text-white/70 hover:bg-white/[0.14]'
    }`

  return (
    <div className="sticky top-0 z-40 bg-[#0f0f0f]/90 backdrop-blur-xl border-b border-white/[0.06]">
      <div className="flex items-center gap-2 px-4 md:px-6 py-2.5">
        {/* Tag chips（横向滚动） */}
        <div className="flex-1 flex items-center gap-2 overflow-x-auto custom-scrollbar-thin min-w-0">
          <button onClick={() => setTagFilter(null)} className={chipClass(!tagFilter)}>
            全部
          </button>
          {allUsedTags.map(tag =>
            renamingTag === tag ? (
              <input
                key={tag}
                ref={renameInputRef}
                value={renameValue}
                onChange={e => setRenameValue(e.target.value)}
                onKeyDown={async e => {
                  if (e.key === 'Enter') await handleCommitRename()
                  else if (e.key === 'Escape') { setRenamingTag(null); setRenameValue('') }
                }}
                onBlur={handleCommitRename}
                className="shrink-0 w-28 text-xs bg-white/10 text-white rounded-lg px-2 py-1.5 outline-none border border-blue-500/30"
              />
            ) : (
              <button
                key={tag}
                onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                onContextMenu={e => { e.preventDefault(); setContextMenu({ tag, x: e.clientX, y: e.clientY }) }}
                title={tag}
                className={chipClass(tagFilter === tag)}
              >
                {tag}
              </button>
            )
          )}
        </div>

        {/* 排序下拉（仅视频 Tab） */}
        {currentTab === 'videos' && (
          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            className="shrink-0 text-xs bg-white/[0.07] text-white/70 rounded-lg pl-3 pr-8 py-1.5 outline-none border border-transparent hover:bg-white/[0.14] focus:border-blue-500/40 appearance-none cursor-pointer transition-colors"
            style={{
              colorScheme: 'dark',
              backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='rgba(255,255,255,0.4)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 10px center',
              backgroundSize: '12px',
            }}
          >
            {SORT_OPTIONS.map(opt => (
              <option key={opt.mode} value={opt.mode}>{opt.label}</option>
            ))}
          </select>
        )}
      </div>

      {/* 标签右键菜单（重命名 / 删除） */}
      {contextMenu && (
        <div
          className="tag-context-menu fixed z-[9999] min-w-[120px] bg-[#1a1a1a] border border-white/[0.08] rounded-lg shadow-2xl overflow-hidden py-1"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          <button
            onClick={() => handleStartRename(contextMenu.tag)}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-white/70 hover:bg-white/[0.08] transition-colors"
          >
            重命名
          </button>
          <button
            onClick={async () => { await deleteTagByName(contextMenu.tag); setContextMenu(null) }}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-red-400/80 hover:bg-white/[0.08] transition-colors"
          >
            删除
          </button>
        </div>
      )}
    </div>
  )
}
