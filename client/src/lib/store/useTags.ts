// 标签：候选列表、增删改。DB 是唯一数据源（视频 ↔ video_files，图片 ↔ image_folders）
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  fetchTags,
  renameTagByName as apiRenameTagByName,
  deleteTagByName as apiDeleteTagByName,
  addTagToVideo,
  removeTagFromVideo,
  addVideoTagsBatch,
  addImageFolderTagsBatch,
  fetchImageFolderTags,
  addTagToImageFolder,
  removeTagFromImageFolder,
} from '../../api'
import type { TagInfo, TagType, ImageFolderInfo, BatchTagAssignment } from '../../api/types'
import type { VideoItem } from '../mappers'
import type { MediaTab } from '../MediaContext'

interface Options {
  currentTab: MediaTab
  videos: VideoItem[] // 未过滤的全量视频（统计已用标签）
  updateVideoMetadata: (videoPath: string, updates: Partial<VideoItem>) => void
  applyVideoTags: (assignments: BatchTagAssignment[]) => void
  updateAllVideoTags: (transform: (tags: string[]) => string[]) => void
  setImageFoldersData: React.Dispatch<React.SetStateAction<ImageFolderInfo[]>>
  folderTagsMap: Record<string, string[]>
  setTagFilters: React.Dispatch<React.SetStateAction<string[]>>
}

export function useTags({
  currentTab,
  videos,
  updateVideoMetadata,
  applyVideoTags,
  updateAllVideoTags,
  setImageFoldersData,
  folderTagsMap,
  setTagFilters,
}: Options) {
  const [availableTags, setAvailableTags] = useState<TagInfo[]>([])

  // 标签按媒体类型拆分：图片 tab 只加载文件夹标签，其余 tab（含 JAV）按视频标签处理
  const currentTagType: TagType = currentTab === 'images' ? 'image' : 'video'

  const loadAllTags = useCallback(async () => {
    setAvailableTags(await fetchTags(currentTagType))
  }, [currentTagType])

  // 切 tab 时刷新标签候选列表（loadAllTags 随 currentTagType 改变 identity）
  useEffect(() => {
    loadAllTags()
  }, [loadAllTags])

  // videos 的最新引用，供乐观更新时读取当前标签（避免把 videos 放进 useCallback 依赖）
  const videosRef = useRef(videos)
  useEffect(() => {
    videosRef.current = videos
  }, [videos])

  // 乐观更新：先改 UI 再同步 DB，失败只记日志（标签会在下次加载时以 DB 为准）
  const addVideoTag = useCallback(async (videoPath: string, tag: string) => {
    const cur = videosRef.current.find(v => v.path === videoPath)
    updateVideoMetadata(videoPath, { tags: [...new Set([...(cur?.tags || []), tag])] })
    const ok = await addTagToVideo(videoPath, tag)
    if (!ok) console.error(`Failed to sync tag "${tag}" to database`)
  }, [updateVideoMetadata])

  const removeVideoTag = useCallback(async (videoPath: string, tag: string) => {
    const cur = videosRef.current.find(v => v.path === videoPath)
    updateVideoMetadata(videoPath, { tags: (cur?.tags || []).filter(t => t !== tag) })
    const ok = await removeTagFromVideo(videoPath, tag)
    if (!ok) console.error(`Failed to sync tag removal "${tag}" to database`)
  }, [updateVideoMetadata])

  // 批量追加标签（批量加标签 / AI 自动打标签共用）：成功才写回 store，并刷新候选标签列表
  const addTagsToVideos = useCallback(async (assignments: BatchTagAssignment[]) => {
    if (assignments.length === 0) return false
    const ok = await addVideoTagsBatch(assignments)
    if (!ok) return false
    applyVideoTags(assignments)
    await loadAllTags()
    return true
  }, [applyVideoTags, loadAllTags])

  const addFolderTag = useCallback(async (folderPath: string, tagName: string) => {
    const ok = await addTagToImageFolder(folderPath, tagName)
    if (!ok) return
    const updatedTags = await fetchImageFolderTags(folderPath)
    setImageFoldersData(prev => prev.map(f =>
      f.path === folderPath ? { ...f, tags: updatedTags } : f
    ))
  }, [setImageFoldersData])

  // 批量给图片文件夹追加标签（图库批量加标签 / AI 自动打标签共用）：
  // 成功才写回 store 并刷新候选标签；文件夹标签与视频标签互相独立
  const addTagsToFolders = useCallback(async (assignments: BatchTagAssignment[]) => {
    if (assignments.length === 0) return false
    const ok = await addImageFolderTagsBatch(assignments)
    if (!ok) return false
    const tagMap = new Map(assignments.map(a => [a.path, a.tags]))
    setImageFoldersData(prev => prev.map(f => {
      const added = tagMap.get(f.path)
      return added && added.length > 0 ? { ...f, tags: [...new Set([...f.tags, ...added])] } : f
    }))
    await loadAllTags()
    return true
  }, [setImageFoldersData, loadAllTags])

  const removeFolderTag = useCallback(async (folderPath: string, tagName: string) => {
    const ok = await removeTagFromImageFolder(folderPath, tagName)
    if (!ok) return
    const updatedTags = await fetchImageFolderTags(folderPath)
    setImageFoldersData(prev => prev.map(f =>
      f.path === folderPath ? { ...f, tags: updatedTags } : f
    ))
  }, [setImageFoldersData])

  // 只删除当前 tab 对应类型下的标签
  const deleteTagByName = useCallback(async (tagName: string) => {
    try {
      await apiDeleteTagByName(tagName, currentTagType)
      setAvailableTags(prev => prev.filter(t => t.name !== tagName))
    } catch (e) {
      console.error('Failed to delete tag from database:', e)
    }
    if (currentTagType === 'video') {
      updateAllVideoTags(tags => tags.filter(t => t !== tagName))
    } else {
      setImageFoldersData(prev => prev.map(f => ({
        ...f,
        tags: f.tags.filter(t => t !== tagName)
      })))
    }
    // 被删除的标签若正在过滤，一并清掉
    setTagFilters(prev => prev.filter(t => t !== tagName))
  }, [currentTagType, updateAllVideoTags, setImageFoldersData, setTagFilters])

  const renameTagByName = useCallback(async (oldName: string, newName: string) => {
    if (oldName === newName) return
    try {
      await apiRenameTagByName(oldName, newName, currentTagType)
      await loadAllTags()
    } catch (e) {
      console.error('Failed to rename tag in database:', e)
    }
    const rename = (tags: string[]) => [...new Set(tags.map(t => t === oldName ? newName : t))]
    if (currentTagType === 'video') {
      updateAllVideoTags(rename)
    } else {
      // 文件夹标签同样去重：A→B 时该文件夹可能同时有 A/B，避免 store 出现重复标签
      setImageFoldersData(prev => prev.map(f => ({ ...f, tags: rename(f.tags) })))
    }
  }, [currentTagType, loadAllTags, updateAllVideoTags, setImageFoldersData])

  // 文件夹实际在用的标签（不是 DB 里的全部标签）
  const folderTagNames = useMemo(() => {
    const tagSet = new Set<string>()
    for (const tags of Object.values(folderTagsMap)) {
      for (const t of tags) tagSet.add(t)
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'zh'))
  }, [folderTagsMap])

  // 标签 chips 按 tab 拆分：视频 tab = 视频标签；图片 tab = 文件夹标签
  const allUsedTags = useMemo(() => {
    if (currentTab === 'images') return folderTagNames
    const tagSet = new Set<string>()
    for (const v of videos) {
      for (const t of v.tags) tagSet.add(t)
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'zh'))
  }, [currentTab, folderTagNames, videos])

  return {
    availableTags,
    allUsedTags,
    addVideoTag,
    addTagsToVideos,
    removeVideoTag,
    addFolderTag,
    addTagsToFolders,
    removeFolderTag,
    deleteTagByName,
    renameTagByName,
    loadAllTags,
  }
}
