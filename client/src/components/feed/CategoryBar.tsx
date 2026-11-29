// 推荐流类别栏：抖音式顶部选项卡（可横向滚动）+ 类别管理入口
import { Heart } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { FAVORITES_CATEGORY_ID } from '../../lib/store/useFeedConfig'

interface CategoryBarProps {
  activeId: string
  onChange: (id: string) => void
  // 收藏数量（不传则不显示角标）：内置「收藏」类别固定渲染，不进入 feedCategories
  favoriteCount?: number
}

export function CategoryBar({ activeId, onChange, favoriteCount }: CategoryBarProps) {
  const { feedCategories } = useMediaStore()
  const favoritesActive = activeId === FAVORITES_CATEGORY_ID

  return (
    <div className="sticky top-14 z-40 bg-[#161823]/90 backdrop-blur-xl">
      <div className="flex items-center gap-1 px-4 md:px-6">
        <div className="flex-1 flex items-center gap-0.5 overflow-x-auto custom-scrollbar-thin min-w-0">
          {/* 内置收藏类别：固定在最左侧，不参与类别管理 */}
          <button
            onClick={() => onChange(FAVORITES_CATEGORY_ID)}
            title="只看收藏的视频"
            className={`relative shrink-0 flex items-center gap-1 px-3 py-2.5 text-sm transition-colors ${
              favoritesActive
                ? 'text-white font-medium'
                : 'text-white/45 hover:text-white/75'
            }`}
          >
            <Heart className="w-4 h-4" fill={favoritesActive ? 'currentColor' : 'none'} />
            收藏
            {!!favoriteCount && (
              <span className="text-[10px] text-white/35 tabular-nums">{favoriteCount}</span>
            )}
            {favoritesActive && (
              <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-red-500" />
            )}
          </button>
          <span className="w-px h-4 bg-white/10 shrink-0 mx-1" />
          {feedCategories.map(cat => (
            <button
              key={cat.id}
              onClick={() => onChange(cat.id)}
              className={`relative shrink-0 px-3 py-2.5 text-sm transition-colors ${
                activeId === cat.id
                  ? 'text-white font-medium'
                  : 'text-white/45 hover:text-white/75'
              }`}
            >
              {cat.name}
              {activeId === cat.id && (
                <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-red-500" />
              )}
            </button>
          ))}
        </div>

      </div>
    </div>
  )
}
