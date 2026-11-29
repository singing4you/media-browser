import { useEffect, useRef } from 'react'

// 区分「点击遮罩关闭」与「在弹窗上拖拽/选择文本时鼠标滑到遮罩上松开」：
// 只有 mousedown 和 click 都发生在遮罩上，并且这次鼠标不是从弹窗上按下去时才关闭。
export function useBackdropDismiss(onClose: () => void) {
  const mouseDownOnBackdrop = useRef(false)
  const pointerStartedOnDialog = useRef(false)

  useEffect(() => {
    const up = () => { pointerStartedOnDialog.current = false }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [])

  return {
    backdropProps: {
      onMouseDown: () => { mouseDownOnBackdrop.current = true },
      onClick: () => {
        if (mouseDownOnBackdrop.current && !pointerStartedOnDialog.current) onClose()
        mouseDownOnBackdrop.current = false
      },
    },
    dialogProps: {
      // 在弹窗上按下鼠标时，标记本次指针从弹窗开始（resize/拖动/选中文本），
      // 同时阻止 mousedown 冒泡到遮罩，防止遮罩把标记改回 true
      onMouseDown: (e: React.MouseEvent) => {
        pointerStartedOnDialog.current = true
        mouseDownOnBackdrop.current = false
        e.stopPropagation()
      },
      onClick: (e: React.MouseEvent) => e.stopPropagation(),
    },
  }
}
