// 时长/大小过滤器面板（视频 Tab）
interface FilterPanelProps {
  open: boolean
  onToggle: () => void
  durationMin: number  // seconds, 0 = 不限
  durationMax: number  // seconds, 0 = 不限
  sizeMin: number      // MB, 0 = 不限
  sizeMax: number      // MB, 0 = 不限
  onDurationMinChange: (v: number) => void
  onDurationMaxChange: (v: number) => void
  onSizeMinChange: (v: number) => void
  onSizeMaxChange: (v: number) => void
  onClear: () => void
  loadedCount: number
  totalCount: number
}

const inputClass = 'w-full px-2.5 py-1.5 text-xs bg-white/[0.05] border border-white/[0.08] rounded-lg text-white/80 placeholder:text-white/20 outline-none focus:border-blue-500/40'

export function FilterPanel({ open, onToggle, durationMin, durationMax, sizeMin, sizeMax, onDurationMinChange, onDurationMaxChange, onSizeMinChange, onSizeMaxChange, onClear, loadedCount, totalCount }: FilterPanelProps) {
  const hasActive = durationMin > 0 || durationMax > 0 || sizeMin > 0 || sizeMax > 0

  return (
    <>
      {/* Filter toggle button */}
      <div className="mb-3 flex items-center justify-between">
        <button
          onClick={onToggle}
          className="flex items-center gap-1.5 text-xs text-white/50 hover:text-white/80 transition-colors"
        >
          <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
          </svg>
          筛选
          <svg className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
        {hasActive && (
          <button
            onClick={onClear}
            className="text-xs text-blue-400/70 hover:text-blue-300 transition-colors"
          >
            清除筛选
          </button>
        )}
      </div>

      {/* Filter panel */}
      {open && (
        <div className="mb-4 p-4 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {/* Duration min */}
            <div>
              <label className="block text-[10px] text-white/40 mb-1.5">最短时长（分）</label>
              <input
                type="number" min="0" step="0.5"
                value={durationMin > 0 ? Math.round(durationMin / 60 * 10) / 10 : ''}
                onChange={e => onDurationMinChange(e.target.value ? Math.round(parseFloat(e.target.value) * 60) : 0)}
                placeholder="不限"
                className={inputClass}
              />
            </div>
            {/* Duration max */}
            <div>
              <label className="block text-[10px] text-white/40 mb-1.5">最长时长（分）</label>
              <input
                type="number" min="0" step="0.5"
                value={durationMax > 0 ? Math.round(durationMax / 60 * 10) / 10 : ''}
                onChange={e => onDurationMaxChange(e.target.value ? Math.round(parseFloat(e.target.value) * 60) : 0)}
                placeholder="不限"
                className={inputClass}
              />
            </div>
            {/* Size min */}
            <div>
              <label className="block text-[10px] text-white/40 mb-1.5">最小文件大小（MB）</label>
              <input
                type="number" min="0" step="10"
                value={sizeMin > 0 ? sizeMin : ''}
                onChange={e => onSizeMinChange(e.target.value ? parseInt(e.target.value) : 0)}
                placeholder="不限"
                className={inputClass}
              />
            </div>
            {/* Size max */}
            <div>
              <label className="block text-[10px] text-white/40 mb-1.5">最大文件大小（MB）</label>
              <input
                type="number" min="0" step="10"
                value={sizeMax > 0 ? sizeMax : ''}
                onChange={e => onSizeMaxChange(e.target.value ? parseInt(e.target.value) : 0)}
                placeholder="不限"
                className={inputClass}
              />
            </div>
          </div>
          <div className="mt-2 text-[10px] text-white/30">
            已加载 {loadedCount} / 共 {totalCount} 个视频
          </div>
        </div>
      )}
    </>
  )
}
