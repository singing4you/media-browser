// 全局状态：组合 useVideoLibrary / useImageLibrary / useTags 三个领域 hook，
// 自身只保留视图切换、搜索、标签过滤等跨领域状态
import { createContext, useContext, useState, useCallback, useMemo, type ReactNode } from 'react'
import type { VideoItem, ImageItem } from './mappers'
import type { TagInfo, ImageFolderInfo, BatchTagAssignment, AutoTagTarget } from '../api/types'
import { scanFiles, deleteFileOrFolder } from '../api'
import { useVideoLibrary, type SortMode } from './store/useVideoLibrary'
import { usePathSelection } from './store/usePathSelection'
import { useImageLibrary } from './store/useImageLibrary'
import { useTags } from './store/useTags'
import { useFeedConfig, type ViewMode, type FeedCategory } from './store/useFeedConfig'

export type { SortMode }

// 主页顶部的视图页签：视频 / 图片 / JAV（内嵌 JavBoss）/ 资源（从麻豆区爬磁力链接）
export type MediaTab = 'videos' | 'images' | 'jav' | 'crawl'

interface MediaStore {
  // 视图与搜索（灯箱打开与否由 currentImage 是否为 null 决定）
  currentTab: MediaTab
  currentVideo: VideoItem | null
  currentImage: ImageItem | null
  searchQuery: string
  setTab: (t: MediaTab) => void
  selectVideo: (v: VideoItem) => void
  selectImage: (img: ImageItem) => void
  setSearch: (q: string) => void
  closeLightbox: () => void

  // 视频库（videos 为过滤后的列表；rawVideos 为全量列表，元数据补扫用）
  videos: VideoItem[]
  rawVideos: VideoItem[]
  videosTotal: number
  loading: boolean
  sortMode: SortMode
  setSortMode: (mode: SortMode) => void
  shuffleRefresh: () => Promise<void>
  shuffleRefreshing: boolean
  getRecommendations: (video: VideoItem) => VideoItem[]
  updateVideoMetadata: (videoId: string, updates: Partial<VideoItem>) => void
  deleteVideo: (videoPath: string) => Promise<void>
  // 收藏（视频，单个或批量）：成功返回 true，失败 false；成功后才写回 store
  setVideoFavorites: (paths: string[], favorite: boolean) => Promise<boolean>

  // 视频多选（纯 UI 状态）：Ctrl/⌘+点击卡片可快速多选；「多选」开关进入/退出多选模式
  selectionMode: boolean
  selectedPaths: Set<string>
  setSelectionMode: (on: boolean) => void
  toggleVideoSelection: (videoPath: string) => void
  setSelectedVideos: (paths: string[]) => void
  clearSelection: () => void

  // 图片文件夹多选（与视频多选同构，独立状态）：图库按文件夹浏览时用
  folderSelectionMode: boolean
  selectedFolderPaths: Set<string>
  setFolderSelectionMode: (on: boolean) => void
  toggleFolderSelection: (folderPath: string) => void
  setSelectedFolders: (paths: string[]) => void
  clearFolderSelection: () => void

  // 批量给视频 / 图片文件夹追加标签（批量加标签 / AI 自动打标签共用）；成功后刷新标签候选
  addTagsToVideos: (assignments: BatchTagAssignment[]) => Promise<boolean>
  addTagsToFolders: (assignments: BatchTagAssignment[]) => Promise<boolean>

  // 设置弹窗状态：设置入口在头部，AI 打标签未配置时也可从弹窗直接打开设置
  settingsOpen: boolean
  setSettingsOpen: (open: boolean) => void

  // 标签管理弹窗状态：入口在头部右上角（视频/图片共用），内部再提供 AI 自动打标签
  tagManagerOpen: boolean
  setTagManagerOpen: (open: boolean) => void

  // 新版界面（推荐流）内打开视频：标签管理等非网格入口点击视频时用它，避免跳旧版 Watch 页
  feedWatchVideoId: string | null
  setFeedWatchVideoId: (videoId: string | null) => void

  // 全局 AI 自动打标签请求（右键「AI 自动打标签」等任意入口触发，由 Home 顶层渲染弹窗）
  autoTagRequest: { kind: AutoTagTarget; paths: string[] } | null
  openAutoTag: (kind: AutoTagTarget, paths: string[]) => void
  closeAutoTag: () => void

  // 标签
  availableTags: TagInfo[]
  allUsedTags: string[]
  tagFilters: string[]
  setTagFilters: (tags: string[]) => void
  toggleTagFilter: (tag: string) => void
  clearTagFilters: () => void
  addVideoTag: (videoPath: string, tag: string) => void
  removeVideoTag: (videoPath: string, tag: string) => void
  addFolderTag: (folderPath: string, tagName: string) => Promise<void>
  removeFolderTag: (folderPath: string, tagName: string) => Promise<void>
  deleteTagByName: (tagName: string) => Promise<void>
  renameTagByName: (oldName: string, newName: string) => Promise<void>

  // 图片库
  images: ImageItem[]
  imageFolderView: 'folders' | 'images'
  currentImageFolder: string
  setImageFolder: (folder: string) => void
  backToImageFolders: () => void
  allImageFolders: string[]
  switchToImageFolder: (direction: 1 | -1) => void
  imageFoldersData: ImageFolderInfo[]
  imageFoldersLoading: boolean
  folderImagesLoading: boolean
  filteredImageFolders: ImageFolderInfo[]
  minImageCountFilter: number
  setMinImageCountFilter: (n: number) => void
  folderImageIndexMap: Record<string, number>
  setFolderImageIndex: (folder: string, index: number) => void
  folderTagsMap: Record<string, string[]>
  // 删除图片文件夹（含图片）并重新扫描索引
  deleteFolder: (folderPath: string) => Promise<boolean>
  // 收藏（图片文件夹，单个或批量）：成功返回 true，失败 false；成功后才写回 store
  setFolderFavorites: (paths: string[], favorite: boolean) => Promise<boolean>

  // 扫描
  scanning: boolean
  triggerScan: () => Promise<void>

  // 界面模式与推荐流类别（localStorage 持久化的 UI 偏好）
  viewMode: ViewMode
  setViewMode: (mode: ViewMode) => void
  feedCategories: FeedCategory[]
  updateFeedCategories: (next: FeedCategory[]) => void
  // 推荐流：视频自动播放/解码（主推位自动播放 + 网格悬停预览）
  feedAutoDecode: boolean
  setFeedAutoDecode: (on: boolean) => void
}

const MediaContext = createContext<MediaStore | null>(null)

export function MediaProvider({ children }: { children: ReactNode }) {
  const [currentTab, setCurrentTab] = useState<MediaTab>('videos')
  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(null)
  const [currentImage, setCurrentImage] = useState<ImageItem | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [tagFilters, setTagFilters] = useState<string[]>([])
  const [scanning, setScanning] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tagManagerOpen, setTagManagerOpen] = useState(false)
  const [feedWatchVideoId, setFeedWatchVideoId] = useState<string | null>(null)
  const [autoTagRequest, setAutoTagRequest] = useState<{ kind: AutoTagTarget; paths: string[] } | null>(null)

  const videoLib = useVideoLibrary({ searchQuery, tagFilters, setCurrentVideo })
  const videoSelection = usePathSelection()
  const folderSelection = usePathSelection()
  const imageLib = useImageLibrary({ searchQuery, tagFilters })
  const tags = useTags({
    currentTab,
    videos: videoLib.rawVideos,
    updateVideoMetadata: videoLib.updateVideoMetadata,
    applyVideoTags: videoLib.applyVideoTags,
    updateAllVideoTags: videoLib.updateAllVideoTags,
    setImageFoldersData: imageLib.setImageFoldersData,
    folderTagsMap: imageLib.folderTagsMap,
    setTagFilters,
  })

  // 推荐流默认类别用「视频标签」生成（不受当前 tab 影响）
  const videoTagNames = useMemo(() => {
    const tagSet = new Set<string>()
    for (const v of videoLib.rawVideos) {
      for (const t of v.tags) tagSet.add(t)
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'zh'))
  }, [videoLib.rawVideos])

  const feedConfig = useFeedConfig(videoTagNames)

  // 解构出回调，保证 useCallback 依赖数组 lint 干净
  const { loadTagsForVideo, reload: reloadVideos } = videoLib
  const { backToImageFolders, reloadFolders } = imageLib
  const { loadAllTags } = tags

  const closeLightbox = useCallback(() => {
    setCurrentImage(null)
  }, [])

  // 全局 AI 打标签请求：任意入口（右键菜单等）设置范围，Home 顶层渲染唯一 AutoTagDialog
  const openAutoTag = useCallback((kind: AutoTagTarget, paths: string[]) => {
    if (paths.length === 0) return
    setAutoTagRequest({ kind, paths })
  }, [])
  const closeAutoTag = useCallback(() => setAutoTagRequest(null), [])

  // 切 Tab：关闭灯箱（避免覆盖层残留）、回图片文件夹首页、清掉旧 tab 的标签过滤、退出多选。
  // JAV Tab 是纯 iframe（JavBoss），这些媒体库交互状态一律复位，避免切回来时残留选中项。
  const setTab = useCallback((t: MediaTab) => {
    setCurrentTab(t)
    closeLightbox()
    backToImageFolders()
    setTagFilters([]) // 标签 chips 按 tab 拆分，旧 tab 的过滤词在新 tab 无意义
    videoSelection.setSelectionMode(false)
    folderSelection.setSelectionMode(false)
  }, [closeLightbox, backToImageFolders, videoSelection.setSelectionMode, folderSelection.setSelectionMode])

  const selectVideo = useCallback(async (v: VideoItem) => {
    setCurrentVideo(v)
    await loadTagsForVideo(v.path)
  }, [loadTagsForVideo])

  const selectImage = useCallback((img: ImageItem) => {
    setCurrentImage(img)
  }, [])

  // 删除视频时同步从多选集合移除，避免底部计数/批量操作带上已删除的视频
  const deleteVideo = useCallback(async (videoPath: string) => {
    videoSelection.removeSelected(videoPath)
    await videoLib.deleteVideo(videoPath)
  }, [videoSelection.removeSelected, videoLib.deleteVideo])

  const setSearch = useCallback((q: string) => {
    setSearchQuery(q)
  }, [])

  // 标签过滤（多选）：点击切换选中态，过滤时要求同时满足所有选中标签
  const toggleTagFilter = useCallback((tag: string) => {
    setTagFilters(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag])
  }, [])

  const clearTagFilters = useCallback(() => setTagFilters([]), [])

  // /api/scan 已在服务端同步磁盘 → DB，完成后只需重新读库
  const triggerScan = useCallback(async () => {
    setScanning(true)
    try {
      await scanFiles()
      await Promise.all([reloadVideos(), reloadFolders(), loadAllTags()])
    } catch (e) {
      console.error('Scan failed:', e)
    } finally {
      setScanning(false)
    }
  }, [reloadVideos, reloadFolders, loadAllTags])

  // 删除图片文件夹（含图片）：成功后重新扫描索引，并从文件夹多选集合移除
  const deleteFolder = useCallback(async (folderPath: string) => {
    const ok = await deleteFileOrFolder(folderPath, true)
    if (!ok) return false
    folderSelection.removeSelected(folderPath)
    await triggerScan()
    return true
  }, [folderSelection.removeSelected, triggerScan])

  const store: MediaStore = {
    currentTab,
    currentVideo,
    currentImage,
    searchQuery,
    setTab,
    selectVideo,
    selectImage,
    setSearch,
    closeLightbox,

    videos: videoLib.videos,
    rawVideos: videoLib.rawVideos,
    videosTotal: videoLib.videosTotal,
    loading: videoLib.loading,
    sortMode: videoLib.sortMode,
    setSortMode: videoLib.setSortMode,
    shuffleRefresh: videoLib.shuffleRefresh,
    shuffleRefreshing: videoLib.shuffleRefreshing,
    getRecommendations: videoLib.getRecommendations,
    updateVideoMetadata: videoLib.updateVideoMetadata,
    deleteVideo,
    // 收藏（视频）
    setVideoFavorites: videoLib.setVideoFavorites,

    // 视频多选 + 批量标签
    selectionMode: videoSelection.selectionMode,
    selectedPaths: videoSelection.selectedPaths,
    setSelectionMode: videoSelection.setSelectionMode,
    toggleVideoSelection: videoSelection.togglePath,
    setSelectedVideos: videoSelection.setSelected,
    clearSelection: videoSelection.clearSelection,
    addTagsToVideos: tags.addTagsToVideos,

    // 图片文件夹多选 + 批量标签
    folderSelectionMode: folderSelection.selectionMode,
    selectedFolderPaths: folderSelection.selectedPaths,
    setFolderSelectionMode: folderSelection.setSelectionMode,
    toggleFolderSelection: folderSelection.togglePath,
    setSelectedFolders: folderSelection.setSelected,
    clearFolderSelection: folderSelection.clearSelection,
    addTagsToFolders: tags.addTagsToFolders,

    settingsOpen,
    setSettingsOpen,
    tagManagerOpen,
    setTagManagerOpen,
    feedWatchVideoId,
    setFeedWatchVideoId,
    autoTagRequest,
    openAutoTag,
    closeAutoTag,

    availableTags: tags.availableTags,
    allUsedTags: tags.allUsedTags,
    tagFilters,
    setTagFilters,
    toggleTagFilter,
    clearTagFilters,
    addVideoTag: tags.addVideoTag,
    removeVideoTag: tags.removeVideoTag,
    addFolderTag: tags.addFolderTag,
    removeFolderTag: tags.removeFolderTag,
    deleteTagByName: tags.deleteTagByName,
    renameTagByName: tags.renameTagByName,

    images: imageLib.images,
    imageFolderView: imageLib.imageFolderView,
    currentImageFolder: imageLib.currentImageFolder,
    setImageFolder: imageLib.setImageFolder,
    backToImageFolders: imageLib.backToImageFolders,
    allImageFolders: imageLib.allImageFolders,
    switchToImageFolder: imageLib.switchToImageFolder,
    imageFoldersData: imageLib.imageFoldersData,
    imageFoldersLoading: imageLib.imageFoldersLoading,
    folderImagesLoading: imageLib.folderImagesLoading,
    filteredImageFolders: imageLib.filteredImageFolders,
    minImageCountFilter: imageLib.minImageCountFilter,
    setMinImageCountFilter: imageLib.setMinImageCountFilter,
    folderImageIndexMap: imageLib.folderImageIndexMap,
    setFolderImageIndex: imageLib.setFolderImageIndex,
    folderTagsMap: imageLib.folderTagsMap,
    deleteFolder,
    // 收藏（图片文件夹）
    setFolderFavorites: imageLib.setFolderFavorites,

    scanning,
    triggerScan,

    viewMode: feedConfig.viewMode,
    setViewMode: feedConfig.setViewMode,
    feedCategories: feedConfig.feedCategories,
    updateFeedCategories: feedConfig.updateFeedCategories,
    feedAutoDecode: feedConfig.feedAutoDecode,
    setFeedAutoDecode: feedConfig.setFeedAutoDecode,
  }

  return (
    <MediaContext.Provider value={store}>
      {children}
    </MediaContext.Provider>
  )
}

export function useMediaStore() {
  const context = useContext(MediaContext)
  if (!context) {
    throw new Error('useMediaStore must be used within MediaProvider')
  }
  return context
}
