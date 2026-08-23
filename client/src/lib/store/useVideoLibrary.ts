// 视频库：加载、过滤排序、洗牌、推荐、删除
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import normalizePath from 'normalize-path'
import { fetchVideosDb, fetchVideoTags, deleteFileOrFolder } from '../../api'
import { mapFileToVideoItem, type VideoItem } from '../mappers'

export type SortMode = 'default' | 'random' | 'name' | 'size' | 'date'

// ============ 模块内专用 ============

// 视频所在目录
function getDir(path: string): string {
  const parts = normalizePath(path).split('/')
  parts.pop()
  return parts.join('/')
}

// 标题相似度：共同字符占比
function titleSimilarity(a: string, b: string): number {
  const aLower = a.toLowerCase()
  const bLower = b.toLowerCase()
  let common = 0
  for (const char of aLower) {
    if (bLower.includes(char)) common++
  }
  return common / Math.max(aLower.length, bLower.length)
}

// ============ Hook ============

interface Options {
  searchQuery: string
  tagFilters: string[]
  setCurrentVideo: React.Dispatch<React.SetStateAction<VideoItem | null>>
}

export function useVideoLibrary({ searchQuery, tagFilters, setCurrentVideo }: Options) {
  const [videos, setVideos] = useState<VideoItem[]>([])
  const [videosTotal, setVideosTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [sortMode, setSortModeState] = useState<SortMode>('random')
  const [shuffleSeed, setShuffleSeed] = useState(() => Date.now())
  const [shuffleRefreshing, setShuffleRefreshing] = useState(false)
  const loadedRef = useRef(false)

  // 全量加载视频列表（元数据 JSON 很小，缩略图走 <img> 逐张懒加载）
  const loadVideos = useCallback(async () => {
    const res = await fetchVideosDb()
    const all = (res.files || []).map(mapFileToVideoItem)
    setVideosTotal(res.total || all.length)
    setVideos(all)
  }, [])

  useEffect(() => {
    if (loadedRef.current) return
    loadedRef.current = true
    setLoading(true)
    loadVideos()
      .catch(e => console.error('Failed to load media:', e))
      .finally(() => setLoading(false))
  }, [loadVideos])

  // 进入播放页时从后端拉该视频的最新标签
  const loadTagsForVideo = useCallback(async (videoPath: string) => {
    const tagNames = await fetchVideoTags(videoPath)
    setVideos(prev => prev.map(v =>
      v.path === videoPath ? { ...v, tags: tagNames } : v
    ))
    setCurrentVideo(prev =>
      prev && prev.path === videoPath ? { ...prev, tags: tagNames } : prev
    )
  }, [setCurrentVideo])

  const updateVideoMetadata = useCallback((videoPath: string, updates: Partial<VideoItem>) => {
    setVideos(prev => prev.map(v =>
      v.path === videoPath ? { ...v, ...updates } : v
    ))
    setCurrentVideo(prev =>
      prev && prev.path === videoPath ? { ...prev, ...updates } : prev
    )
  }, [setCurrentVideo])

  // 批量改写所有视频（含 currentVideo）的标签：标签重命名/删除时用
  const updateAllVideoTags = useCallback((transform: (tags: string[]) => string[]) => {
    setVideos(prev => prev.map(v => ({ ...v, tags: transform(v.tags) })))
    setCurrentVideo(prev => prev ? { ...prev, tags: transform(prev.tags) } : prev)
  }, [setCurrentVideo])

  const deleteVideo = useCallback(async (videoPath: string) => {
    const ok = await deleteFileOrFolder(videoPath, false)
    if (!ok) return
    setVideos(prev => prev.filter(v => v.path !== videoPath))
    setVideosTotal(prev => Math.max(0, prev - 1))
    setCurrentVideo(prev => (prev && prev.path === videoPath ? null : prev))
  }, [setCurrentVideo])

  const setSortMode = useCallback((mode: SortMode) => {
    if (mode === 'random') setShuffleSeed(Date.now())
    setSortModeState(mode)
  }, [])

  // 重新洗牌当前视频列表（随机排序模式下换一批随机顺序）
  const shuffleRefresh = useCallback(async () => {
    setShuffleRefreshing(true)
    setSortModeState('random')
    setShuffleSeed(Date.now())
    // 短暂延迟让按钮有反馈
    await new Promise(r => setTimeout(r, 400))
    setShuffleRefreshing(false)
  }, [])

  // 智能推荐：同目录、同标签、相似名称
  const getRecommendations = useCallback((video: VideoItem): VideoItem[] => {
    if (!video) return []

    const currentVideos = videos.filter(v => v.id !== video.id)
    if (currentVideos.length === 0) return []

    const currentDir = getDir(video.path)

    const scored = currentVideos.map(v => {
      let score = 0
      // 同一目录：+40分
      if (getDir(v.path) === currentDir) score += 40
      // 相同标签：每个标签 +15分
      score += v.tags.filter(t => video.tags.includes(t)).length * 15
      // 相似名称：相似度 * 30分
      score += titleSimilarity(video.title, v.title) * 30
      return { video: v, score }
    })

    return scored
      .filter(s => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map(s => s.video)
  }, [videos])

  // 搜索/筛选/排序全在前端完成（视频已全量加载）
  const filteredVideos = useMemo(() => {
    let items = videos
    if (searchQuery) {
      const tagMatch = searchQuery.match(/^tag:(\S+)/i)
      if (tagMatch) {
        const tagFilter = tagMatch[1].toLowerCase()
        items = items.filter(v => v.tags.some(t => t.toLowerCase().includes(tagFilter)))
      } else {
        const q = searchQuery.toLowerCase()
        items = items.filter(v =>
          v.title.toLowerCase().includes(q) ||
          v.path.toLowerCase().includes(q)
        )
      }
    }
    if (tagFilters.length > 0) {
      // 多选 AND：每个选中标签都要精确命中
      items = items.filter(v => tagFilters.every(tf => v.tags.includes(tf)))
    }
    if (sortMode === 'random') {
      // 稳定伪随机排序：每个视频的位次由 hash(path + seed) 决定。
      // 点击洗牌按钮时 shuffleSeed 变化，整体重排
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
  }, [videos, searchQuery, sortMode, shuffleSeed, tagFilters])

  return {
    videos: filteredVideos, // 对外暴露过滤后的列表
    rawVideos: videos,      // 内部使用：标签统计等需要未过滤的全量
    videosTotal,
    loading,
    sortMode,
    setSortMode,
    shuffleRefresh,
    shuffleRefreshing,
    getRecommendations,
    updateVideoMetadata,
    updateAllVideoTags,
    deleteVideo,
    loadTagsForVideo,
    reload: loadVideos,
  }
}
