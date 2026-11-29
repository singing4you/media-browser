// 路径多选（通用）：视频与图片文件夹各自持有一份实例（纯 UI 状态，不入库）。
// 交互约定：Ctrl/⌘+点击任意卡片 = 切换选中并自动进入多选模式；
// 多选模式下普通左键点击 = 切换选中；「退出多选 / 切 Tab」时清空选择。
import { useCallback, useState } from 'react'

export function usePathSelection() {
  const [selectionMode, setSelectionModeState] = useState(false)
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set())

  const clearSelection = useCallback(() => setSelectedPaths(new Set()), [])

  // 退出多选时清空已选项，避免隐藏的选中项被后续批量操作误用
  const setSelectionMode = useCallback((on: boolean) => {
    setSelectionModeState(on)
    if (!on) setSelectedPaths(new Set())
  }, [])

  const togglePath = useCallback((path: string) => {
    setSelectedPaths(prev => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
    setSelectionModeState(true)
  }, [])

  // 单项被删除/失效时从集合移除（批量操作前调用，避免计数虚高）
  const removeSelected = useCallback((path: string) => {
    setSelectedPaths(prev => {
      if (!prev.has(path)) return prev
      const next = new Set(prev)
      next.delete(path)
      return next
    })
  }, [])

  const setSelected = useCallback((paths: string[]) => {
    setSelectedPaths(new Set(paths))
    setSelectionModeState(true)
  }, [])

  return {
    selectionMode,
    selectedPaths,
    setSelectionMode,
    togglePath,
    removeSelected,
    setSelected,
    clearSelection,
  }
}
