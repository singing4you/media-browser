import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { X, Play, FolderSearch, HardDrive, ChevronRight, ChevronDown } from 'lucide-react'
import { fetchVideoFoldersSummary, type VideoFolderSummary } from '@/lib/media-adapter'

// Module-level signal for VideoSourceDialog (header opens, HomePage renders)
let _videoSourceDialogSetOpen: (v: boolean) => void = () => {}
export function openVideoSourceDialog() { _videoSourceDialogSetOpen(true) }
export function closeVideoSourceDialog() { _videoSourceDialogSetOpen(false) }
export function bindVideoSourceDialog(setOpen: (v: boolean) => void) { _videoSourceDialogSetOpen = setOpen }

export function VideoSourceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [summary, setSummary] = useState<VideoFolderSummary[] | null>(null)
  const [totalFolders, setTotalFolders] = useState(0)
  const [totalVideos, setTotalVideos] = useState(0)
  const [loading, setLoading] = useState(false)
  const [expandedRoots, setExpandedRoots] = useState<Set<string>>(new Set())
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open) return
    setLoading(true)
    fetchVideoFoldersSummary().then(data => {
      setSummary(data.summary)
      setTotalFolders(data.totalFolders)
      setTotalVideos(data.totalVideos)
      setLoading(false)
    })
  }, [open])

  if (!open) return null

  const toggleRoot = (root: string) => {
    setExpandedRoots(prev => {
      const next = new Set(prev)
      if (next.has(root)) next.delete(root); else next.add(root)
      return next
    })
  }

  const toggleFolder = (folder: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev)
      if (next.has(folder)) next.delete(folder); else next.add(folder)
      return next
    })
  }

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
          ) : !summary || summary.length === 0 ? (
            <div className="text-center py-16 text-white/30 text-sm">暂无视频数据</div>
          ) : (
            <div className="space-y-2">
              {summary.map(root => (
                <div key={root.root} className="rounded-xl bg-white/[0.03] border border-white/[0.04] overflow-hidden">
                  {/* Root drive row */}
                  <button
                    onClick={() => toggleRoot(root.root)}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 hover:bg-white/[0.03] transition-colors"
                  >
                    {expandedRoots.has(root.root) ? (
                      <ChevronDown className="w-3.5 h-3.5 text-white/30 shrink-0" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5 text-white/30 shrink-0" />
                    )}
                    <HardDrive className="w-4 h-4 text-white/40 shrink-0" />
                    <span className="text-xs font-medium text-white/80 flex-1 text-left">{root.root}</span>
                    <span className="text-[11px] text-white/30 tabular-nums">{root.totalCount} 视频</span>
                  </button>

                  {/* Folders under this root */}
                  {expandedRoots.has(root.root) && (
                    <div className="border-t border-white/[0.03] ml-3">
                      {root.folders.map(folder => (
                        <div key={folder.folder} className="border-b border-white/[0.02] last:border-b-0">
                          <button
                            onClick={() => toggleFolder(folder.folder)}
                            className="w-full flex items-center gap-2 px-3.5 py-2 hover:bg-white/[0.03] transition-colors"
                          >
                            {expandedFolders.has(folder.folder) ? (
                              <ChevronDown className="w-3 h-3 text-white/25 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3 h-3 text-white/25 shrink-0" />
                            )}
                            <FolderSearch className="w-3.5 h-3.5 text-white/30 shrink-0" />
                            <span className="text-[11px] text-white/60 flex-1 text-left truncate">{folder.folder}</span>
                            <span className="text-[10px] text-white/25 tabular-nums">{folder.count}</span>
                          </button>

                          {/* Individual video paths */}
                          {expandedFolders.has(folder.folder) && (
                            <div className="ml-7 py-1 space-y-0.5">
                              {folder.paths.map(path => (
                                <div key={path} className="flex items-center gap-2 px-3 py-1 rounded-md bg-white/[0.02]">
                                  <Play className="w-2.5 h-2.5 text-red-400/60 shrink-0" />
                                  <span className="text-[10px] text-white/40 truncate flex-1">{path}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  )
}
