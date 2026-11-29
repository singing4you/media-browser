// 图库（图片 Tab）：按文件夹浏览（右键批量分类 / 框选多选）+
// 进入文件夹后的旧版图片网格与灯箱。经典界面（MediaGrid）与推荐流（FeedHome）共用本组件。
// 全站唯一的 <ImageLightbox /> 实例在组件末尾渲染（灯箱自身 fixed inset-0 z-[60]，与容器主题无关）。
import { useEffect, useRef, useMemo, useState } from 'react'
import { Image as ImageIcon, ChevronLeft, Heart } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { type ImageItem } from '../../lib/mappers'
import { ImageCard } from '../home/ImageCard'
import { FolderCard } from '../home/FolderCard'
import { SelectionBar } from '../home/SelectionBar'
import { MarqueeSelect } from '../home/MarqueeSelect'
import { ImageLightbox } from '../home/ImageLightbox'

// 「目录最少图片数」过滤下拉（从 MediaToolbar 迁入，样式保持一致）：选项 0/3/5/10/20
const MIN_COUNT_OPTIONS = [0, 3, 5, 10, 20]

const selectClass = 'shrink-0 text-xs bg-white/[0.07] text-white/70 rounded-lg pl-3 pr-8 py-1.5 outline-none border border-transparent hover:bg-white/[0.14] focus:border-blue-500/40 appearance-none cursor-pointer transition-colors'
const selectStyle = {
  colorScheme: 'dark',
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='rgba(255,255,255,0.4)' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='6 9 12 15 18 9'%3E%3C/polyline%3E%3C/svg%3E")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 10px center',
  backgroundSize: '12px',
} as const

export function ImageGallery({ className = '' }: { className?: string }) {
  const {
    currentTab,
    imageFolderView, currentImageFolder, images, selectImage, backToImageFolders,
    filteredImageFolders, imageFoldersData, imageFoldersLoading, folderImagesLoading,
    currentImage, folderImageIndexMap,
    folderSelectionMode, selectedFolderPaths, setFolderSelectionMode,
    toggleFolderSelection, setSelectedFolders, clearFolderSelection,
    minImageCountFilter, setMinImageCountFilter,
  } = useMediaStore()

  // 目录内图片网格定位：进入目录 / 关闭灯箱后，滚动到该目录上次查看的图片
  const gridRef = useRef<HTMLDivElement>(null)
  const lastScrolledFolderRef = useRef('')
  const prevCurrentImageRef = useRef<ImageItem | null>(null)
  // 「只看收藏」开关：仅文件夹视图生效，进入目录查看图片时不显示
  const [favoritesOnly, setFavoritesOnly] = useState(false)

  // 实际展示的文件夹：只看收藏时只保留已收藏目录
  const visibleFolders = useMemo(
    () => favoritesOnly ? filteredImageFolders.filter(f => f.isFavorite) : filteredImageFolders,
    [filteredImageFolders, favoritesOnly]
  )
  // 收藏目录总数（左侧总数文案补充展示用，不受「只看收藏」影响）
  const favoriteFolderCount = useMemo(() => imageFoldersData.filter(f => f.isFavorite).length, [imageFoldersData])

  // 全选筛选范围：已按搜索/标签/最少图片数/只看收藏过滤后的目录路径
  const filteredImageFolderPaths = useMemo(() => visibleFolders.map(f => f.path), [visibleFolders])

  // 进入目录或关闭灯箱时，滚动到该目录上次查看的图片（定位到刚才看的图片）
  useEffect(() => {
    const lightboxJustClosed = !!prevCurrentImageRef.current && !currentImage
    prevCurrentImageRef.current = currentImage
    const folderChanged = lastScrolledFolderRef.current !== currentImageFolder
    if (!lightboxJustClosed && !folderChanged) return
    if (imageFolderView !== 'images' || !currentImageFolder || images.length === 0) return
    const savedIdx = folderImageIndexMap[currentImageFolder]
    if (typeof savedIdx !== 'number' || savedIdx < 0 || savedIdx >= images.length) return
    lastScrolledFolderRef.current = currentImageFolder
    requestAnimationFrame(() => {
      gridRef.current?.querySelector(`[data-image-index="${savedIdx}"]`)?.scrollIntoView({ block: 'center' })
    })
  }, [currentImage, currentImageFolder, imageFolderView, images, folderImageIndexMap])

  // 图片文件夹多选只对「文件夹视图」有意义：进入文件夹查看图片时退出并清空。
  // currentTab 变化时图库会被卸载（页面/媒体网格按 tab 条件渲染），下面第三条清理负责退出多选。
  useEffect(() => {
    if (currentTab !== 'images' && folderSelectionMode) setFolderSelectionMode(false)
  }, [currentTab, folderSelectionMode, setFolderSelectionMode])
  useEffect(() => {
    if (imageFolderView !== 'folders' && folderSelectionMode) setFolderSelectionMode(false)
  }, [imageFolderView, folderSelectionMode, setFolderSelectionMode])
  useEffect(() => () => setFolderSelectionMode(false), [setFolderSelectionMode])

  return (
    <div className={`${className}${imageFolderView === 'folders' && folderSelectionMode ? ' pb-24' : ''}`.trim()}>
      {imageFolderView === 'folders' ? (
        <>
          {/* 文件夹视图小工具条：左侧总数、右侧「只看收藏」开关 + 「≥N 张」过滤（无多选按钮，多选走框选/Ctrl+点击） */}
          {!imageFoldersLoading && (
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-[11px] text-white/35">
                共 {imageFoldersData.length} 个文件夹{favoritesOnly ? ` · 收藏 ${favoriteFolderCount} 个` : ''}
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setFavoritesOnly(v => !v)}
                  title="只看收藏的图片文件夹"
                  aria-label="只看收藏的图片文件夹"
                  aria-pressed={favoritesOnly}
                  className={`shrink-0 flex items-center gap-1 text-xs rounded-lg px-3 py-1.5 border border-transparent outline-none transition-colors ${
                    favoritesOnly
                      ? 'bg-red-500/20 text-red-400 hover:bg-red-500/30'
                      : 'bg-white/[0.07] text-white/70 hover:bg-white/[0.14]'
                  }`}
                >
                  <Heart className="w-3.5 h-3.5" fill={favoritesOnly ? 'currentColor' : 'none'} />
                  只看收藏
                </button>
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
              </div>
            </div>
          )}

          {imageFoldersLoading ? (
            // 骨架屏与 16:9 文件夹卡片版式对齐（封面 + 标题/路径行）
            <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="animate-pulse">
                  <div className="rounded-xl bg-white/[0.06]" style={{ aspectRatio: '16/9' }} />
                  <div className="mt-2 px-0.5">
                    <div className="h-3 w-11/12 rounded bg-white/[0.06]" />
                    <div className="h-2.5 w-1/2 rounded bg-white/[0.04] mt-1.5" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleFolders.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-32 text-white/30">
              {favoritesOnly ? <Heart className="w-12 h-12 mb-4" /> : <ImageIcon className="w-12 h-12 mb-4" />}
              <p className="text-sm">
                {favoritesOnly ? '没有收藏的图片文件夹' : '没有找到匹配的图片文件夹'}
              </p>
            </div>
          ) : (
            /* 文件夹网格外层：空白处拖拽框选多选（Ctrl/⌘ 叠加） */
            <MarqueeSelect
              onSelect={setSelectedFolders}
              onClear={() => setFolderSelectionMode(false)}
              selectedPaths={selectedFolderPaths}
              className="-m-1 p-1"
            >
              <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {visibleFolders.map(f => (
                  <FolderCard
                    key={f.path}
                    folder={f}
                    selectionMode={folderSelectionMode}
                    selected={selectedFolderPaths.has(f.path)}
                    onToggleSelect={() => toggleFolderSelection(f.path)}
                  />
                ))}
              </div>
            </MarqueeSelect>
          )}
        </>
      ) : (
        <>
          {/* 文件夹内图片：返回按钮 + 目录 + 图片数；渲染与旧版一致 */}
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={backToImageFolders}
              title="返回图库"
              aria-label="返回图库"
              className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h2 className="text-sm font-semibold min-w-0 truncate" title={currentImageFolder}>{currentImageFolder}</h2>
            <span className="text-[11px] text-white/40 shrink-0">{images.length} 张图片</span>
          </div>
          {folderImagesLoading ? (
            <div className="grid gap-x-4 gap-y-5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="aspect-square rounded-xl bg-white/[0.06] animate-pulse" />
              ))}
            </div>
          ) : images.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-32 text-white/30">
              <ImageIcon className="w-12 h-12 mb-4" />
              <p className="text-sm">该文件夹中没有图片</p>
            </div>
          ) : (
            <div ref={gridRef} className="grid gap-x-4 gap-y-5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {images.map((img, i) => (
                <ImageCard key={img.id} image={img} index={i} onClick={() => selectImage(img)} />
              ))}
            </div>
          )}
        </>
      )}

      {/* 多选模式：底部悬浮选择条（图片文件夹） */}
      {imageFolderView === 'folders' && folderSelectionMode && (
        <SelectionBar
          selectedCount={selectedFolderPaths.size}
          filteredCount={visibleFolders.length}
          unit="图片文件夹"
          onSelectAll={() => setSelectedFolders(filteredImageFolderPaths)}
          onClear={clearFolderSelection}
          onExit={() => setFolderSelectionMode(false)}
        />
      )}

      {/* 全站唯一灯箱实例：currentImage 为 null 时自身返回 null */}
      <ImageLightbox />
    </div>
  )
}
