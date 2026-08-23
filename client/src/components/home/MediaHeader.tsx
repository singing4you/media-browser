import { useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Search, Play, Film, Image as ImageIcon, RefreshCw, HardDrive, Info } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { VideoSourceDialog } from './VideoSourceDialog'

// 加载/进行中的旋转指示（洗牌、扫描共用）
function Spinner() {
  return (
    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  )
}

// 视频/图片 tab 切换（桌面端带文字，移动端只显示图标）
function TabSwitch({ compact }: { compact?: boolean }) {
  const { currentTab, setTab } = useMediaStore()
  return (
    <div className="flex items-center bg-white/[0.05] rounded-lg p-0.5">
      {(['videos', 'images'] as const).map(tab => (
        <button
          key={tab}
          onClick={() => setTab(tab)}
          className={`${compact ? 'px-2.5' : 'px-3'} py-1.5 rounded-md text-xs font-medium transition-all duration-200 flex items-center gap-1.5 ${
            currentTab === tab
              ? 'bg-white/[0.1] text-white'
              : 'text-white/40 hover:text-white/70'
          }`}
        >
          {tab === 'videos' ? <Film className="w-3 h-3" /> : <ImageIcon className="w-3 h-3" />}
          {!compact && (tab === 'videos' ? '视频' : '图片')}
        </button>
      ))}
    </div>
  )
}

export function MediaHeader() {
  const { searchQuery, setSearch, scanning, triggerScan, shuffleRefreshing, shuffleRefresh } = useMediaStore()
  const [searchFocused, setSearchFocused] = useState(false)
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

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
      </div>

      <div className="sm:hidden">
        <TabSwitch compact />
      </div>

      {/* 随机刷新视频 */}
      <button
        onClick={() => shuffleRefresh(96)}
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

      {/* 扫描磁盘文件，更新数据库 */}
      <button
        onClick={() => triggerScan()}
        disabled={scanning}
        className={`h-8 rounded-full flex items-center justify-center shrink-0 transition-colors ${
          scanning
            ? 'text-blue-400 bg-blue-500/10 px-2.5 gap-1.5'
            : 'w-8 hover:bg-white/10 text-white/40'
        }`}
        title="扫描磁盘文件，更新数据库"
      >
        {scanning ? <Spinner /> : <HardDrive className="w-4 h-4" />}
      </button>

      {/* 视频来源信息 */}
      <button
        onClick={() => setSourceDialogOpen(true)}
        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors hover:bg-white/10 text-white/40"
        title="视频来源信息"
      >
        <Info className="w-4 h-4" />
      </button>

      <VideoSourceDialog open={sourceDialogOpen} onClose={() => setSourceDialogOpen(false)} />
    </header>
  )
}
