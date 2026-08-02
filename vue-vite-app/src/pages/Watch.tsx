import { useEffect, useRef, useState, useMemo } from 'react'
import { Link, useParams, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  Play, ThumbsUp, ThumbsDown, Share2, Download, MoreHorizontal,
  ChevronDown, ChevronUp, ArrowLeft, ListPlus,
  X, Plus, Tag as TagIcon
} from 'lucide-react'
import { useMediaStore } from '../lib/MediaContext'
import { getStreamUrl, getThumbnailUrl, type VideoItem } from '../lib/media-adapter'
import { API_BASE } from '../config'
import VideoPlayer from '../components/VideoPlayer'

function CompactCard({ video, onClick }: { video: VideoItem; onClick: () => void }) {
  const thumbnailUrl = getThumbnailUrl(video)
  
  return (
    <motion.button
      onClick={onClick}
      className="flex gap-2 w-full text-left group/compact cursor-pointer"
      whileHover={{ x: 2 }}
      transition={{ duration: 0.15 }}
    >
      <div
        className="relative shrink-0 rounded-lg overflow-hidden bg-neutral-800"
        style={{ width: 168, aspectRatio: '16/9' }}
      >
        {thumbnailUrl ? (
          <img
            src={thumbnailUrl}
            alt={video.title}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <>
            <div className={`absolute inset-0 bg-gradient-to-br ${video.thumbnailGradient}`} />
            <div className="absolute inset-0" style={{ background: video.thumbnailPattern || 'none' }} />
          </>
        )}
        <div className="absolute inset-0 bg-black/10 group-hover/compact:bg-black/0 transition-colors duration-200" />
        <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded text-[10px] font-medium bg-black/80 text-white/90 font-mono">
          {video.duration}
        </span>
      </div>
      <div className="flex-1 min-w-0 py-0.5">
        <h4 className="text-[13px] font-medium text-white/90 line-clamp-2 leading-snug group-hover/compact:text-white transition-colors">
          {video.title}
        </h4>
        <p className="text-[11px] text-white/40 mt-1 truncate">{video.channel}</p>
        <p className="text-[11px] text-white/30">
          {video.uploadDate}
        </p>
      </div>
    </motion.button>
  )
}



function TagSection({ video }: { video: VideoItem }) {
  const { addLocalTag, removeLocalTag, localAllTags } = useMediaStore()
  const [tagInput, setTagInput] = useState('')
  const [showInput, setShowInput] = useState(false)
  const [selectedSuggestion, setSelectedSuggestion] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)

  const suggestions = useMemo(() => {
    const prefix = tagInput.trim().toLowerCase()
    return localAllTags
      .filter(t => !video.tags.includes(t) && (!prefix || t.toLowerCase().startsWith(prefix)))
      .slice(0, 8)
  }, [tagInput, localAllTags, video.tags])

  useEffect(() => {
    if (showInput && inputRef.current) {
      inputRef.current.focus()
    }
  }, [showInput])

  useEffect(() => {
    setSelectedSuggestion(-1)
  }, [suggestions.length])

  const commitTag = (tagName: string) => {
    const trimmed = tagName.trim()
    if (trimmed && !video.tags.includes(trimmed)) {
      addLocalTag(video.path, trimmed)
    }
    setTagInput('')
    setShowInput(false)
    setSelectedSuggestion(-1)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      if (selectedSuggestion >= 0 && suggestions[selectedSuggestion]) {
        commitTag(suggestions[selectedSuggestion])
      } else if (tagInput.trim()) {
        commitTag(tagInput)
      }
    } else if (e.key === 'Escape') {
      setShowInput(false)
      setTagInput('')
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setSelectedSuggestion(prev => Math.min(prev + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setSelectedSuggestion(prev => Math.max(prev - 1, -1))
    }
  }

  return (
    <div className="mt-3 p-3 rounded-xl bg-white/[0.05]">
      <div className="flex items-center gap-2 mb-2">
        <TagIcon className="w-4 h-4 text-white/50" />
        <span className="text-sm font-medium text-white/70">标签</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {video.tags.map(tagName => (
          <span
            key={tagName}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.1] text-xs text-white/80 group/tag hover:bg-white/[0.15] transition-colors"
          >
            {tagName}
            <button
              onClick={() => removeLocalTag(video.path, tagName)}
              className="opacity-0 group-hover/tag:opacity-100 hover:text-red-400 transition-opacity"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        {showInput ? (
          <div className="relative">
            <input
              ref={inputRef}
              type="text"
              value={tagInput}
              onChange={e => setTagInput(e.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={() => {
                setTimeout(() => {
                  setShowInput(false)
                  setTagInput('')
                }, 200)
              }}
              className="w-36 px-2.5 py-1 rounded-full bg-white/[0.1] text-xs text-white outline-none focus:ring-1 focus:ring-blue-500/50 placeholder:text-white/25"
              placeholder="输入标签名..."
            />
            {suggestions.length > 0 && (
              <div className="absolute top-full left-0 mt-1 w-48 max-h-48 overflow-y-auto bg-[#1a1a1a] border border-white/[0.08] rounded-lg shadow-xl z-20 custom-scrollbar-thin">
                {suggestions.map((s, i) => (
                  <button
                    key={s}
                    onMouseDown={e => { e.preventDefault(); commitTag(s) }}
                    className={`w-full px-3 py-1.5 text-xs text-left transition-colors ${
                      i === selectedSuggestion
                        ? 'bg-blue-500/20 text-blue-400'
                        : 'text-white/70 hover:bg-white/[0.08]'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            onClick={() => setShowInput(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-white/[0.05] text-xs text-white/50 hover:bg-white/[0.1] hover:text-white/70 transition-colors"
          >
            <Plus className="w-3 h-3" />
            添加标签
          </button>
        )}
      </div>
    </div>
  )
}

export default function WatchPage() {
  const { currentVideo, selectVideo, videos, getRecommendations } = useMediaStore()
  const { id } = useParams()
  const navigate = useNavigate()
  const [descExpanded, setDescExpanded] = useState(false)
  const recommendations = currentVideo ? getRecommendations(currentVideo) : []

  useEffect(() => {
    if (id) {
      const video = videos.find(v => v.id === id)
      if (video && video.id !== currentVideo?.id) {
        selectVideo(video)
      } else if (!video && videos.length > 0) {
        navigate('/')
      }
    }
  }, [id, videos, selectVideo, navigate, currentVideo])

  if (!currentVideo) {
    return (
      <div className="min-h-screen bg-[#0f0f0f] text-white flex items-center justify-center">
        <div className="text-center">
          <div className="w-8 h-8 border-2 border-white/20 border-t-white/60 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-white/50 mb-4">加载中...</p>
        </div>
      </div>
    )
  }

  const openInDefaultPlayer = async () => {
    try {
      await fetch(`${API_BASE}/api/open-file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: currentVideo.path }),
      })
    } catch (error) {
      console.error('Failed to open file:', error)
    }
  }

  return (
    <div className="min-h-screen bg-[#0f0f0f] text-white">
      <header className="sticky top-0 z-50 h-14 bg-[#0f0f0f]/95 backdrop-blur-md border-b border-white/[0.06] flex items-center px-4 gap-3">
        <button onClick={() => navigate('/')} className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors shrink-0">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <Link to="/" className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-red-600 flex items-center justify-center">
            <Play className="w-3.5 h-3.5 text-white ml-0.5" fill="white" />
          </div>
          <span className="font-semibold text-sm tracking-tight hidden sm:inline">MediaTube</span>
        </Link>
      </header>

      <div className="max-w-[1800px] mx-auto flex flex-col lg:flex-row gap-5 p-4 lg:p-6">
        <div className="flex-1 min-w-0">
          <VideoPlayer key={currentVideo.id} src={getStreamUrl(currentVideo)} poster={currentVideo.thumbnail} videoPath={currentVideo.path} />

          <h1 className="text-lg font-semibold mt-3 leading-snug">{currentVideo.title}</h1>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-3">
            <div className="flex items-center gap-3">
              <div className={`w-9 h-9 rounded-full bg-gradient-to-br ${currentVideo.channelColor} flex items-center justify-center shrink-0`}>
                <span className="text-xs font-bold text-white">{currentVideo.channelInitial}</span>
              </div>
              <div>
                <p className="text-sm font-medium">{currentVideo.channel}</p>
                <p className="text-[11px] text-white/40">本地媒体</p>
              </div>
              <button 
                onClick={openInDefaultPlayer}
                className="ml-2 px-4 py-2 rounded-full bg-white text-black text-sm font-medium hover:bg-white/90 transition-colors"
              >
                用默认播放器打开
              </button>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center rounded-full bg-white/[0.08] overflow-hidden">
                <button className="flex items-center gap-1.5 px-4 py-2 hover:bg-white/[0.08] transition-colors border-r border-white/[0.08]">
                  <ThumbsUp className="w-4 h-4" />
                </button>
                <button className="flex items-center px-4 py-2 hover:bg-white/[0.08] transition-colors">
                  <ThumbsDown className="w-4 h-4" />
                </button>
              </div>
              <button className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.12] transition-colors">
                <Share2 className="w-4 h-4" />
                <span className="text-sm hidden sm:inline">分享</span>
              </button>
              <button className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.12] transition-colors">
                <Download className="w-4 h-4" />
              </button>
              <button className="w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.12] flex items-center justify-center transition-colors">
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="mt-3 p-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.08] transition-colors cursor-pointer" onClick={() => setDescExpanded(!descExpanded)}>
            <div className="flex items-center gap-2 text-sm font-medium">
              <span>{currentVideo.uploadDate}</span>
              {currentVideo.tags.slice(0, 3).map(tag => (
                <div key={tag} className="flex items-center gap-1.5 ml-2 px-2 py-0.5 rounded-full bg-white/[0.08] text-[11px]">
                  <TagIcon className="w-3 h-3" />
                  {tag}
                </div>
              ))}
            </div>
            <div className={`mt-1.5 text-sm text-white/60 whitespace-pre-line overflow-hidden ${descExpanded ? '' : 'line-clamp-2'}`}>
              {currentVideo.description}
            </div>
            <button className="text-sm font-medium text-white/80 mt-1 hover:text-white flex items-center gap-1">
              {descExpanded ? '收起' : '展开'} {descExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          <TagSection video={currentVideo} />

          <div className="mt-6">
            <div className="flex items-center gap-4 mb-4">
              <h3 className="text-base font-semibold">评论</h3>
              <span className="text-sm text-white/40">0 条</span>
            </div>
            <div className="flex gap-3 mb-5">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shrink-0">
                <span className="text-xs font-bold">你</span>
              </div>
              <input
                type="text"
                placeholder="添加评论..."
                className="flex-1 bg-transparent border-b border-white/[0.1] focus:border-white/30 pb-2 text-sm outline-none placeholder:text-white/25 transition-colors"
              />
            </div>
          </div>
        </div>

        <div className="lg:w-[402px] shrink-0">
          <div className="flex items-center gap-2 mb-3">
            <ListPlus className="w-4 h-4 text-white/50" />
            <span className="text-sm font-medium text-white/70">推荐视频</span>
          </div>
          <div className="space-y-2 max-h-[calc(100vh-100px)] overflow-y-auto custom-scrollbar-thin pr-1">
            {(recommendations.length > 0 ? recommendations : [currentVideo]).map(v => (
              <CompactCard
                key={v.id}
                video={v}
                onClick={() => {
                  selectVideo(v)
                  navigate(`/watch/${v.id}`, { replace: true })
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}