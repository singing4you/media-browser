// 多选模式下的底部悬浮选择条（fixed 居中胶囊）：显示已选数量，并提供
// 全选筛选 / 清空 / 退出三个操作；「批量分类」入口在卡片右键菜单（顶部不再有多选/批量工具栏）。
import { CheckSquare, Eraser, X } from 'lucide-react'

interface SelectionBarProps {
  selectedCount: number
  filteredCount: number
  // 多选对象单位：视频 / 图片文件夹（决定计数与按钮文案）
  unit?: string
  onSelectAll: () => void
  onClear: () => void
  onExit: () => void
}

const actionBase = 'flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors disabled:opacity-35 disabled:cursor-not-allowed'

export function SelectionBar({
  selectedCount,
  filteredCount,
  unit = '视频',
  onSelectAll,
  onClear,
  onExit,
}: SelectionBarProps) {
  const hasSelection = selectedCount > 0
  // 空选提示里对「视频卡片 / 文件夹」做区分
  const itemLabel = unit === '视频' ? '视频卡片' : '文件夹'

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 pointer-events-none flex flex-col items-center gap-1.5">
      <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-[#1e1f29]/95 backdrop-blur-xl border border-white/10 shadow-2xl shadow-black/60 pl-4 pr-1.5 py-1.5 max-w-[95vw]">
        {/* 左侧计数 / 空选提示 */}
        <span className="flex items-center gap-1 text-xs whitespace-nowrap mr-1.5">
          {hasSelection ? (
            <>
              已选<span className="text-blue-400 font-semibold tabular-nums">{selectedCount}</span>个{unit}
            </>
          ) : (
            <span className="text-white/40">点击或拖动框选{itemLabel}</span>
          )}
        </span>

        <span className="w-px h-5 bg-white/10 mx-0.5 shrink-0" />

        <button
          onClick={onSelectAll}
          disabled={filteredCount === 0}
          title={`全选当前筛选结果（${filteredCount} 个${unit}）`}
          className={`${actionBase} text-white/65 hover:bg-white/[0.1] hover:text-white/90`}
        >
          <CheckSquare className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">全选筛选</span>
          <span className="text-white/40 tabular-nums">{filteredCount}</span>
        </button>

        <button
          onClick={onClear}
          disabled={!hasSelection}
          title="清空已选"
          className={`${actionBase} text-white/65 hover:bg-white/[0.1] hover:text-white/90`}
        >
          <Eraser className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">清空</span>
        </button>

        <span className="w-px h-5 bg-white/10 mx-0.5 shrink-0" />

        <button
          onClick={onExit}
          title="退出多选"
          aria-label="退出多选"
          className="w-8 h-8 rounded-full flex items-center justify-center text-white/50 hover:bg-white/10 hover:text-white/80 transition-colors shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 提示：批量打标签入口在右键菜单 */}
      <p className="text-[10px] text-white/30 whitespace-nowrap">右键卡片可批量打标签</p>
    </div>
  )
}
