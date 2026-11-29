import { useEffect, useRef, useState } from 'react'
import { ListFilter, Check, X, Lock } from 'lucide-react'

interface TagFilterDropdownProps {
  tags: string[]
  selected: string[]
  locked?: string[]
  disabledTags?: Set<string>
  onChange: (next: string[]) => void
}

export function TagFilterDropdown({ tags, selected, locked = [], disabledTags = new Set(), onChange }: TagFilterDropdownProps) {
  const [open, setOpen] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const lockedSet = useRef(new Set<string>())
  lockedSet.current = new Set(locked)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  const toggle = (tag: string) => {
    if (lockedSet.current.has(tag) || disabledTags.has(tag)) return
    onChange(selected.includes(tag) ? selected.filter(t => t !== tag) : [...selected, tag])
  }

  const hasActive = selected.length > 0

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        onClick={() => setOpen(v => !v)}
        disabled={tags.length === 0}
        className={`relative w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          tags.length === 0
            ? 'text-white/20 cursor-not-allowed'
            : open || hasActive
              ? 'bg-white/10 text-white'
              : 'hover:bg-white/10 text-white/40'
        }`}
        title={tags.length === 0 ? '暂无标签' : '按标签筛选'}
      >
        <ListFilter className="w-4 h-4" />
        {hasActive && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
            {selected.length}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          className="absolute right-0 top-full mt-2 w-52 max-h-80 overflow-hidden rounded-xl bg-[#1e1f29] border border-white/10 shadow-2xl z-50 flex flex-col"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.06]">
            <span className="text-xs font-medium text-white/80">标签筛选</span>
            {hasActive && (
              <button
                onClick={() => onChange(locked)}
                className="text-[10px] text-white/40 hover:text-white/70 flex items-center gap-0.5"
              >
                <X className="w-3 h-3" /> 清空
              </button>
            )}
          </div>

          <div className="overflow-y-auto custom-scrollbar p-1.5 space-y-0.5">
            {tags.length === 0 ? (
              <p className="px-2 py-3 text-[11px] text-white/30 text-center">暂无标签</p>
            ) : (
              tags.map(tag => {
                const active = selected.includes(tag)
                const isLocked = lockedSet.current.has(tag)
                const isDisabled = !active && (isLocked || disabledTags.has(tag))
                return (
                  <button
                    key={tag}
                    onClick={() => toggle(tag)}
                    disabled={isDisabled}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                      isDisabled
                        ? 'text-white/25 cursor-not-allowed'
                        : active
                          ? 'bg-white/10 text-white'
                          : 'text-white/60 hover:bg-white/5 hover:text-white/90'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                      active ? 'bg-red-500 border-red-500' : 'border-white/20'
                    }`}>
                      {active && <Check className="w-3 h-3 text-white" />}
                    </span>
                    <span className="truncate flex-1">{tag}</span>
                    {isLocked && <Lock className="w-3 h-3 text-white/30" />}
                  </button>
                )
              })
            )}
          </div>

          <div className="px-3 py-2 border-t border-white/[0.06] text-[10px] text-white/30">
            选中 {selected.length} 个标签{selected.length > locked.length ? `（含 ${locked.length} 个类别锁定）` : ''}
          </div>
        </div>
      )}
    </div>
  )
}
