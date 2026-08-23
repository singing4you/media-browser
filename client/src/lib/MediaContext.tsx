// 全局状态：组合 useVideoLibrary / useImageLibrary / useTags 三个领域 hook，
// 自身只保留视图切换、搜索、标签过滤等跨领域状态
import { createContext, useContext, useState, useCallback, type ReactNode } from 'react'
import type { VideoItem, ImageItem } from './mappers'
import type { TagInfo, ImageFolderInfo } from '../api/types'
import { scanFiles } from '../api'
import { useVideoLibrary, type SortMode } from './store/useVideoLibrary'
import { useImageLibrary } from './store/useImageLibrary'
import { useTags } from './store/useTags'

export type { SortMode }

interface MediaStore {
  // 视图与搜索（灯箱打开与否由 currentImage 是否为 null 决定）
  currentTab: 'videos' | 'images'
  currentVideo: VideoItem | null
  currentImage: ImageItem | null
  searchQuery: string
  setTab: (t: 'videos' | 'images') => void
  selectVideo: (v: VideoItem) => void
  selectImage: (img: ImageItem) => void
  setSearch: (q: string) => void
  closeLightbox: () => void

  // 视频库（videos 为过滤后的列表）
  videos: VideoItem[]
  videosTotal: number
  loading: boolean
  sortMode: SortMode
  setSortMode: (mode: SortMode) => void
  shuffleRefresh: (count?: number) => Promise<void>
  shuffleRefreshing: boolean
  getRecommendations: (video: VideoItem) => VideoItem[]
  updateVideoMetadata: (videoId: string, updates: Partial<VideoItem>) => void
  deleteVideo: (videoPath: string) => Promise<void>

  // 标签
  availableTags: TagInfo[]
  allUsedTags: string[]
  tagFilters: string[]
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

  // 扫描
  scanning: boolean
  triggerScan: () => Promise<void>
}

const MediaContext = createContext<MediaStore | null>(null)

export function MediaProvider({ children }: { children: ReactNode }) {
  const [currentTab, setCurrentTab] = useState<'videos' | 'images'>('videos')
  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(null)
  const [currentImage, setCurrentImage] = useState<ImageItem | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [tagFilters, setTagFilters] = useState<string[]>([])
  const [scanning, setScanning] = useState(false)

  const videoLib = useVideoLibrary({ searchQuery, tagFilters, setCurrentVideo })
  const imageLib = useImageLibrary({ searchQuery, tagFilters })
  const tags = useTags({
    currentTab,
    videos: videoLib.rawVideos,
    updateVideoMetadata: videoLib.updateVideoMetadata,
    updateAllVideoTags: videoLib.updateAllVideoTags,
    setImageFoldersData: imageLib.setImageFoldersData,
    folderTagsMap: imageLib.folderTagsMap,
    setFolderTagsMap: imageLib.setFolderTagsMap,
    setTagFilters,
  })

  // 解构出回调，保证 useCallback 依赖数组 lint 干净
  const { loadTagsForVideo, reload: reloadVideos } = videoLib
  const { backToImageFolders, reloadFolders } = imageLib
  const { loadAllTags } = tags

  const setTab = useCallback((t: 'videos' | 'images') => {
    setCurrentTab(t)
    backToImageFolders()
    setTagFilters([]) // 标签 chips 按 tab 拆分，旧 tab 的过滤词在新 tab 无意义
  }, [backToImageFolders])

  const selectVideo = useCallback(async (v: VideoItem) => {
    setCurrentVideo(v)
    await loadTagsForVideo(v.path)
  }, [loadTagsForVideo])

  const selectImage = useCallback((img: ImageItem) => {
    setCurrentImage(img)
  }, [])

  const setSearch = useCallback((q: string) => {
    setSearchQuery(q)
  }, [])

  const closeLightbox = useCallback(() => {
    setCurrentImage(null)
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
    videosTotal: videoLib.videosTotal,
    loading: videoLib.loading,
    sortMode: videoLib.sortMode,
    setSortMode: videoLib.setSortMode,
    shuffleRefresh: videoLib.shuffleRefresh,
    shuffleRefreshing: videoLib.shuffleRefreshing,
    getRecommendations: videoLib.getRecommendations,
    updateVideoMetadata: videoLib.updateVideoMetadata,
    deleteVideo: videoLib.deleteVideo,

    availableTags: tags.availableTags,
    allUsedTags: tags.allUsedTags,
    tagFilters,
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

    scanning,
    triggerScan,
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
