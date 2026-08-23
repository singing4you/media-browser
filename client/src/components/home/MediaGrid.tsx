import { useState, useEffect, useRef, useMemo } from 'react'
import { Film, Image as ImageIcon, ChevronLeft } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { API_BASE } from '../../config'
import { formatDuration } from '../../lib/media-utils'
import { fetchVideoMetadataBatch } from '../../api'
import { type ImageItem, type VideoItem } from '../../lib/mappers'
import { VideoCard, VideoCardSkeleton } from './VideoCard'
import { ImageCard } from './ImageCard'
import { FolderCard } from './FolderCard'
import { FilterPanel } from './FilterPanel'

const VIDEO_GRID_CLASS = 'grid gap-x-4 gap-y-8 grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'

export function MediaGrid() {
  const { currentTab, videos, images, loading, updateVideoMetadata, videosTotal, imageFolderView, currentImageFolder, backToImageFolders, selectImage, filteredImageFolders, imageFoldersLoading, folderImagesLoading, currentImage, folderImageIndexMap } = useMediaStore()
  const fetchedPathsRef = useRef<Set<string>>(new Set())
  const isFetchingRef = useRef(false)
  // 目录内图片网格定位：进入目录 / 关闭灯箱后，滚动到该目录上次查看的图片
  const gridRef = useRef<HTMLDivElement>(null)
  const lastScrolledFolderRef = useRef('')
  const prevCurrentImageRef = useRef<ImageItem | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [durationMin, setDurationMin] = useState(0)       // seconds
  const [durationMax, setDurationMax] = useState(0)       // 0 = no limit
  const [sizeMin, setSizeMin] = useState(0)               // MB
  const [sizeMax, setSizeMax] = useState(0)               // 0 = no limit

  // store 已完成搜索/标签过滤与排序，这里只叠加时长/大小过滤
  const filteredVideos = useMemo(() => {
    let result = videos
    // Duration filter (seconds)
    if (durationMin > 0) {
      result = result.filter(v => (v.durationSeconds || 0) >= durationMin)
    }
    if (durationMax > 0) {
      result = result.filter(v => (v.durationSeconds || 0) <= durationMax)
    }
    // Size filter (bytes -> MB: size is in bytes)
    if (sizeMin > 0) {
      const minBytes = sizeMin * 1024 * 1024
      result = result.filter(v => (v.size || 0) >= minBytes)
    }
    if (sizeMax > 0) {
      const maxBytes = sizeMax * 1024 * 1024
      result = result.filter(v => (v.size || 0) <= maxBytes)
    }
    return result
  }, [videos, durationMin, durationMax, sizeMin, sizeMax])

  useEffect(() => {
    if (currentTab !== 'videos') return
    const batchSize = 20
    const fetchMetadataForBatch = async () => {
      const toFetch = [...filteredVideos.slice(0, 200)]
        .filter(v => !v.metadataLoaded)
        .slice(0, batchSize)
      if (toFetch.length === 0) return
      const batchPaths = toFetch.map(v => v.path).filter(p => {
        if (fetchedPathsRef.current.has(p)) return false
        fetchedPathsRef.current.add(p)
        return true
      })
      if (batchPaths.length === 0) return
      isFetchingRef.current = true
      try {
        const metaMap = await fetchVideoMetadataBatch(batchPaths)
        for (const [p, meta] of Object.entries(metaMap)) {
          if (meta) {
            const updates: Partial<VideoItem> = {
              duration: formatDuration(meta.duration),
              durationSeconds: meta.duration,
              metadataLoaded: true,
            }
            if (meta.thumbnail) {
              updates.thumbnail = meta.thumbnail.startsWith('http')
                ? meta.thumbnail
                : `${API_BASE}${meta.thumbnail}`
            }
            updateVideoMetadata(p, updates)
          }
        }
      } catch (err) {
        console.error('Batch metadata fetch failed:', err)
      } finally {
        isFetchingRef.current = false
      }
    }
    if (!isFetchingRef.current) {
      fetchMetadataForBatch()
    }
  }, [filteredVideos, currentTab, updateVideoMetadata])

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

  // 视频/图片列表均为后端全量返回，store 已完成搜索/标签过滤与排序，这里只叠加时长/大小过滤

  return (
    <div>
      {/* Duration / size filter (videos tab) */}
      {currentTab === 'videos' && !loading && (
        <FilterPanel
          open={filterOpen}
          onToggle={() => setFilterOpen(prev => !prev)}
          durationMin={durationMin}
          durationMax={durationMax}
          sizeMin={sizeMin}
          sizeMax={sizeMax}
          onDurationMinChange={setDurationMin}
          onDurationMaxChange={setDurationMax}
          onSizeMinChange={setSizeMin}
          onSizeMaxChange={setSizeMax}
          onClear={() => { setDurationMin(0); setDurationMax(0); setSizeMin(0); setSizeMax(0) }}
          loadedCount={filteredVideos.length}
          totalCount={videosTotal}
        />
      )}

      {loading ? (
        <div className={VIDEO_GRID_CLASS}>
          {Array.from({ length: 18 }).map((_, i) => (
            <VideoCardSkeleton key={i} />
          ))}
        </div>
      ) : currentTab === 'videos' ? (
        <>
          <div className={VIDEO_GRID_CLASS}>
            {filteredVideos.map(video => (
              <VideoCard key={video.id} video={video} />
            ))}
            {filteredVideos.length === 0 && (
              <div className="col-span-full flex flex-col items-center justify-center py-32 text-white/30">
                <Film className="w-12 h-12 mb-4" />
                <p className="text-sm">没有找到匹配的视频</p>
              </div>
            )}
          </div>

          {filteredVideos.length > 0 && (
            <div className="text-center py-8 text-[11px] text-white/20">
              已显示全部 {videosTotal || videos.length} 个视频
            </div>
          )}
        </>
      ) : imageFolderView === 'folders' ? (
        /* 图片文件夹列表（来自后端数据库全量查询） */
        <>
          {(() => {
            if (imageFoldersLoading) {
              return (
                <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {Array.from({ length: 12 }).map((_, i) => (
                    <div key={i} className="aspect-square rounded-xl bg-white/[0.06] animate-pulse" />
                  ))}
                </div>
              )
            }
            if (filteredImageFolders.length === 0) {
              return <div className="flex flex-col items-center justify-center py-32 text-white/30">
                <ImageIcon className="w-12 h-12 mb-4" />
                <p className="text-sm">没有找到匹配的图片文件夹</p>
              </div>
            }
            return (
              <div className="grid gap-4 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {filteredImageFolders.map(f => (
                  <FolderCard key={f.path} folder={f} />
                ))}
              </div>
            )
          })()}
        </>
      ) : imageFolderView === 'images' ? (
        /* 图片文件夹内的图片 */
        <>
          <div className="flex items-center gap-3 mb-4">
            <button
              onClick={backToImageFolders}
              className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h2 className="text-sm font-semibold">{currentImageFolder}</h2>
            <span className="text-[11px] text-white/40">{images.length} 张图片</span>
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
      ) : (
          <div className="flex flex-col items-center justify-center py-32 text-white/30">
            <ImageIcon className="w-12 h-12 mb-4" />
            <p className="text-sm">没有找到相关内容</p>
          </div>
        )}
    </div>
  )
}
