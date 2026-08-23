import { useState, useRef } from 'react'
import { useMediaStore, type SortMode } from '../../lib/MediaContext'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
} from '@/components/ui/context-menu'

const SORT_OPTIONS: { mode: SortMode; label: string }[] = [
  { mode: 'default', label: '默认' },
  { mode: 'random', label: '随机' },
  { mode: 'name', label: '名称' },
  { mode: 'size', label: '大小' },
  { mode: 'date', label: '时间' },
]

const MIN_COUNT_OPTIONS = [0, 3, 5, 10, 20]

// 工具条右侧下拉共用样式（排序 / 目录数量过滤）
const selectClass = 'shrink-0 text-xs bg-white/[0.07] text-white/70 rounded-lg pl-3 pr-8 py-1.5 outline-none border border-transparent hover:bg-white/[0.14] focus:border-blue-500/40 appearance-none cursor-pointer transition-colors'
const selectStyle = {
  colorScheme: 'dark',
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='rgba(255,255,255,0.4)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 10px center',
  backgroundSize: '12px',
} as const

// 顶部工具条：标签 chips（点击过滤 / 右键重命名、删除）+ 排序下拉（视频 Tab）
export function MediaToolbar() {
  const { currentTab, sortMode, setSortMode, tagFilters, toggleTagFilter, clearTagFilters, allUsedTags, deleteTagByName, renameTagByName, minImageCountFilter, setMinImageCountFilter } = useMediaStore()
  const [renamingTag, setRenamingTag] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)

  const handleStartRename = (tag: string) => {
    setRenamingTag(tag)
    setRenameValue(tag)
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
          <button onClick={clearTagFilters} className={chipClass(tagFilters.length === 0)}>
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
              <ContextMenu key={tag}>
                <ContextMenuTrigger asChild>
                  <button
                    onClick={() => toggleTagFilter(tag)}
                    title={tag}
                    className={chipClass(tagFilters.includes(tag))}
                  >
                    {tag}
                  </button>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-32">
                  <ContextMenuItem onSelect={() => handleStartRename(tag)}>
                    重命名
                  </ContextMenuItem>
                  <ContextMenuItem
                    variant="destructive"
                    onSelect={() => deleteTagByName(tag)}
                  >
                    删除
                  </ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            )
          )}
        </div>

        {/* 排序下拉（仅视频 Tab） */}
        {currentTab === 'videos' && (
          <select
            value={sortMode}
            onChange={e => setSortMode(e.target.value as SortMode)}
            className={selectClass}
            style={selectStyle}
          >
            {SORT_OPTIONS.map(opt => (
              <option key={opt.mode} value={opt.mode}>{opt.label}</option>
            ))}
          </select>
        )}

        {/* 目录最少图片数过滤（仅图片 Tab） */}
        {currentTab === 'images' && (
          <select
            value={minImageCountFilter}
            onChange={e => setMinImageCountFilter(Number(e.target.value))}
            className={selectClass}
            style={selectStyle}
            title="只显示图片数量不少于该值的目录"
          >
            {MIN_COUNT_OPTIONS.map(n => (
              <option key={n} value={n}>{n === 0 ? '全部目录' : `≥${n} 张`}</option>
            ))}
          </select>
        )}
      </div>
    </div>
  )
}
