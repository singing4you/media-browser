import { useCallback, useEffect, useRef, useState } from 'react'

interface DialogSize {
  width: number
  height: number
}

// 部分面板（如设置）默认更大、允许的最小尺寸也更大
interface DialogMinSize {
  minWidth?: number
  minHeight?: number
}

const MIN_W = 320
const MIN_H = 400

export function useDialogSize(storageKey: string, defaults: DialogSize, minSize: DialogMinSize = {}) {
  const minWidth = minSize.minWidth ?? MIN_W
  const minHeight = minSize.minHeight ?? MIN_H

  const [size, setSize] = useState<DialogSize>(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        return {
          width: Math.max(minWidth, typeof parsed.width === 'number' ? parsed.width : defaults.width),
          height: Math.max(minHeight, typeof parsed.height === 'number' ? parsed.height : defaults.height),
        }
      }
    } catch { /* ignore */ }
    return defaults
  })

  const ref = useRef<HTMLDivElement>(null)
  const resizingRef = useRef(false)
  const resizeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 监听尺寸变化并持久化（也兼容原生 resize 把手）
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(entries => {
      const cr = entries[0].contentRect
      const next = { width: Math.round(cr.width), height: Math.round(cr.height) }
      setSize(prev => {
        if (prev.width === next.width && prev.height === next.height) return prev
        resizingRef.current = true
        if (resizeTimeoutRef.current) clearTimeout(resizeTimeoutRef.current)
        resizeTimeoutRef.current = setTimeout(() => { resizingRef.current = false }, 200)
        try {
          localStorage.setItem(storageKey, JSON.stringify(next))
        } catch { /* ignore */ }
        return next
      })
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      if (resizeTimeoutRef.current) clearTimeout(resizeTimeoutRef.current)
    }
  }, [storageKey])

  // 自定义右下角拖拽把手
  const startResize = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const startW = size.width
    const startH = size.height
    resizingRef.current = true

    const onMove = (ev: MouseEvent) => {
      const maxW = Math.min(window.innerWidth * 0.95, 1600)
      const maxH = Math.min(window.innerHeight * 0.95, 1200)
      const nextW = Math.max(minWidth, Math.min(maxW, startW + ev.clientX - startX))
      const nextH = Math.max(minHeight, Math.min(maxH, startH + ev.clientY - startY))
      setSize({ width: nextW, height: nextH })
    }

    const onUp = () => {
      resizingRef.current = false
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }, [size, minWidth, minHeight])

  return {
    ref,
    resizingRef,
    startResize,
    style: {
      width: size.width,
      height: size.height,
      overflow: 'hidden',
    },
  }
}
