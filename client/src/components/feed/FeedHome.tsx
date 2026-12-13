// 推荐流首页（抖音式布局）：无侧边栏，顶部视频/图片 Tab + 类别选项栏 + 主推播放器 + 视频网格。
// 点击视频在推荐流内打开全屏沉浸播放层（FeedWatchOverlay），不跳转旧 Watch 页。
// 图片 Tab：不渲染类别栏 / 主推播放器 / 视频网格，改为共享图库 ImageGallery（与经典界面同一组件）。
import { useEffect, useMemo, useState } from 'react'
import { Film } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { useVideoMetadataBackfill } from '../../lib/store/useVideoMetadataBackfill'
import { FAVORITES_CATEGORY_ID } from '../../lib/store/useFeedConfig'
import { normalizeSearchQuery } from '../../lib/media-utils'
import type { VideoItem } from '../../lib/mappers'
import { FeedHeader } from './FeedHeader'
import { CategoryBar } from './CategoryBar'
import { HeroPlayer } from './HeroPlayer'
import { FeedPlayerTile } from './FeedPlayerTile'
import { FeedWatchOverlay } from './FeedWatchOverlay'
import { VideoCardSkeleton } from '../home/VideoCard'
import { MarqueeSelect } from '../home/MarqueeSelect'
import { SelectionBar } from '../home/SelectionBar'
import { ImageGallery } from '../gallery/ImageGallery'

const FEED_GRID_CLASS = 'grid gap-x-4 gap-y-6 grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6'

// 图片 Tab / 收藏视图的标签筛选没有「类别锁定 / 置灰」概念；用模块级常量避免每次渲染生成新引用
const NO_LOCKED_TAGS: string[] = []
const NO_DISABLED_TAGS = new Set<string>()

export function FeedHome() {
  const {
    currentTab, tagFilters, setTagFilters, videos, rawVideos, videosTotal, loading,
    searchQuery, setSearch,
    feedCategories, updateVideoMetadata, feedAutoDecode, allUsedTags,
    selectionMode, selectedPaths, setSelectionMode, toggleVideoSelection, setSelectedVideos, clearSelection,
    feedWatchVideoId, setFeedWatchVideoId,
  } = useMediaStore()
  const [activeCategoryId, setActiveCategoryId] = useState('all')
  const [userTagFilters, setUserTagFilters] = useState<string[]>([])
  // 全屏沉浸播放层：非 null 时打开（起始视频 id + 接续的播放进度 + 打开时的播放列表快照）。
  // 播放列表用快照而不是实时 filteredVideos：收藏视图里取消当前视频的收藏会让它从筛选结果里消失，
  // 实时列表会导致播放层 index 错位甚至直接卸载；快照保证播放层在观看期间稳定。
  const [watchTarget, setWatchTarget] = useState<{ id: string; startTime: number; playlist: VideoItem[] } | null>(null)
  // 全屏层关闭时回传的进度：对应视频的主推/预览从该位置接着播
  const [resume, setResume] = useState<{ id: string; time: number } | null>(null)

  // 与经典界面一致：补读缺失的时长/封面（传全量列表，不受推荐流类别标签过滤影响）
  useVideoMetadataBackfill(rawVideos, !loading, updateVideoMetadata)

  // 内置「收藏」类别（CategoryBar 固定渲染，不在 feedCategories 里）：只展示已收藏视频
  const isFavoritesView = activeCategoryId === FAVORITES_CATEGORY_ID
  // 类别被删除后回退到第一个类别；收藏视图没有对应类别（无锁定标签）
  const activeCategory = isFavoritesView ? null : (feedCategories.find(c => c.id === activeCategoryId) ?? feedCategories[0] ?? null)
  const lockedTags = activeCategory?.tags ?? NO_LOCKED_TAGS

  // 切换类别时，清除用户额外勾选的标签（当前类别的标签会作为默认锁定项保留）
  useEffect(() => {
    setUserTagFilters([])
  }, [activeCategoryId])

  // 最终生效的标签 = 当前类别绑定标签（锁定）+ 用户额外勾选的标签
  const effectiveTagFilters = useMemo(
    () => [...new Set([...lockedTags, ...userTagFilters])],
    [lockedTags, userTagFilters]
  )

  // 搜索是否生效（全库搜索）：归一化后非空才算搜索，纯空格不算
  const searchActive = normalizeSearchQuery(searchQuery) !== ''

  // 标签多选筛选：有生效标签时直接按标签过滤全库视频（忽略当前类别），要求同时满足所有生效标签；
  // 收藏视图先只保留已收藏视频，再叠加标签过滤。
  // 搜索时这些隐式筛选全部跳过（store 的 videos 已按搜索词过滤）：否则当前类别/收藏/旧标签筛选
  // 会把明明在库里的视频过滤掉，用户看到的就是“搜索不到”。
  const filteredVideos = useMemo(() => {
    if (searchActive) return videos
    let items = isFavoritesView ? videos.filter(v => v.isFavorite) : videos
    if (effectiveTagFilters.length > 0) {
      items = items.filter(v => effectiveTagFilters.every(tf => v.tags.includes(tf)))
    }
    // 收藏视图按收藏时间倒序，不受随机/其他排序影响
    if (isFavoritesView) items = [...items].sort((a, b) => b.favoritedAt - a.favoritedAt)
    return items
  }, [videos, effectiveTagFilters, isFavoritesView, searchActive])

  // 收藏类别栏角标：全量视频的收藏数（不受当前类别/标签筛选影响）
  const favoriteCount = useMemo(() => rawVideos.filter(v => v.isFavorite).length, [rawVideos])

  // 无法产生任何结果的标签置灰：在已有生效标签基础上再勾选该标签后没有视频
  const disabledTags = useMemo(() => {
    const set = new Set<string>(lockedTags)
    for (const tag of allUsedTags) {
      if (effectiveTagFilters.includes(tag)) continue
      const hasMatch = videos.some(v => [...effectiveTagFilters, tag].every(t => v.tags.includes(t)))
      if (!hasMatch) set.add(tag)
    }
    return set
  }, [allUsedTags, videos, effectiveTagFilters, lockedTags])

  // 搜索时结果全部以网格展示（不做主推/侧栏布局），避免“只有 1 个结果时只显示成主推播放器、
  // 看起来像没搜到”；类别/收藏视图仍保持主推布局
  const heroVideo = searchActive ? null : (filteredVideos[0] ?? null)
  const sideVideos = searchActive ? [] : filteredVideos.slice(1, 3)
  const gridVideos = searchActive ? filteredVideos : (heroVideo ? filteredVideos.slice(3) : filteredVideos)
  const filteredVideoPaths = useMemo(() => filteredVideos.map(v => v.path), [filteredVideos])

  const isImageTab = currentTab === 'images'
  const isJavTab = currentTab === 'jav'
  const isCrawlTab = currentTab === 'crawl'

  // 消费「打开视频」请求（标签管理等非网格入口在推荐流里点视频）：
  // 在 rawVideos 里找到该视频 → 打开新版全屏沉浸层（不跳旧版 /watch）；找不到则忽略。
  // 无论是否命中都清空请求，避免列表刷新时重复触发。
  useEffect(() => {
    if (!feedWatchVideoId) return
    const video = rawVideos.find(v => v.id === feedWatchVideoId)
    setFeedWatchVideoId(null)
    if (!video) return
    // 外部入口（标签管理等）用全量 rawVideos 作为播放列表，而不是当前筛选结果
    setWatchTarget({ id: video.id, startTime: 0, playlist: rawVideos })
  }, [feedWatchVideoId, rawVideos, setFeedWatchVideoId])

  // 视频多选只对视频 Tab 有意义：切到图片 Tab 时退出并清空；离开推荐流时一并清理
  useEffect(() => {
    if (isImageTab && selectionMode) setSelectionMode(false)
  }, [isImageTab, selectionMode, setSelectionMode])
  useEffect(() => () => setSelectionMode(false), [setSelectionMode])

  return (
    <div className="bg-[#161823] text-white min-h-screen">
      {/* 标签筛选按 Tab 切换数据源：视频=类别锁定 + 用户勾选；图片=图片文件夹标签（store.tagFilters） */}
      <FeedHeader
        tagFilters={isImageTab ? tagFilters : effectiveTagFilters}
        lockedTags={isImageTab ? NO_LOCKED_TAGS : lockedTags}
        disabledTags={isImageTab ? NO_DISABLED_TAGS : disabledTags}
        onTagFiltersChange={isImageTab
          ? setTagFilters
          : next => setUserTagFilters(next.filter(t => !lockedTags.includes(t)))}
      />

      {isJavTab || isCrawlTab ? (
        /* JAV / 资源 Tab：这里只留占位高度，真正的面板由 Home 顶层常驻渲染
           （固定在头部下方；切走再切回不重载，面板内的浏览位置/抓取结果保留） */
        <div className="h-[calc(100vh-3.5rem)]" />
      ) : isImageTab ? (
        /* 图片 Tab：纯图库（无类别栏 / 主推播放器 / 视频网格） */
        <main className="px-4 md:px-6 py-4 md:py-5 max-w-[2200px]">
          <ImageGallery />
        </main>
      ) : (
        <>
          <CategoryBar
            activeId={isFavoritesView ? FAVORITES_CATEGORY_ID : (activeCategory?.id ?? 'all')}
            favoriteCount={favoriteCount}
            // 点类别 = 退出搜索：避免搜索态与类别态互相矛盾（搜索是全库的，类别是局部筛选）
            onChange={id => {
              setActiveCategoryId(id)
              setResume(null)
              if (searchActive) setSearch('')
            }}
          />

          <main className="px-4 md:px-6 py-4 md:py-5 max-w-[2200px]">
            {loading ? (
              <div className={FEED_GRID_CLASS}>
                {Array.from({ length: 18 }).map((_, i) => (
                  <VideoCardSkeleton key={i} />
                ))}
              </div>
            ) : filteredVideos.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-32 text-white/30">
                <Film className="w-12 h-12 mb-4" />
                <p className="text-sm">
                  {searchActive
                    ? `没有找到包含「${searchQuery.trim()}」的视频，试试更短的关键词，或直接粘贴文件/目录路径`
                    : effectiveTagFilters.length > 0
                      ? '没有同时满足所选标签的视频'
                      : isFavoritesView
                        ? '还没有收藏的视频，点击卡片左下角的爱心收藏'
                        : activeCategory && activeCategory.tags.length > 0
                          ? '该类别下暂无视频，可在类别管理中调整绑定的标签'
                          : '没有找到匹配的视频'}
                </p>
              </div>
            ) : (
              <>
                {/* 主推区：大图播放器 + 右侧两个推荐位（仅桌面端显示右侧）；
                    全屏播放层打开时卸载主推播放器，避免后台继续出声/占解码资源 */}
                {heroVideo && !watchTarget && (
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
                    <div className="lg:col-span-2 aspect-video">
                      <HeroPlayer
                        video={heroVideo}
                        startTime={resume && resume.id === heroVideo.id ? resume.time : 0}
                        onOpen={(v, t) => setWatchTarget({ id: v.id, startTime: t ?? 0, playlist: filteredVideos })}
                      />
                    </div>
                    {/* 侧栏用 minmax(0,1fr) 行高：禁止卡片内容撑高行，两张卡片精确平分主推位高度 */}
                    {sideVideos.length > 0 && (
                      <div
                        className="hidden lg:grid gap-4 content-start"
                        style={{ gridTemplateRows: `repeat(${sideVideos.length}, minmax(0, 1fr))` }}
                      >
                        {sideVideos.map(v => (
                          <FeedPlayerTile
                            key={v.id}
                            video={v}
                            previewEnabled={feedAutoDecode && !selectionMode}
                            compact
                            startTime={resume && resume.id === v.id ? resume.time : 0}
                            onOpen={(v2, t) => setWatchTarget({ id: v2.id, startTime: t ?? 0, playlist: filteredVideos })}
                            selectionMode={selectionMode}
                            selected={selectedPaths.has(v.path)}
                            onToggleSelect={() => toggleVideoSelection(v.path)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 视频网格：空白处拖拽框选多选（Ctrl/⌘ 叠加），Ctrl/⌘+点击卡片同视频库 */}
                <MarqueeSelect
                  onSelect={setSelectedVideos}
                  onClear={() => setSelectionMode(false)}
                  selectedPaths={selectedPaths}
                  className="-m-1 p-1"
                >
                  <div className={FEED_GRID_CLASS}>
                    {gridVideos.map(video => (
                      <FeedPlayerTile
                        key={video.id}
                        video={video}
                        previewEnabled={feedAutoDecode && !selectionMode}
                        startTime={resume && resume.id === video.id ? resume.time : 0}
                        onOpen={(v, t) => setWatchTarget({ id: v.id, startTime: t ?? 0, playlist: filteredVideos })}
                        selectionMode={selectionMode}
                        selected={selectedPaths.has(video.path)}
                        onToggleSelect={() => toggleVideoSelection(video.path)}
                      />
                    ))}
                  </div>
                </MarqueeSelect>

                <div className="text-center py-8 text-[11px] text-white/20">
                  {searchActive
                    ? `全库搜索：已显示全部 ${filteredVideos.length} 个视频（共 ${videosTotal} 个）${
                        isFavoritesView || effectiveTagFilters.length > 0 ? ' · 搜索时已忽略类别/标签/收藏筛选' : ''
                      }`
                    : `已显示全部 ${filteredVideos.length} 个视频${videosTotal ? `（库中共 ${videosTotal} 个）` : ''}`}
                </div>

                {/* 视频多选悬浮条：全选筛选/清空/退出；批量分类在右键菜单里 */}
                {selectionMode && (
                  <SelectionBar
                    selectedCount={selectedPaths.size}
                    filteredCount={filteredVideos.length}
                    onSelectAll={() => setSelectedVideos(filteredVideoPaths)}
                    onClear={clearSelection}
                    onExit={() => setSelectionMode(false)}
                  />
                )}
              </>
            )}
          </main>
        </>
      )}

      {/* 全屏沉浸播放层（抖音式）：↑/↓ 切换，Esc 关闭；关闭时回传进度接着播。
          放在 Tab 分支外：标签管理等外部入口打开的播放层，不受当前筛选结果是否为空影响。 */}
      {watchTarget && (
        <FeedWatchOverlay
          // 外部入口可能在播放层已打开时再发请求：用 key 确保按新 id 重新挂载（正常入口 id 不变，不受影响）
          key={watchTarget.id}
          videos={watchTarget.playlist}
          initialId={watchTarget.id}
          startTime={watchTarget.startTime}
          onClose={result => {
            if (result) setResume({ id: result.videoId, time: result.time })
            setWatchTarget(null)
          }}
        />
      )}
    </div>
  )
}
