// 推荐流头部：logo + 视频/图片 Tab 切换 + 居中搜索 + 操作按钮（洗牌 / 筛选 / 设置）
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, Play, RefreshCw, SlidersHorizontal, Tags } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { Spinner } from '../home/Spinner'
import { TabSwitch } from '../home/TabSwitch'
import { SettingsDialog } from '../settings/SettingsDialog'
import { TagFilterDropdown } from './TagFilterDropdown'

export function FeedHeader({
  tagFilters,
  lockedTags,
  disabledTags,
  onTagFiltersChange,
}: {
  tagFilters: string[]
  lockedTags: string[]
  disabledTags: Set<string>
  onTagFiltersChange: (next: string[]) => void
}) {
  const { currentTab, searchQuery, setSearch, shuffleRefreshing, shuffleRefresh, allUsedTags, settingsOpen, setSettingsOpen, setTagManagerOpen } = useMediaStore()
  const [searchFocused, setSearchFocused] = useState(false)
  // JAV 页签内嵌 JavBoss（有自己的搜索/筛选），资源页签是独立的爬取面板：
  // 媒体库的搜索、标签筛选、洗牌等入口在这两个页签隐藏
  const hideLibraryControls = currentTab === 'jav' || currentTab === 'crawl'

  return (
    <header className="sticky top-0 z-50 h-14 bg-[#161823]/85 backdrop-blur-xl flex items-center px-4 md:px-6 gap-3">
      <Link to="/" className="flex items-center gap-1.5 shrink-0">
        <div className="w-7 h-7 rounded-lg bg-red-600 flex items-center justify-center">
          <Play className="w-3.5 h-3.5 text-white ml-0.5" fill="white" />
        </div>
        <span className="font-semibold text-sm tracking-tight hidden sm:inline">MediaTube</span>
      </Link>

      {/* 视频 / 图片 Tab 切换（桌面端带文字） */}
      <div className="hidden sm:block">
        <TabSwitch />
      </div>

      {hideLibraryControls ? (
        <div className="flex-1" />
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <div className={`flex items-center max-w-md w-full ${searchFocused ? 'sm:max-w-lg' : ''} transition-all duration-300`}>
            <div className={`flex items-center w-full border rounded-full overflow-hidden transition-all duration-200 ${
              searchFocused ? 'border-red-500/50 bg-white/[0.06] shadow-[0_0_0_3px_rgba(239,68,68,0.08)]' : 'border-white/[0.08] bg-white/[0.04]'
            }`}>
              <input
                type="text"
                placeholder={currentTab === 'images' ? '搜索图片文件夹' : '搜索你感兴趣的视频'}
                value={searchQuery}
                onChange={e => setSearch(e.target.value)}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                className="flex-1 bg-transparent px-4 py-1.5 text-sm outline-none placeholder:text-white/25"
              />
              <div className="w-10 h-9 flex items-center justify-center border-l border-white/[0.06] text-white/60">
                <Search className="w-4 h-4" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 移动端：压缩为图标的 Tab 切换 */}
      <div className="sm:hidden">
        <TabSwitch compact />
      </div>

      {/* 随机刷新视频：只对视频 Tab 有意义，图片 / JAV Tab 下隐藏 */}
      {!hideLibraryControls && currentTab === 'videos' && (
        <button
          onClick={() => shuffleRefresh()}
          disabled={shuffleRefreshing}
          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            shuffleRefreshing ? 'text-purple-400' : 'hover:bg-white/10 text-white/40'
          }`}
          title="随机刷新视频"
        >
          {shuffleRefreshing ? <Spinner /> : <RefreshCw className="w-4 h-4" />}
        </button>
      )}

      {/* 标签筛选（视频 Tab 显示视频标签；图片 Tab 显示图片文件夹标签；JAV Tab 隐藏） */}
      {!hideLibraryControls && (
        <TagFilterDropdown
          tags={allUsedTags}
          selected={tagFilters}
          locked={lockedTags}
          disabledTags={disabledTags}
          onChange={onTagFiltersChange}
        />
      )}

      {/* 标签管理（视频 / 图片文件夹公共入口；JAV Tab 隐藏） */}
      {!hideLibraryControls && (
        <button
          onClick={() => setTagManagerOpen(true)}
          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors hover:bg-white/10 text-white/40"
          title="标签管理"
        >
          <Tags className="w-4 h-4" />
        </button>
      )}

      {/* 设置（界面 / 播放 / 转码缓存） */}
      <button
        onClick={() => setSettingsOpen(true)}
        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors hover:bg-white/10 text-white/40"
        title="设置"
      >
        <SlidersHorizontal className="w-4 h-4" />
      </button>
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />

    </header>
  )
}
