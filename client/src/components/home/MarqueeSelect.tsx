// 鼠标拖拽框选多选（视频网格 / 图片文件夹网格共用）：
// - 在空白处按住左键拖出选框，实时选中与选框相交的 [data-select-path] 卡片
// - 按住 Ctrl/⌘ 时以「按下瞬间」的已选集合为基准取并集（叠加），否则为替换
// - 未移动的空白单击 = 清空选择
import { useEffect, useRef, useState, type ReactNode } from 'react'

interface MarqueeSelectProps {
  onSelect: (paths: string[]) => void
  onClear: () => void
  selectedPaths: Set<string>
  children: ReactNode
  className?: string
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

interface DragState {
  startX: number
  startY: number
  additive: boolean
  base: Set<string>
  moved: boolean
}

// 模块内专用：鼠标落点是否是卡片或交互控件（这些不启动框选，保留原有点击/拖拽行为）
function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return true
  return !!target.closest('[data-select-path], button, a, input, select, textarea, [contenteditable="true"]')
}

// 模块内专用：拖拽距离阈值（小于它视为单击，不画选框）
const DRAG_THRESHOLD = 4

export function MarqueeSelect({ onSelect, onClear, selectedPaths, children, className = '' }: MarqueeSelectProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  // 拖拽会话放 ref：mousemove 高频触发时不引起组件重渲染（选框位置用独立的 box state）
  const dragRef = useRef<DragState | null>(null)
  const lastPosRef = useRef<{ x: number; y: number } | null>(null)
  const rafRef = useRef<number | null>(null)
  // 上一次提交的结果（null = 本次拖拽还没提交过；用 null 区分「未提交」与「已提交空集」）
  const lastEmittedRef = useRef<string | null>(null)
  const [box, setBox] = useState<Box | null>(null)

  // 回调 / 已选集合放 ref：拖拽期间父组件重渲染不会重建事件监听
  const onSelectRef = useRef(onSelect)
  const onClearRef = useRef(onClear)
  const selectedRef = useRef(selectedPaths)
  onSelectRef.current = onSelect
  onClearRef.current = onClear
  selectedRef.current = selectedPaths

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    // 窗口坐标 → 容器内容坐标（含容器自身滚动；容器不滚动时 scrollLeft/Top 为 0）
    const toContainer = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect()
      return { x: clientX - rect.left + el.scrollLeft, y: clientY - rect.top + el.scrollTop }
    }

    // 与当前选框相交的卡片路径（只处理容器内元素）
    const hitTest = (left: number, top: number, right: number, bottom: number): string[] => {
      const rect = el.getBoundingClientRect()
      const hits: string[] = []
      for (const node of el.querySelectorAll<HTMLElement>('[data-select-path]')) {
        const r = node.getBoundingClientRect()
        const nLeft = r.left - rect.left + el.scrollLeft
        const nTop = r.top - rect.top + el.scrollTop
        if (nLeft < right && nLeft + r.width > left && nTop < bottom && nTop + r.height > top) {
          const p = node.dataset.selectPath
          if (p) hits.push(p)
        }
      }
      return hits
    }

    // 提交一次框选结果（rAF 节流；结果无变化时不回调，避免无意义的 store 更新）
    const commit = () => {
      rafRef.current = null
      const drag = dragRef.current
      const pos = lastPosRef.current
      if (!drag || !pos) return
      const left = Math.min(drag.startX, pos.x)
      const top = Math.min(drag.startY, pos.y)
      const right = Math.max(drag.startX, pos.x)
      const bottom = Math.max(drag.startY, pos.y)
      setBox({ left, top, width: right - left, height: bottom - top })
      const hits = hitTest(left, top, right, bottom)
      const next = drag.additive ? Array.from(new Set([...drag.base, ...hits])) : hits
      const key = next.join('\n')
      if (key === lastEmittedRef.current) return
      lastEmittedRef.current = key
      onSelectRef.current(next)
    }

    const onMouseMove = (e: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const pos = toContainer(e.clientX, e.clientY)
      lastPosRef.current = pos
      if (!drag.moved) {
        if (Math.abs(pos.x - drag.startX) < DRAG_THRESHOLD && Math.abs(pos.y - drag.startY) < DRAG_THRESHOLD) return
        drag.moved = true
        // 拖拽期间容器不响应鼠标事件：避免划过卡片触发悬停预览 / 误点
        el.style.pointerEvents = 'none'
        document.body.style.userSelect = 'none'
      }
      e.preventDefault()
      if (rafRef.current == null) rafRef.current = requestAnimationFrame(commit)
    }

    // 结束拖拽：补交最后一帧（快速拖拽时 rAF 可能还没跑）；未移动的空白单击 → 清空
    const finishDrag = (clientX?: number, clientY?: number) => {
      const drag = dragRef.current
      if (!drag) return
      if (drag.moved) {
        if (clientX !== undefined && clientY !== undefined) lastPosRef.current = toContainer(clientX, clientY)
        if (lastPosRef.current) commit()
      }
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('blur', onWindowBlur)
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      dragRef.current = null
      lastPosRef.current = null
      el.style.pointerEvents = ''
      document.body.style.userSelect = ''
      setBox(null)
      if (!drag.moved) {
        // 空白单击：清空并退出多选
        onClearRef.current()
      } else if (!drag.additive && lastEmittedRef.current === '') {
        // 拖了但没框到任何卡片：不进入「已选 0」的空多选态，直接清空退出
        onClearRef.current()
      }
    }

    const onMouseUp = (e: MouseEvent) => finishDrag(e.clientX, e.clientY)
    const onWindowBlur = () => finishDrag()

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0) return
      if (isInteractiveTarget(e.target)) return
      const pos = toContainer(e.clientX, e.clientY)
      dragRef.current = {
        startX: pos.x,
        startY: pos.y,
        additive: e.ctrlKey || e.metaKey,
        base: new Set(selectedRef.current),
        moved: false,
      }
      lastPosRef.current = pos
      lastEmittedRef.current = null
      // 阻止空白处按下产生的文本选择/焦点变化
      e.preventDefault()
      window.addEventListener('mousemove', onMouseMove)
      window.addEventListener('mouseup', onMouseUp)
      window.addEventListener('blur', onWindowBlur)
    }

    el.addEventListener('mousedown', onMouseDown)
    return () => {
      el.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      window.removeEventListener('blur', onWindowBlur)
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      dragRef.current = null
      lastPosRef.current = null
      el.style.pointerEvents = ''
      document.body.style.userSelect = ''
    }
  }, [])

  return (
    <div ref={containerRef} className={`relative ${className}`.trim()}>
      {children}
      {/* 拖拽选框：绝对定位在内容坐标系里，pointer-events-none 不影响卡片交互 */}
      {box && (
        <div
          className="absolute z-30 rounded-sm border border-blue-400/70 bg-blue-500/15 pointer-events-none"
          style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        />
      )}
    </div>
  )
}
