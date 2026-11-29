import { useState, useEffect, useMemo } from 'react'
import { Film } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { useVideoMetadataBackfill } from '../../lib/store/useVideoMetadataBackfill'
import { VideoCard, VideoCardSkeleton } from './VideoCard'
import { FilterPanel } from './FilterPanel'
import { SelectionBar } from './SelectionBar'
import { MarqueeSelect } from './MarqueeSelect'
import { ImageGallery } from '../gallery/ImageGallery'

const VIDEO_GRID_CLASS = 'grid gap-x-4 gap-y-8 grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'

// 经典界面网格：视频分支 + （图片 Tab）共享图库 ImageGallery。
// 交互：Ctrl/⌘+点击或鼠标框选多选；批量分类走卡片右键菜单；顶部不再有多选/批量操作条。
export function MediaGrid() {
  const { currentTab, videos, rawVideos, loading, updateVideoMetadata, videosTotal, selectionMode, selectedPaths, setSelectionMode, toggleVideoSelection, setSelectedVideos, clearSelection } = useMediaStore()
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

  // 补读缺失的时长/封面（与推荐流共用）：传全量列表，不受搜索/标签过滤影响
  useVideoMetadataBackfill(rawVideos, currentTab === 'videos', updateVideoMetadata)

  // 筛选结果的路径列表（全选筛选的兜底范围）
  const filteredVideoPaths = useMemo(() => filteredVideos.map(v => v.path), [filteredVideos])

  // 视频多选只对视频网格有意义：切到图片 Tab 时退出并清空
  useEffect(() => {
    if (currentTab !== 'videos' && selectionMode) setSelectionMode(false)
  }, [currentTab, selectionMode, setSelectionMode])
  // 卸载（切到推荐流界面 / 离开主页）时清空视频多选：避免不可见的旧选中让推荐流里的右键菜单误判为批量作用域
  useEffect(() => () => setSelectionMode(false), [setSelectionMode])

  // 图片 Tab：整套图库（文件夹网格/框选/右键分类/图片网格/灯箱）由共享 ImageGallery 渲染
  if (currentTab === 'images') return <ImageGallery />

  return (
    <div className={selectionMode ? 'pb-24' : undefined}>
      {/* Duration / size filter */}
      {!loading && (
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
      ) : (
        <>
          {/* 视频网格外层：空白处拖拽框选多选（Ctrl/⌘ 叠加）；容器留一点 padding 便于从边缘起拖 */}
          <MarqueeSelect
            onSelect={setSelectedVideos}
            onClear={() => setSelectionMode(false)}
            selectedPaths={selectedPaths}
            className="-m-1 p-1"
          >
            <div className={VIDEO_GRID_CLASS}>
              {filteredVideos.map(video => (
                <VideoCard
                  key={video.id}
                  video={video}
                  previewEnabled={!selectionMode}
                  selectionMode={selectionMode}
                  selected={selectedPaths.has(video.path)}
                  onToggleSelect={() => toggleVideoSelection(video.path)}
                />
              ))}
              {filteredVideos.length === 0 && (
                <div className="col-span-full flex flex-col items-center justify-center py-32 text-white/30">
                  <Film className="w-12 h-12 mb-4" />
                  <p className="text-sm">没有找到匹配的视频</p>
                </div>
              )}
            </div>
          </MarqueeSelect>

          {filteredVideos.length > 0 && (
            <div className="text-center py-8 text-[11px] text-white/20">
              已显示全部 {videosTotal || videos.length} 个视频
            </div>
          )}
        </>
      )}

      {/* 多选模式：底部悬浮选择条（视频） */}
      {selectionMode && (
        <SelectionBar
          selectedCount={selectedPaths.size}
          filteredCount={filteredVideos.length}
          onSelectAll={() => setSelectedVideos(filteredVideoPaths)}
          onClear={clearSelection}
          onExit={() => setSelectionMode(false)}
        />
      )}
    </div>
  )
}
