import { useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Search, Play, RefreshCw, Info, SlidersHorizontal, Tags } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { VideoSourceDialog } from './VideoSourceDialog'
import { SettingsDialog } from '../settings/SettingsDialog'
import { Spinner } from './Spinner'
import { TabSwitch } from './TabSwitch'

export function MediaHeader() {
  const { currentTab, searchQuery, setSearch, shuffleRefreshing, shuffleRefresh, settingsOpen, setSettingsOpen, setTagManagerOpen } = useMediaStore()
  const [searchFocused, setSearchFocused] = useState(false)
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  // JAV 页签内嵌 JavBoss、资源页签是独立的爬取面板：媒体库的搜索 / 洗牌 / 标签入口在这两个页签隐藏
  const hideLibraryControls = currentTab === 'jav' || currentTab === 'crawl'

  return (
    <header className="sticky top-0 z-50 h-14 bg-[#0f0f0f]/80 backdrop-blur-xl border-b border-white/[0.06] flex items-center px-4 gap-3">
      <Link to="/" className="flex items-center gap-1.5 shrink-0">
        <div className="w-7 h-7 rounded-lg bg-red-600 flex items-center justify-center">
          <Play className="w-3.5 h-3.5 text-white ml-0.5" fill="white" />
        </div>
        <span className="font-semibold text-sm tracking-tight hidden sm:inline">MediaTube</span>
      </Link>

      <div className="flex-1 flex items-center justify-center gap-2">
        <div className="hidden sm:block">
          <TabSwitch />
        </div>

        {!hideLibraryControls && (
          <div className={`flex items-center max-w-md w-full ${searchFocused ? 'sm:max-w-lg' : ''} transition-all duration-300`}>
            <div className={`flex items-center w-full border rounded-full overflow-hidden transition-all duration-200 ${
              searchFocused ? 'border-blue-500/50 bg-white/[0.05] shadow-[0_0_0_3px_rgba(59,130,246,0.08)]' : 'border-white/[0.08] bg-white/[0.03]'
            }`}>
              <input
                ref={searchRef}
                type="text"
                placeholder="搜索"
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
        )}
      </div>

      <div className="sm:hidden">
        <TabSwitch compact />
      </div>

      {/* 随机刷新视频 */}
      {!hideLibraryControls && (
        <button
          onClick={() => shuffleRefresh()}
          disabled={shuffleRefreshing}
          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
            shuffleRefreshing
              ? 'text-purple-400'
              : 'hover:bg-white/10 text-white/40'
          }`}
          title="随机刷新视频"
        >
          {shuffleRefreshing ? <Spinner /> : <RefreshCw className="w-4 h-4" />}
        </button>
      )}

      {/* 视频来源信息 */}
      {!hideLibraryControls && (
        <button
          onClick={() => setSourceDialogOpen(true)}
          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors hover:bg-white/10 text-white/40"
          title="视频来源信息"
        >
          <Info className="w-4 h-4" />
        </button>
      )}

      {/* 标签管理（视频 / 图片文件夹公共入口） */}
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

      <VideoSourceDialog open={sourceDialogOpen} onClose={() => setSourceDialogOpen(false)} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </header>
  )
}
