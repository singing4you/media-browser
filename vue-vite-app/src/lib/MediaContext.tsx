import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react'

export type SortMode = 'default' | 'random' | 'name' | 'size' | 'date'

import {
  type VideoItem,
  type ImageItem,
  type TagInfo,
  type MediaFile,
  type ImageFolderInfo,
  fetchImages,
  fetchVideosDb,
  mapFileToVideoItem,
  mapFileToImageItem,
  fetchTags,
  renameTagByName as apiRenameTagByName,
  deleteTagByName as apiDeleteTagByName,
  fetchVideoTags,
  addTagToVideo as apiAddTagToVideo,
  removeTagFromVideo as apiRemoveTagFromVideo,
  searchMediaFiles,
  fetchImageFolders,
  fetchImagesByFolder,
  fetchImageFolderTags,
  addTagToImageFolder,
  removeTagFromImageFolder,
  deleteFileOrFolder,
  scanFiles,
  fetchScanStatus,
  type ScanStatus,
} from './media-adapter'
import {
  loadLocalTags,
  addTagToVideo as addLocalTagToVideo,
  removeTagFromVideo as removeLocalTagFromVideo,
  getAllUniqueTags,
  removeTagFromAll,
  renameTagForAll,
  type LocalTagMap,
} from './local-tags'

// 文件夹列表项的 tags 字段 → folderTagsMap
function buildFolderTagsMap(folders: ImageFolderInfo[]): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  for (const f of folders) {
    if (f.tags && f.tags.length > 0) map[f.path] = f.tags
  }
  return map
}

interface MediaStore {
  currentView: 'home' | 'watch' | 'lightbox'
  currentTab: 'videos' | 'images'
  activeCategory: string
  currentVideo: VideoItem | null
  currentImage: ImageItem | null
  searchQuery: string
  searching: boolean
  isPlaying: boolean
  setIsPlaying: (playing: boolean) => void
  currentTime: number
  videos: VideoItem[]
  videosTotal: number
  images: ImageItem[]
  loading: boolean
  availableTags: TagInfo[]
  currentFolder: string

  setView: (v: 'home' | 'watch' | 'lightbox') => void
  setTab: (t: 'videos' | 'images') => void
  setCategory: (c: string) => void
  selectVideo: (v: VideoItem) => void
  selectImage: (img: ImageItem) => void
  setSearch: (q: string) => void
  goHome: () => void
  togglePlay: () => void
  seekTo: (t: number) => void
  setCurrentTime: (t: number) => void
  updateCurrentVideo: (updates: Partial<VideoItem>) => void
  getRecommendations: (video: VideoItem) => VideoItem[]
  setCurrentFolder: (folder: string) => void
  updateVideoMetadata: (videoId: string, updates: Partial<VideoItem>) => void
  deleteVideo: (videoPath: string) => Promise<void>
  shuffled: boolean
  shuffleVideos: () => void
  shuffleRefresh: (count?: number) => Promise<void>
  shuffleRefreshing: boolean
  sortMode: SortMode
  setSortMode: (mode: SortMode) => void
  currentPage: number
  setCurrentPage: (page: number) => void
  pageSize: number
  setPageSize: (size: number) => void
  localTags: LocalTagMap
  localAllTags: string[]
  addLocalTag: (videoPath: string, tag: string) => void
  removeLocalTag: (videoPath: string, tag: string) => void
  tagFilter: string | null
  setTagFilter: (tag: string | null) => void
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
  folderImageIndexMap: Record<string, number>
  setFolderImageIndex: (folder: string, index: number) => void
  folderTagsMap: Record<string, string[]>
  allUsedTags: string[]
  addFolderTag: (folderPath: string, tagName: string) => Promise<void>
  removeFolderTag: (folderPath: string, tagName: string) => Promise<void>
  deleteTagByName: (tagName: string) => Promise<void>
  renameTagByName: (oldName: string, newName: string) => Promise<void>
  scanning: boolean
  triggerScan: () => Promise<void>
  serverScanStatus: ScanStatus | null
}

const MediaContext = createContext<MediaStore | null>(null)

export function MediaProvider({ children }: { children: ReactNode }) {
  const [currentView, setCurrentView] = useState<'home' | 'watch' | 'lightbox'>('home')
  const [currentTab, setCurrentTab] = useState<'videos' | 'images'>('videos')
  const [activeCategory, setActiveCategory] = useState('all')
  const [currentVideo, setCurrentVideo] = useState<VideoItem | null>(null)
  const [currentImage, setCurrentImage] = useState<ImageItem | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [videosTotal, setVideosTotal] = useState(0)
  const [images, setImages] = useState<ImageItem[]>([])
  const [loading, setLoading] = useState(true)
  const [availableTags, setAvailableTags] = useState<TagInfo[]>([])
  const [currentFolder, setCurrentFolderState] = useState('')
  const [shuffled, setShuffled] = useState(true)
  const [shuffleSeed, setShuffleSeed] = useState(Date.now())
  const [shuffleRefreshing, setShuffleRefreshing] = useState(false)
  const [sortMode, setSortModeState] = useState<SortMode>('random')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize, setPageSize] = useState(24)
  const [localTags, setLocalTags] = useState<LocalTagMap>({})
  const [localAllTags, setLocalAllTags] = useState<string[]>([])
  const [tagFilter, setTagFilter] = useState<string | null>(null)
  const [imageFolderView, setImageFolderView] = useState<'folders' | 'images'>('folders')
  const [currentImageFolder, setCurrentImageFolder] = useState('')
  const [searchResults, setSearchResults] = useState<MediaFile[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [imageFoldersData, setImageFoldersData] = useState<ImageFolderInfo[]>([])
  const [imageFoldersLoading, setImageFoldersLoading] = useState(false)
  const [folderImages, setFolderImages] = useState<ImageItem[]>([])
  const [folderImagesLoading, setFolderImagesLoading] = useState(false)
  const [folderImageIndexMap, setFolderImageIndexMap] = useState<Record<string, number>>({})
  const [folderTagsMap, setFolderTagsMap] = useState<Record<string, string[]>>({})
  const [scanning, setScanning] = useState(false)
  const [serverScanStatus, setServerScanStatus] = useState<ScanStatus | null>(null)

  const loadAllTags = useCallback(async () => {
    const tags = await fetchTags()
    setAvailableTags(tags)
  }, [])

  const loadTagsForVideo = useCallback(async (videoPath: string) => {
    const tagNames = await fetchVideoTags(videoPath)
    setVideos(prev => prev.map(v =>
      v.path === videoPath ? { ...v, tags: tagNames } : v
    ))
    setCurrentVideo(prev => {
      if (prev && prev.path === videoPath) {
        return { ...prev, tags: tagNames }
      }
      return prev
    })
  }, [])

  const setCurrentFolder = useCallback((folder: string) => {
    setCurrentFolderState(folder)
  }, [])

  const addLocalTagAction = useCallback((videoPath: string, tag: string) => {
    const updatedTags = addLocalTagToVideo(videoPath, tag)
    setLocalTags(prev => ({ ...prev, [videoPath]: updatedTags }))
    setLocalAllTags(getAllUniqueTags())
    setVideos(prev => prev.map(v =>
      v.path === videoPath ? { ...v, tags: [...new Set([...v.tags, tag])] } : v
    ))
    setCurrentVideo(prev => {
      if (prev && prev.path === videoPath) {
        return { ...prev, tags: [...new Set([...prev.tags, tag])] }
      }
      return prev
    })
    ;(async () => {
      try {
        await apiAddTagToVideo(videoPath, tag)
      } catch (e) {
        console.error('Failed to sync tag to database:', e)
      }
    })()
  }, [])

  const removeLocalTagAction = useCallback((videoPath: string, tag: string) => {
    const updatedTags = removeLocalTagFromVideo(videoPath, tag)
    setLocalTags(prev => ({ ...prev, [videoPath]: updatedTags }))
    setLocalAllTags(getAllUniqueTags())
    setVideos(prev => prev.map(v =>
      v.path === videoPath ? { ...v, tags: v.tags.filter(t => t !== tag) } : v
    ))
    setCurrentVideo(prev => {
      if (prev && prev.path === videoPath) {
        return { ...prev, tags: prev.tags.filter(t => t !== tag) }
      }
      return prev
    })
    ;(async () => {
      try {
        await apiRemoveTagFromVideo(videoPath, tag)
      } catch (e) {
        console.error('Failed to sync tag removal to database:', e)
      }
    })()
  }, [])

  const deleteTagByNameAction = useCallback(async (tagName: string) => {
    // Remove from localStorage
    removeTagFromAll(tagName)
    setLocalAllTags(getAllUniqueTags())
    // Remove from DB (globally, across videos and folders)
    try {
      await apiDeleteTagByName(tagName)
      setAvailableTags(prev => prev.filter(t => t.name !== tagName))
    } catch (e) {
      console.error('Failed to delete tag from database:', e)
    }
    // Update state
    setVideos(prev => prev.map(v => ({
      ...v,
      tags: v.tags.filter(t => t !== tagName)
    })))
    setCurrentVideo(prev => {
      if (prev) {
        return { ...prev, tags: prev.tags.filter(t => t !== tagName) }
      }
      return prev
    })
    setFolderTagsMap(prev => {
      const next: Record<string, string[]> = {}
      for (const [path, tags] of Object.entries(prev)) {
        const filtered = tags.filter(t => t !== tagName)
        if (filtered.length > 0) next[path] = filtered
      }
      return next
    })
    setImageFoldersData(prev => prev.map(f => ({
      ...f,
      tags: f.tags.filter(t => t !== tagName)
    })))
  }, [])

  const renameTagByNameAction = useCallback(async (oldName: string, newName: string) => {
    if (oldName === newName) return
    // Rename in localStorage
    renameTagForAll(oldName, newName)
    setLocalAllTags(getAllUniqueTags())
    // Rename in DB (精确改名，不影响 "oldName-xxx" 子标签)
    try {
      await apiRenameTagByName(oldName, newName)
      await loadAllTags()
    } catch (e) {
      console.error('Failed to rename tag in database:', e)
    }
    // Update state
    setVideos(prev => prev.map(v => ({
      ...v,
      tags: v.tags.map(t => t === oldName ? newName : t)
    })))
    setCurrentVideo(prev => {
      if (prev) {
        return { ...prev, tags: prev.tags.map(t => t === oldName ? newName : t) }
      }
      return prev
    })
    setFolderTagsMap(prev => {
      const next: Record<string, string[]> = {}
      for (const [path, tags] of Object.entries(prev)) {
        next[path] = tags.map(t => t === oldName ? newName : t)
      }
      return next
    })
    setImageFoldersData(prev => prev.map(f => ({
      ...f,
      tags: f.tags.map(t => t === oldName ? newName : t)
    })))
  }, [loadAllTags])

  const triggerScan = useCallback(async () => {
    setScanning(true)
    try {
      await scanFiles()
      // Reload data after scan completes - use DB query (fast) instead of disk scan
      // The server's /api/scan already synced disk -> DB, so just re-read from DB
      const videoRes = await fetchVideosDb()
      const allVideos: VideoItem[] = (videoRes.files || []).map((file, index) =>
        mapFileToVideoItem(file, index)
      )
      setVideosTotal(videoRes.total || allVideos.length)
      // 再从数据库获取图片
      const imageRes = await fetchImages()
      const allImages: ImageItem[] = (imageRes.files || []).map((file, index) =>
        mapFileToImageItem(file, index)
      )
      // 刷新图片目录列表（自带 tags）
      const folders = await fetchImageFolders()
      setImageFoldersData(folders)
      const savedLocalTags = loadLocalTags()
      const mergedVideos = allVideos.map(v => {
        const localVideoTags = savedLocalTags[v.path] || []
        return { ...v, tags: [...new Set([...v.tags, ...localVideoTags])] }
      })
      setVideos(mergedVideos)
      setImages(allImages)
      const tags = await fetchTags()
      setAvailableTags(tags)
      setLocalTags(savedLocalTags)
      setLocalAllTags(getAllUniqueTags())
    } catch (e) {
      console.error('Scan failed:', e)
    } finally {
      setScanning(false)
    }
  }, [])

  // 智能推荐函数：同目录、同标签、相似名称
  const getRecommendations = useCallback((video: VideoItem): VideoItem[] => {
    if (!video) return []

    const currentVideos = videos.filter(v => v.id !== video.id)
    if (currentVideos.length === 0) return []

    // 获取视频所在目录
    const getDir = (path: string): string => {
      const parts = path.replace(/\\/g, '/').split('/')
      parts.pop() // 移除文件名
      return parts.join('/')
    }
    const currentDir = getDir(video.path)

    // 计算两个标题的相似度（简单算法：共同字符数）
    const similarity = (a: string, b: string): number => {
      const aLower = a.toLowerCase()
      const bLower = b.toLowerCase()
      let common = 0
      for (const char of aLower) {
        if (bLower.includes(char)) common++
      }
      return common / Math.max(aLower.length, bLower.length)
    }

    // 为每个视频计算推荐分数
    const scored = currentVideos.map(v => {
      let score = 0
      const vDir = getDir(v.path)

      // 同一目录：+40分
      if (vDir === currentDir) score += 40

      // 相同标签：每个标签 +15分
      const commonTags = v.tags.filter(t => video.tags.includes(t))
      score += commonTags.length * 15

      // 相似名称：相似度 * 30分
      score += similarity(video.title, v.title) * 30

      return { video: v, score }
    })

    // 按分数排序，取前10个
    return scored
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map(s => s.video)
  }, [videos])

  const [mediaLoaded, setMediaLoaded] = useState(false)
  const [imagesLoaded, setImagesLoaded] = useState(false)

  const loadImagesLazy = useCallback(async () => {
    if (imagesLoaded) return
    setImagesLoaded(true)
    try {
      const imageRes = await fetchImages()
      const allImages: ImageItem[] = (imageRes.files || []).map((file, index) =>
        mapFileToImageItem(file, index)
      )
      setImages(allImages)
    } catch (error) {
      console.error('Failed to load images:', error)
    }
  }, [imagesLoaded])

  useEffect(() => {
    if (mediaLoaded) return
    async function loadMedia() {
      setLoading(true)
      try {
        // First, check if server is still scanning on startup
        // Poll scan status and wait for it to complete before querying DB
        try {
          let status = await fetchScanStatus()
          if (status.running) {
            console.log('[MediaContext] Server is scanning, waiting for completion...')
            setServerScanStatus(status)
            // Poll every 2 seconds until scan completes
            while (status.running) {
              await new Promise(r => setTimeout(r, 2000))
              status = await fetchScanStatus()
              setServerScanStatus({ ...status })
            }
            console.log('[MediaContext] Server scan completed, loading videos from DB')
            // Small extra wait for DB writes to flush
            await new Promise(r => setTimeout(r, 500))
          }
        } catch (e) {
          console.warn('[MediaContext] Scan status check failed, proceeding directly:', e)
        }
        setServerScanStatus(null)

        // 全量加载视频列表（元数据 JSON 很小，缩略图走 <img> 逐张懒加载）
        // Images are loaded lazily when user switches to Images tab
        const videoRes = await fetchVideosDb()
        const allVideos: VideoItem[] = (videoRes.files || []).map((file, index) =>
          mapFileToVideoItem(file, index)
        )
        setVideosTotal(videoRes.total || 0)

        setVideos(allVideos)
        setMediaLoaded(true)

        // Load tags for the first batch of videos (列表项自带 tags，只需合并 localStorage 副本)
        const tags = await fetchTags()
        setAvailableTags(tags)
        const savedLocalTags = loadLocalTags()
        setLocalTags(savedLocalTags)
        setLocalAllTags(getAllUniqueTags())
        const mergedVideos = allVideos.map(v => {
          const localVideoTags = savedLocalTags[v.path] || []
          return { ...v, tags: [...new Set([...v.tags, ...localVideoTags])] }
        })
        setVideos(mergedVideos)
      } catch (error) {
        console.error('Failed to load media:', error)
      } finally {
        setLoading(false)
      }
    }
    loadMedia()
  }, [loadAllTags])

  // Backend search: whenever searchQuery changes, call the search API
  useEffect(() => {
    const q = searchQuery.trim()
    if (!q) {
      setSearchResults(null)
      setSearching(false)
      return
    }
    // 图片模式下搜索框只在前端过滤目录，不请求后端文件搜索
    if (currentTab === 'images') {
      setSearchResults(null)
      setSearching(false)
      return
    }
    setSearching(true)
    const timer = setTimeout(async () => {
      const files = await searchMediaFiles(q)
      setSearchResults(files)
      setSearching(false)
    }, 300) // 300ms debounce
    return () => clearTimeout(timer)
  }, [searchQuery, currentTab])

  // Load image folder list from backend API (full database query)
  const imageFoldersLoadedRef = useRef(false)
  useEffect(() => {
    if (imageFoldersLoadedRef.current) return
    imageFoldersLoadedRef.current = true
    setImageFoldersLoading(true)
    fetchImageFolders().then(folders => {
      setImageFoldersData(folders)
      setImageFoldersLoading(false)
    }).catch(() => setImageFoldersLoading(false))
  }, [])

  // Folder tags come from the folder list items themselves
  useEffect(() => {
    if (imageFoldersData.length > 0) {
      setFolderTagsMap(buildFolderTagsMap(imageFoldersData))
    }
  }, [imageFoldersData])

  // Load images from backend when entering an image folder
  useEffect(() => {
    if (!currentImageFolder) {
      setFolderImages([])
      return
    }
    setFolderImages([]) // Clear old images immediately
    setFolderImagesLoading(true)
    fetchImagesByFolder(currentImageFolder).then(files => {
      // 按文件名排序
      files.sort((a, b) => {
        const nameA = a.path.replace(/\\/g, '/').split('/').pop() || ''
        const nameB = b.path.replace(/\\/g, '/').split('/').pop() || ''
        return nameA.localeCompare(nameB)
      })
      setFolderImages(files.map((f, i) => mapFileToImageItem(f, i)))
      setFolderImagesLoading(false)
    }).catch(() => setFolderImagesLoading(false))
  }, [currentImageFolder])

  const setTab = useCallback((t: 'videos' | 'images') => {
    setCurrentTab(t)
    setActiveCategory('all')
    setCurrentFolderState('')
    setImageFolderView('folders')
    setCurrentImageFolder('')
    if (t === 'images') {
      // Lazy load images when user first switches to Images tab
      loadImagesLazy()
    }
  }, [loadImagesLazy])

  const setCategory = useCallback((c: string) => {
    setActiveCategory(c)
    if (c === 'all') {
      setCurrentFolderState('')
    } else {
      setCurrentFolderState(c + '/')
    }
  }, [])

  const selectVideo = useCallback(async (v: VideoItem) => {
    setCurrentVideo(v)
    setCurrentView('watch')
    setIsPlaying(false)
    setCurrentTime(0)
    await loadTagsForVideo(v.path)
  }, [loadTagsForVideo])

  const selectImage = useCallback((img: ImageItem) => {
    setCurrentImage(img)
    setCurrentView('lightbox')
  }, [])

  const setSearch = useCallback((q: string) => {
    setSearchQuery(q)
  }, [])

  const goHome = useCallback(() => {
    setCurrentView('home')
    setCurrentVideo(null)
    setCurrentImage(null)
    setIsPlaying(false)
    setCurrentTime(0)
  }, [])

  const togglePlay = useCallback(() => {
    setIsPlaying(prev => !prev)
  }, [])

  const seekTo = useCallback((t: number) => {
    setCurrentTime(t)
  }, [])

  const setView = useCallback((v: 'home' | 'watch' | 'lightbox') => {
    setCurrentView(v)
  }, [])

  const updateCurrentVideo = useCallback((updates: Partial<VideoItem>) => {
    setCurrentVideo(prev => prev ? { ...prev, ...updates } : null)
  }, [])

  const updateVideoMetadata = useCallback((videoPath: string, updates: Partial<VideoItem>) => {
    setVideos(prev => prev.map(v =>
      v.path === videoPath ? { ...v, ...updates } : v
    ))
    setCurrentVideo(prev => {
      if (prev && prev.path === videoPath) {
        return { ...prev, ...updates }
      }
      return prev
    })
  }, [])

  const deleteVideo = useCallback(async (videoPath: string) => {
    const ok = await deleteFileOrFolder(videoPath, false)
    if (!ok) return
    setVideos(prev => prev.filter(v => v.path !== videoPath))
    setVideosTotal(prev => Math.max(0, prev - 1))
    setCurrentVideo(prev => (prev && prev.path === videoPath ? null : prev))
  }, [])

  const shuffleVideos = useCallback(() => {
    setShuffled(prev => !prev)
    setShuffleSeed(Date.now())
  }, [])

  // 重新洗牌当前视频列表（随机排序模式下换一批随机顺序）
  const shuffleRefresh = useCallback(async (_count?: number) => {
    setShuffleRefreshing(true)
    setSortModeState('random')
    setShuffled(true)
    setShuffleSeed(Date.now())
    // 短暂延迟让按钮有反馈
    await new Promise(r => setTimeout(r, 400))
    setShuffleRefreshing(false)
  }, [])

  const setImageFolder = useCallback((folder: string) => {
    setCurrentImageFolder(folder)
    setImageFolderView('images')
  }, [])

  const backToImageFolders = useCallback(() => {
    setCurrentImageFolder('')
    setImageFolderView('folders')
  }, [])

  // Compute unique image folders from backend API data
  const allImageFolders = useMemo(() => {
    return imageFoldersData.map(f => f.path).sort((a, b) => a.localeCompare(b, 'zh'))
  }, [imageFoldersData])

  const switchToImageFolder = useCallback((direction: 1 | -1) => {
    if (allImageFolders.length === 0) return
    const currentIdx = allImageFolders.indexOf(currentImageFolder)
    if (currentIdx < 0) return
    const nextIdx = (currentIdx + direction + allImageFolders.length) % allImageFolders.length
    const nextFolder = allImageFolders[nextIdx]
    setCurrentImageFolder(nextFolder)
    setImageFolderView('images')
  }, [allImageFolders, currentImageFolder])

  const setFolderImageIndex = useCallback((folder: string, index: number) => {
    setFolderImageIndexMap(prev => ({ ...prev, [folder]: index }))
  }, [])

  const addFolderTag = useCallback(async (folderPath: string, tagName: string) => {
    const ok = await addTagToImageFolder(folderPath, tagName)
    if (!ok) return
    const updatedTags = await fetchImageFolderTags(folderPath)
    setFolderTagsMap(prev => ({ ...prev, [folderPath]: updatedTags }))
    setImageFoldersData(prev => prev.map(f =>
      f.path === folderPath ? { ...f, tags: updatedTags } : f
    ))
  }, [])

  const removeFolderTag = useCallback(async (folderPath: string, tagName: string) => {
    const ok = await removeTagFromImageFolder(folderPath, tagName)
    if (!ok) return
    const updatedTags = await fetchImageFolderTags(folderPath)
    setFolderTagsMap(prev => ({ ...prev, [folderPath]: updatedTags }))
    setImageFoldersData(prev => prev.map(f =>
      f.path === folderPath ? { ...f, tags: updatedTags } : f
    ))
  }, [])

  const setSortMode = useCallback((mode: SortMode) => {
    if (mode === 'random') {
      setShuffleSeed(Date.now())
      setShuffled(true)
    } else {
      setShuffled(false)
    }
    setSortModeState(mode)
    setCurrentPage(1)
  }, [])

  const filteredVideos = useMemo(() => {
    // When backend search results are available, use them instead of full videos array
    const sourceVideos = searchResults !== null
      ? searchResults
          .filter(f => f.path.match(/\.(mp4|avi|mov|mkv|flv|wmv|webm)$/i))
          .map((f, i) => mapFileToVideoItem(f, i))
      : videos
    let items = sourceVideos
    if (currentFolder) {
      items = items.filter(v => {
        const pathParts = v.path.replace(/\\/g, '/').split('/')
        return pathParts.includes(currentFolder)
      })
    }
    if (searchQuery) {
      const tagMatch = searchQuery.match(/^tag:(\S+)/i)
      if (tagMatch) {
        const tagFilter = tagMatch[1].toLowerCase()
        items = items.filter(v => v.tags.some(t => t.toLowerCase().includes(tagFilter)))
      } else {
        const q = searchQuery.toLowerCase()
        items = items.filter(v =>
          v.title.toLowerCase().includes(q) ||
          v.channel.toLowerCase().includes(q) ||
          v.path.toLowerCase().includes(q)
        )
      }
    }
    if (tagFilter) {
      // 层级前缀匹配：选中 "动作电影" 同时命中 "动作电影-成龙"
      items = items.filter(v => v.tags.some(t => t === tagFilter || t.startsWith(tagFilter + '-')))
    }
    if (sortMode === 'random' && shuffled) {
      // 稳定伪随机排序：每个视频的位次由 hash(path + seed) 决定。
      // 分页追加新视频时，已加载视频的相对顺序保持不变（不会像重新洗牌那样"刷新"列表）；
      // 点击洗牌按钮时 shuffleSeed 变化，才会整体重排
      const score = (p: string) => {
        let h = (2166136261 ^ shuffleSeed) >>> 0
        for (let i = 0; i < p.length; i++) {
          h ^= p.charCodeAt(i)
          h = Math.imul(h, 16777619)
        }
        return h >>> 0
      }
      return [...items].sort((a, b) => score(a.path) - score(b.path))
    }
    if (sortMode === 'name') {
      return [...items].sort((a, b) => a.title.localeCompare(b.title, 'zh'))
    }
    if (sortMode === 'size') {
      return [...items].sort((a, b) => b.size - a.size)
    }
    if (sortMode === 'date') {
      return [...items].sort((a, b) => b.mtime - a.mtime)
    }
    return items
  }, [videos, currentFolder, searchQuery, sortMode, shuffled, shuffleSeed, tagFilter, searchResults])

  // 图片目录列表：按标签（层级前缀）与搜索词过滤目录名/路径；进入目录后使用后端返回的目录内图片，不再过滤
  const filteredImageFolders = useMemo(() => {
    let result = imageFoldersData
    if (tagFilter) {
      // 层级前缀匹配：选中 "动作电影" 同时命中 "动作电影-成龙"
      result = result.filter(f => f.tags.some(t => t === tagFilter || t.startsWith(tagFilter + '-')))
    }
    if (searchQuery) {
      const tagMatch = searchQuery.match(/^tag:(\S+)/i)
      if (tagMatch) {
        const tag = tagMatch[1].toLowerCase()
        result = result.filter(f => f.tags.some(t => t.toLowerCase().includes(tag)))
      } else {
        const q = searchQuery.toLowerCase()
        result = result.filter(f =>
          f.name.toLowerCase().includes(q) ||
          f.path.toLowerCase().includes(q)
        )
      }
    }
    return result
  }, [imageFoldersData, searchQuery, tagFilter])

  const filteredImages = useMemo(() => {
    let items
    if (currentImageFolder) {
      // 进入目录后始终使用后端返回的目录内图片，不再按搜索过滤
      items = folderImages
    } else if (searchResults !== null) {
      items = searchResults
        .filter(f => f.path.match(/\.(jpg|jpeg|png|gif|bmp|webp)$/i))
        .map((f, i) => mapFileToImageItem(f, i))
    } else {
      items = images
    }
    // 按文件名排序
    if (currentTab === 'images') {
      items = [...items].sort((a, b) => {
        const nameA = a.path.replace(/\\/g, '/').split('/').pop() || ''
        const nameB = b.path.replace(/\\/g, '/').split('/').pop() || ''
        return nameA.localeCompare(nameB)
      })
    }
    return items
  }, [images, currentImageFolder, searchResults, folderImages, currentTab])

  // Unique tag names actually assigned to folders (not all tags in DB)
  const folderTagNames = useMemo(() => {
    const tagSet = new Set<string>()
    for (const tags of Object.values(folderTagsMap)) {
      for (const t of tags) {
        tagSet.add(t)
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'zh'))
  }, [folderTagsMap])

  // Unified tag list from folder tags, video tags, and local tags
  const allUsedTags = useMemo(() => {
    const tagSet = new Set<string>(folderTagNames)
    for (const v of videos) {
      for (const t of v.tags) {
        tagSet.add(t)
      }
    }
    for (const t of localAllTags) {
      tagSet.add(t)
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'zh'))
  }, [folderTagNames, videos, localAllTags])

  const store: MediaStore = {
    currentView,
    currentTab,
    activeCategory,
    currentVideo,
    currentImage,
    searchQuery,
    searching,
    isPlaying,
    setIsPlaying,
    currentTime,
    videos: filteredVideos,
    videosTotal,
    images: filteredImages,
    loading,
    availableTags,
    currentFolder,
    setView,
    setTab,
    setCategory,
    selectVideo,
    selectImage,
    setSearch,
    goHome,
    togglePlay,
    seekTo,
    setCurrentTime,
    updateCurrentVideo,
    getRecommendations,
    setCurrentFolder,
    updateVideoMetadata,
    deleteVideo,
    shuffled,
    shuffleVideos,
    shuffleRefresh,
    shuffleRefreshing,
    sortMode,
    setSortMode,
    currentPage,
    setCurrentPage,
    pageSize,
    setPageSize,
    localTags,
    localAllTags,
    addLocalTag: addLocalTagAction,
    removeLocalTag: removeLocalTagAction,
    tagFilter,
    setTagFilter,
    imageFolderView,
    currentImageFolder,
    setImageFolder,
    backToImageFolders,
    allImageFolders,
    switchToImageFolder,
    imageFoldersData,
    imageFoldersLoading,
    folderImagesLoading,
    filteredImageFolders,
    folderImageIndexMap,
    setFolderImageIndex,
    folderTagsMap,
    allUsedTags,
    addFolderTag,
    removeFolderTag,
    deleteTagByName: deleteTagByNameAction,
    renameTagByName: renameTagByNameAction,
    scanning,
    serverScanStatus,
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
