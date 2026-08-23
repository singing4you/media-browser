import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { X, FolderSearch, HardDrive } from 'lucide-react'
import { fetchVideoFoldersSummary } from '@/api'
import { type VideoFolderCount } from '@/api/types'

export function VideoSourceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [folders, setFolders] = useState<VideoFolderCount[] | null>(null)
  const [totalFolders, setTotalFolders] = useState(0)
  const [totalVideos, setTotalVideos] = useState(0)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    fetchVideoFoldersSummary().then(data => {
      setFolders(data.folders)
      setTotalFolders(data.totalFolders)
      setTotalVideos(data.totalVideos)
      setLoading(false)
    })
  }, [open])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative bg-[#1a1a1a] rounded-2xl border border-white/10 shadow-2xl w-full max-w-2xl max-h-[80vh] overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
              <HardDrive className="w-4 h-4 text-blue-400" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">视频来源概览</h3>
              {!loading && (
                <p className="text-[11px] text-white/40">{totalFolders} 个文件夹 · {totalVideos} 个视频</p>
              )}
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors">
            <X className="w-4 h-4 text-white/60" />
          </button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto max-h-[calc(80vh-120px)] p-4">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <svg className="w-5 h-5 text-white/30 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
            </div>
          ) : !folders || folders.length === 0 ? (
            <div className="text-center py-16 text-white/30 text-sm">暂无视频数据</div>
          ) : (
            <div className="space-y-1">
              {folders.map(f => (
                <div key={f.folder} className="flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-white/[0.03] border border-white/[0.04]">
                  <FolderSearch className="w-3.5 h-3.5 text-white/30 shrink-0" />
                  <span className="text-xs text-white/70 flex-1 text-left truncate">{f.folder}</span>
                  <span className="text-[11px] text-white/30 tabular-nums">{f.count} 个视频</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  )
}
