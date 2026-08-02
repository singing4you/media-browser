import { useState, useEffect, useRef, useCallback } from 'react'
import { Shuffle } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { IMAGE_PRELOAD_COUNT, USE_COMPRESSED_ONLY } from '../../config'
import { getCompressedImageUrl, type ImageItem, type MediaFile } from '../../lib/media-adapter'

export function ImageLightbox() {
  const { currentImage, selectImage, goHome, currentView, images, switchToImageFolder, currentImageFolder, setFolderImageIndex } = useMediaStore()
  const imgRef = useRef<HTMLImageElement>(null)
  const preloadedRef = useRef<Set<string>>(new Set())
  const [compressedLoaded, setCompressedLoaded] = useState(false)
  const [fullLoaded, setFullLoaded] = useState(false)
  const [fullImgSrc, setFullImgSrc] = useState('')
  const [rotation, setRotation] = useState(0) // 0 | 90 | 180 | 270 — counter-clockwise
  const [compressedOnly, setCompressedOnly] = useState(false) // true = always show compressed, never load full
  const preloadFullRef = useRef<HTMLImageElement | null>(null)

  const currentIndex = images.findIndex((i: ImageItem) => i.id === currentImage?.id)
  const getFullUrl = (img: ImageItem | null | undefined): string => {
    if (!img || !img.url) return ''
    return img.url.startsWith('http') ? img.url : `${window.location.origin}${img.url}`
  }

  // Get compressed (thumbnail) URL for an image
  const getCompressedUrl = (img: ImageItem | null | undefined): string => {
    if (!img) return ''
    return getCompressedImageUrl(img as unknown as MediaFile)
  }

  // Clear states when image changes
  useEffect(() => {
    setCompressedLoaded(false)
    setFullLoaded(false)
    setFullImgSrc('')
    if (currentView === 'lightbox' && currentImage) {
      setCompressedLoaded(false)
    }
  }, [currentImage?.id, currentView])

  // Preload full-resolution image in background after compressed shows
   useEffect(() => {
     if (!currentImage || currentView !== 'lightbox') return
     // If user only wants compressed images, skip full image loading
     if (USE_COMPRESSED_ONLY || compressedOnly) {
       setFullLoaded(true)
       setFullImgSrc('')
       return
     }
     if (fullLoaded || !compressedLoaded) return
    const fullUrl = getFullUrl(currentImage)
    if (!fullUrl) return
    const img = new Image()
    preloadFullRef.current = img
    img.onload = () => {
      setFullImgSrc(fullUrl)
      setFullLoaded(true)
    }
    img.onerror = () => setFullLoaded(true) // fallback: show original URL anyway
    img.src = fullUrl
    return () => {
      img.onload = null
      img.onerror = null
      preloadFullRef.current = null
    }
  }, [currentImage?.id, currentView, compressedLoaded, fullLoaded])

  // Save current index whenever user navigates
  useEffect(() => {
    if (currentImageFolder && currentIndex >= 0) {
      setFolderImageIndex(currentImageFolder, currentIndex)
    }
  }, [currentIndex, currentImageFolder, setFolderImageIndex])

  // Clear preload cache and reset rotation when exiting lightbox
  useEffect(() => {
    if (currentView !== 'lightbox') {
      preloadedRef.current.clear()
      setRotation(0)
      setCompressedOnly(false)
    }
  }, [currentView])

  // Preload adjacent images in background (configurable range)
  useEffect(() => {
    if (currentView !== 'lightbox' || images.length === 0 || currentIndex < 0) return

    // 1. Preload compressed (thumbnail) versions for all adjacent images (fast, small)
    const indices: number[] = []
    for (let i = 1; i <= IMAGE_PRELOAD_COUNT; i++) {
      indices.push((currentIndex - i + images.length) % images.length)
      indices.push((currentIndex + i) % images.length)
    }

    for (const idx of indices) {
      const img = images[idx]
      const compressedUrl = getCompressedUrl(img)
      if (compressedUrl && !preloadedRef.current.has(compressedUrl)) {
        preloadedRef.current.add(compressedUrl)
        // Use native Image for browser-level disk caching of compressed images
        const preloadImg = new Image()
        preloadImg.src = compressedUrl
      }
    }

    // 2. Preload full-resolution only for the immediate next/prev images
    if (fullLoaded && !compressedOnly) {
      const nextIdx = (currentIndex + 1) % images.length
      const prevIdx = (currentIndex - 1 + images.length) % images.length
      for (const idx of [prevIdx, nextIdx]) {
        if (idx === currentIndex) continue
        const fullUrl = getFullUrl(images[idx])
        if (fullUrl && !preloadedRef.current.has(fullUrl)) {
          preloadedRef.current.add(fullUrl)
          const preloadImg = new Image()
          preloadImg.src = fullUrl
        }
      }
    }
  }, [currentImage, currentIndex, currentView, images, fullLoaded])

  const goPrev = useCallback(() => {
    if (images.length === 0) return
    const prev = images[(currentIndex - 1 + images.length) % images.length]
    if (prev) selectImage(prev)
  }, [currentIndex, images, selectImage])

  const goNext = useCallback(() => {
    if (images.length === 0) return
    const next = images[(currentIndex + 1) % images.length]
    if (next) selectImage(next)
  }, [currentIndex, images, selectImage])

  // Track whether fullscreen was actually entered
  const wasFullscreenRef = useRef(false)

  // Enter fullscreen when entering lightbox
  useEffect(() => {
    if (currentView !== 'lightbox' || !currentImage) return
    wasFullscreenRef.current = false
    const timer = setTimeout(async () => {
      try {
        await document.documentElement.requestFullscreen?.()
        wasFullscreenRef.current = true
      } catch {
        // Fullscreen denied (e.g. not in user gesture context) — ignore
      }
    }, 100)
    return () => clearTimeout(timer)
  }, [currentView, currentImage])

  // Keyboard navigation: ← → for prev/next image, Ctrl+↑/↓ for prev/next folder
  useEffect(() => {
    if (currentView !== 'lightbox') return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        switchToImageFolder(e.key === 'ArrowUp' ? -1 : 1)
        return
      }
      if (e.key === 'ArrowLeft') goPrev()
      else if (e.key === 'ArrowRight') goNext()
      else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        setRotation(prev => (prev + 90) % 360)
      }
      else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault()
        setCompressedOnly(prev => !prev)
      }
    }
    const onFSChange = () => {
      // Only close lightbox when user intentionally exits fullscreen,
      // not when fullscreen was denied on entry
      if (!document.fullscreenElement && wasFullscreenRef.current) {
        goHome()
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('fullscreenchange', onFSChange)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('fullscreenchange', onFSChange)
    }
  }, [currentView, goPrev, goNext, goHome, switchToImageFolder])

  // Click on background -> close, click on image -> handled by img onClick
  const handleClick = useCallback((e: React.MouseEvent) => {
    // Only close if clicking the background itself, not the image
    if (e.target === e.currentTarget) {
      goHome()
    }
  }, [goHome])

  const shuffleCurrent = useCallback(() => {
    if (images.length <= 1) return
    let idx = Math.floor(Math.random() * images.length)
    if (idx === currentIndex && images.length > 1) idx = (idx + 1) % images.length
    selectImage(images[idx])
  }, [images, currentIndex, selectImage])

  if (!currentImage || currentView !== 'lightbox') return null

  // Determine which image source to show
  const showCompressed = compressedOnly || !fullLoaded || !fullImgSrc
  const displaySrc = showCompressed ? getCompressedUrl(currentImage) : fullImgSrc

  return (
    <div className="fixed inset-0 z-[60] bg-black flex items-center justify-center"
      onClick={handleClick}
    >
      {/* Loading indicator while compressed image loads */}
      {!compressedLoaded && (
        <div className="absolute inset-0 flex items-center justify-center z-10">
          <div className="w-8 h-8 border-2 border-white/20 border-t-white rounded-full animate-spin" />
        </div>
      )}

      <img
        ref={imgRef}
        src={displaySrc}
        alt={currentImage.title}
        className="max-w-full max-h-full object-contain cursor-pointer select-none transition-transform duration-200"
        draggable={false}
        fetchPriority={compressedOnly ? "high" : (fullLoaded && fullImgSrc ? "high" : "auto")}
        decoding="async"
        style={{
          opacity: compressedLoaded ? 1 : 0,
          transform: rotation ? `rotate(${rotation}deg)` : undefined,
        }}
        onClick={(e) => { e.stopPropagation(); goNext() }}
        onLoad={() => setCompressedLoaded(true)}
      />

      {/* Top-right buttons */}
      <div className="absolute top-4 right-4 flex items-center gap-2">
        <button
          onClick={(e) => { e.stopPropagation(); setCompressedOnly(prev => !prev) }}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${compressedOnly ? 'bg-blue-500/30 text-blue-300' : 'bg-black/50 hover:bg-black/70 text-white/80'}`}
          title={compressedOnly ? '查看原图 (快捷键 C)' : '仅查看缩略图 (快捷键 C)'}
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21,15 16,10 5,21" />
          </svg>
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); setRotation(prev => (prev + 90) % 360) }}
          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${rotation ? 'bg-blue-500/30 text-blue-300' : 'bg-black/50 hover:bg-black/70 text-white/80'}`}
          title="逆时针旋转90° (快捷键 R)"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1 4v6h6" />
            <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
          </svg>
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); shuffleCurrent() }}
          className="w-8 h-8 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors"
          title="随机"
        >
          <Shuffle className="w-4 h-4 text-white/80" />
        </button>
        {!compressedOnly && !showCompressed && (
          <span className="px-2 py-1 rounded-full bg-green-500/20 text-green-400 text-[10px] font-medium pointer-events-none">
            原画
          </span>
        )}
        {showCompressed && compressedLoaded && !compressedOnly && (
          <span className="px-2 py-1 rounded-full bg-yellow-500/20 text-yellow-400 text-[10px] font-medium pointer-events-none">
            压缩版
          </span>
        )}
        {compressedOnly && compressedLoaded && (
          <span className="px-2 py-1 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-medium pointer-events-none border border-blue-400/30">
            仅缩略图
          </span>
        )}
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/50 text-xs text-white/60 pointer-events-none select-none">
        <span>{currentIndex + 1} / {images.length}  ← →</span>
        {compressedOnly && (
          <span className="text-blue-300/80">仅缩略图</span>
        )}
        {rotation > 0 && (
          <span className="flex items-center gap-1 text-blue-300/80">
            <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M1 4v6h6" />
              <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
            </svg>
            {rotation}°
          </span>
        )}
      </div>
    </div>
  )
}
