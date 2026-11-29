// 推荐流（抖音式）界面配置：界面模式 + 类别栏。
// 属于 UI 偏好，持久化到 localStorage（不入库；标签本身仍以 DB 为准）
import { useState, useCallback, useMemo } from 'react'

export type ViewMode = 'classic' | 'feed'

export interface FeedCategory {
  id: string
  name: string
  tags: string[] // 为空 = 展示全部视频；非空 = 命中任一标签即展示
}

const VIEW_MODE_KEY = 'mediatube.viewMode'
const CATEGORIES_KEY = 'mediatube.feedCategories'
const AUTO_DECODE_KEY = 'mediatube.feedAutoDecode'

// 推荐流内置「收藏」类别 id：由 CategoryBar 固定渲染，不进入 feedCategories（自然不落 localStorage、不可删改）
export const FAVORITES_CATEGORY_ID = 'favorites'

// 默认类别：推荐 + 已用视频标签（取前 10 个）
function defaultCategories(tagNames: string[]): FeedCategory[] {
  return [
    { id: 'all', name: '推荐', tags: [] },
    ...tagNames.slice(0, 10).map(t => ({ id: `tag-${t}`, name: t, tags: [t] })),
  ]
}

// 默认界面：未显式保存过偏好时用「推荐流（抖音版）」——它是当前维护的主界面；
// 经典界面仍可在设置里切回，但只做兼容维护（新功能只在推荐流里加）
function loadViewMode(): ViewMode {
  try {
    return localStorage.getItem(VIEW_MODE_KEY) === 'classic' ? 'classic' : 'feed'
  } catch {
    return 'feed'
  }
}

// 自动播放/解码开关：默认开启；只有明确存过 '0' 才关闭
function loadAutoDecode(): boolean {
  try {
    return localStorage.getItem(AUTO_DECODE_KEY) !== '0'
  } catch {
    return true
  }
}

// 读取已保存的类别配置；未保存 / 数据损坏时返回 null（由调用方生成默认）
function loadCategories(): FeedCategory[] | null {
  try {
    const raw = localStorage.getItem(CATEGORIES_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const valid = parsed
      .filter(c => c && typeof c.id === 'string' && typeof c.name === 'string')
      .map(c => ({
        id: c.id as string,
        name: c.name as string,
        tags: Array.isArray(c.tags) ? c.tags.filter((t: unknown) => t != null).map(String) : [],
      }))
    return valid.length > 0 ? valid : null
  } catch {
    return null
  }
}

export function useFeedConfig(defaultTagNames: string[]) {
  const [viewMode, setViewModeState] = useState<ViewMode>(loadViewMode)
  const [categories, setCategories] = useState<FeedCategory[] | null>(loadCategories)
  const [feedAutoDecode, setFeedAutoDecodeState] = useState<boolean>(loadAutoDecode)

  const setViewMode = useCallback((mode: ViewMode) => {
    setViewModeState(mode)
    try {
      localStorage.setItem(VIEW_MODE_KEY, mode)
    } catch { /* 隐私模式等场景下忽略 */ }
  }, [])

  const setFeedAutoDecode = useCallback((on: boolean) => {
    setFeedAutoDecodeState(on)
    try {
      localStorage.setItem(AUTO_DECODE_KEY, on ? '1' : '0')
    } catch { /* ignore */ }
  }, [])

  // 未保存过配置时按需生成默认；用户一旦编辑即落盘
  const feedCategories = useMemo(
    () => categories ?? defaultCategories(defaultTagNames),
    [categories, defaultTagNames],
  )

  const updateFeedCategories = useCallback((next: FeedCategory[]) => {
    setCategories(next)
    try {
      localStorage.setItem(CATEGORIES_KEY, JSON.stringify(next))
    } catch { /* ignore */ }
  }, [])

  return { viewMode, setViewMode, feedCategories, updateFeedCategories, feedAutoDecode, setFeedAutoDecode }
}
