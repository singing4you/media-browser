// 图片库：文件夹列表、目录内图片、目录切换与过滤
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import normalizePath from 'normalize-path'
import { fetchImageFolders, fetchImagesByFolder, setImageFoldersFavorite } from '../../api'
import type { ImageFolderInfo } from '../../api/types'
import { mapFileToImageItem, type ImageItem } from '../mappers'
import { normalizeSearchQuery } from '../media-utils'

// ============ 模块内专用 ============

// 文件夹列表项的 tags 字段 → folderTagsMap
function buildFolderTagsMap(folders: ImageFolderInfo[]): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  for (const f of folders) {
    if (f.tags && f.tags.length > 0) map[f.path] = f.tags
  }
  return map
}

// 按文件名排序
function byFileName(a: { path: string }, b: { path: string }): number {
  const nameA = normalizePath(a.path).split('/').pop() || ''
  const nameB = normalizePath(b.path).split('/').pop() || ''
  return nameA.localeCompare(nameB)
}

// ============ Hook ============

interface Options {
  searchQuery: string
  tagFilters: string[]
}

export function useImageLibrary({ searchQuery, tagFilters }: Options) {
  const [imageFoldersData, setImageFoldersData] = useState<ImageFolderInfo[]>([])
  const [imageFoldersLoading, setImageFoldersLoading] = useState(false)
  const [imageFolderView, setImageFolderView] = useState<'folders' | 'images'>('folders')
  const [currentImageFolder, setCurrentImageFolder] = useState('')
  const [folderImages, setFolderImages] = useState<ImageItem[]>([])
  const [folderImagesLoading, setFolderImagesLoading] = useState(false)
  const [folderImageIndexMap, setFolderImageIndexMap] = useState<Record<string, number>>({})
  const [minImageCountFilter, setMinImageCountFilter] = useState(5)
  const loadedRef = useRef(false)

  // 图片文件夹列表（后端数据库全量查询，列表项自带 tags）
  const loadFolders = useCallback(async () => {
    setImageFoldersLoading(true)
    try {
      setImageFoldersData(await fetchImageFolders())
    } finally {
      setImageFoldersLoading(false)
    }
  }, [])

  useEffect(() => {
    if (loadedRef.current) return
    loadedRef.current = true
    loadFolders().catch(e => console.error('Failed to load image folders:', e))
  }, [loadFolders])

  // 文件夹标签派生自 imageFoldersData（唯一数据源，由 useTags 维护）
  const folderTagsMap = useMemo(() => buildFolderTagsMap(imageFoldersData), [imageFoldersData])

  // 进入目录时加载目录内图片（按文件名排序）；平铺全量视图已移除
  useEffect(() => {
    if (!currentImageFolder) {
      setFolderImages([])
      return
    }
    setFolderImages([]) // Clear old images immediately
    setFolderImagesLoading(true)
    fetchImagesByFolder(currentImageFolder).then(files => {
      setFolderImages(files.sort(byFileName).map((f, i) => mapFileToImageItem(f, i)))
      setFolderImagesLoading(false)
    }).catch(() => setFolderImagesLoading(false))
  }, [currentImageFolder])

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
    setCurrentImageFolder(allImageFolders[nextIdx])
    setImageFolderView('images')
  }, [allImageFolders, currentImageFolder])

  const setFolderImageIndex = useCallback((folder: string, index: number) => {
    setFolderImageIndexMap(prev => ({ ...prev, [folder]: index }))
  }, [])

  // 收藏（图片文件夹，单个 / 批量）：成功才写回 store；favoritedAt 用本地时间近似（服务端记录真实值）
  const setFolderFavorites = useCallback(async (paths: string[], favorite: boolean) => {
    const unique = [...new Set(paths)]
    if (unique.length === 0) return false
    const ok = await setImageFoldersFavorite(unique, favorite)
    if (!ok) return false
    const target = new Set(unique)
    const favoritedAt = favorite ? Math.floor(Date.now() / 1000) : 0
    setImageFoldersData(prev => prev.map(f =>
      target.has(f.path) ? { ...f, isFavorite: favorite, favoritedAt } : f
    ))
    return true
  }, [])

  // 图片目录列表：按最少图片数 / 标签 / 搜索词过滤；进入目录后使用后端返回的目录内图片，不再过滤
  const filteredImageFolders = useMemo(() => {
    let result = imageFoldersData
    if (minImageCountFilter > 0) {
      result = result.filter(f => f.count >= minImageCountFilter)
    }
    if (tagFilters.length > 0) {
      // 多选 AND：每个选中标签都要精确命中
      result = result.filter(f => tagFilters.every(tf => f.tags.includes(tf)))
    }
    if (searchQuery) {
      const q = normalizeSearchQuery(searchQuery)
      const tagMatch = q.match(/^tag:(\S+)/i)
      if (tagMatch) {
        const tag = tagMatch[1]
        result = result.filter(f => f.tags.some(t => t.toLowerCase().includes(tag)))
      } else if (q) {
        result = result.filter(f =>
          f.name.toLowerCase().includes(q) ||
          f.path.toLowerCase().includes(q) ||
          f.tags.some(t => t.toLowerCase().includes(q))
        )
      }
    }
    return result
  }, [imageFoldersData, searchQuery, tagFilters, minImageCountFilter])

  return {
    images: folderImages, // 加载时已按文件名排序
    imageFolderView,
    currentImageFolder,
    setImageFolder,
    backToImageFolders,
    allImageFolders,
    switchToImageFolder,
    imageFoldersData,
    setImageFoldersData,
    imageFoldersLoading,
    folderImagesLoading,
    filteredImageFolders,
    minImageCountFilter,
    setMinImageCountFilter,
    folderImageIndexMap,
    setFolderImageIndex,
    setFolderFavorites,
    folderTagsMap,
    reloadFolders: loadFolders,
  }
}
