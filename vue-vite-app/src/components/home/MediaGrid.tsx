import { useState, useEffect, useRef, useMemo } from 'react'
import { Film, Image as ImageIcon, ChevronLeft } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { API_BASE } from '../../config'
import { formatDuration, fetchVideoMetadataBatch, type VideoItem, type ImageItem } from '../../lib/media-adapter'
import { VideoCard, VideoCardSkeleton } from './VideoCard'
import { ImageCard } from './ImageCard'
import { FolderCard } from './FolderCard'
import { FilterPanel } from './FilterPanel'

const VIDEO_GRID_CLASS = 'grid gap-x-4 gap-y-8 grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'

export function MediaGrid() {
  const { currentTab, videos, images, loading, searching, updateVideoMetadata, videosTotal, tagFilter, imageFolderView, currentImageFolder, backToImageFolders, selectImage, filteredImageFolders, imageFoldersLoading, currentFolder, folderImagesLoading, serverScanStatus } = useMediaStore()
  const fetchedPathsRef = useRef<Set<string>>(new Set())
  const isFetchingRef = useRef(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [durationMin, setDurationMin] = useState(0)       // seconds
  const [durationMax, setDurationMax] = useState(0)       // 0 = no limit
  const [sizeMin, setSizeMin] = useState(0)               // MB
  const [sizeMax, setSizeMax] = useState(0)               // 0 = no limit

  const filteredVideos = useMemo(() => {
    let result = videos
    if (tagFilter) {
      // 层级前缀匹配：选中 "动作电影" 同时命中 "动作电影-成龙"
      result = result.filter(v => v.tags.some(t => t === tagFilter || t.startsWith(tagFilter + '-')))
    }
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
  }, [videos, tagFilter, durationMin, durationMax, sizeMin, sizeMax])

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
            if (meta.previewFrames) {
              updates.previewFrames = meta.previewFrames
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

  // 视频/图片列表均为后端全量返回，这里只做前端筛选
  const displayedItems = currentTab === 'videos' ? filteredVideos : images

  return (
    <div>
      {/* Server scanning status bar */}
      {serverScanStatus && serverScanStatus.running && (
        <div className="mb-4 p-3 rounded-xl bg-blue-500/10 border border-blue-500/20">
          <div className="flex items-center gap-3">
            <div className="w-4 h-4 border-2 border-blue-400/30 border-t-blue-400 rounded-full animate-spin shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-xs text-blue-300/90 font-medium">
                服务器正在扫描媒体文件...
              </div>
              <div className="text-[10px] text-blue-300/50 mt-0.5">
                {serverScanStatus.currentRoot ? `正在扫描: ${serverScanStatus.currentRoot}` : ''}
                {' · '}进度: {serverScanStatus.progress}%
                {serverScanStatus.totalFiles > 0 && ` · 已发现: ${serverScanStatus.totalFiles} 个文件`}
              </div>
              {/* Progress bar */}
              <div className="mt-1.5 h-1 bg-blue-500/10 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-400/60 rounded-full transition-all duration-500"
                  style={{ width: `${serverScanStatus.progress}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}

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
          loadedCount={displayedItems.length}
          totalCount={videosTotal}
        />
      )}

      {loading || (searching && videos.length === 0) ? (
        <div className={VIDEO_GRID_CLASS}>
          {Array.from({ length: 18 }).map((_, i) => (
            <VideoCardSkeleton key={i} />
          ))}
        </div>
      ) : currentTab === 'videos' && !loading ? (
        <>
          <div className={VIDEO_GRID_CLASS}>
            {(displayedItems as VideoItem[])
              .filter(v => {
                if (currentFolder) {
                  const pathParts = v.path.replace(/\\/g, '/').split('/')
                  return pathParts.includes(currentFolder)
                }
                return true
              })
              .map(video => {
                return <VideoCard key={video.id} video={video} />
              })}
            {(displayedItems as VideoItem[])
              .filter(v => {
                if (currentFolder) {
                  const pathParts = v.path.replace(/\\/g, '/').split('/')
                  return pathParts.includes(currentFolder)
                }
                return true
              })
              .length === 0 && (
              <div className="col-span-full flex flex-col items-center justify-center py-32 text-white/30">
                <Film className="w-12 h-12 mb-4" />
                <p className="text-sm">没有找到匹配的视频</p>
              </div>
            )}
          </div>

          {!searching && displayedItems.length > 0 && (
            <div className="text-center py-8 text-[11px] text-white/20">
              已显示全部 {videosTotal || videos.length} 个视频
            </div>
          )}
        </>
      ) : currentTab === 'images' && imageFolderView === 'folders' ? (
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
      ) : currentTab === 'images' && imageFolderView === 'images' ? (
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
            <div className="grid gap-x-4 gap-y-5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {(images as ImageItem[]).map(img => (
                <ImageCard key={img.id} image={img} onClick={() => selectImage(img)} />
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
