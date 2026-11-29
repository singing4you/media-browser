// 类别管理对话框：增删改名、调序、为每个类别绑定视频标签（决定该类别展示的内容）
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Plus, Trash2, ChevronUp, ChevronDown, Expand } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'
import { useDialogSize } from '../../lib/useDialogSize'
import { useBackdropDismiss } from '../../lib/useBackdropDismiss'

export function CategoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { feedCategories, updateFeedCategories, allUsedTags } = useMediaStore()
  const { ref: dialogRef, resizingRef, startResize, style: dialogStyle } = useDialogSize('mediatube.categories.size', { width: 672, height: 600 })
  const { backdropProps, dialogProps } = useBackdropDismiss(() => {
    if (resizingRef.current) return
    onClose()
  })
  const [newName, setNewName] = useState('')

  if (!open) return null

  const patchAt = (index: number, patch: Partial<{ name: string; tags: string[] }>) => {
    updateFeedCategories(feedCategories.map((c, i) => (i === index ? { ...c, ...patch } : c)))
  }

  const moveAt = (index: number, dir: -1 | 1) => {
    const target = index + dir
    if (target < 0 || target >= feedCategories.length) return
    const next = [...feedCategories]
    ;[next[index], next[target]] = [next[target], next[index]]
    updateFeedCategories(next)
  }

  const removeAt = (index: number) => {
    updateFeedCategories(feedCategories.filter((_, i) => i !== index))
  }

  const addCategory = () => {
    const name = newName.trim() || '新类别'
    updateFeedCategories([...feedCategories, { id: `cat-${Date.now()}`, name, tags: [] }])
    setNewName('')
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      {...backdropProps}
    >
      <div
        ref={dialogRef}
        style={dialogStyle}
        className="relative min-w-[320px] min-h-[400px] max-w-[95vw] max-h-[95vh] flex flex-col bg-[#1e1f29] rounded-2xl border border-white/10 shadow-2xl"
        {...dialogProps}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
          <h2 className="text-sm font-semibold">管理类别</h2>
          <button
            onClick={onClose}
            className="w-7 h-7 rounded-full hover:bg-white/10 flex items-center justify-center text-white/50 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="px-5 pt-3 text-[11px] leading-relaxed text-white/35">
          类别按视频标签匹配内容：绑定若干标签后，该类别展示命中任一标签的视频；不绑定标签则展示全部视频。
          标签本身在经典界面为视频打标签（右键视频卡片）。
        </p>

        <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-3 space-y-4">
          {feedCategories.length === 0 && (
            <p className="py-8 text-center text-xs text-white/30">暂无类别，点击下方添加</p>
          )}
          {feedCategories.map((cat, i) => (
            <div key={cat.id} className="rounded-xl bg-white/[0.04] border border-white/[0.06] p-3">
              <div className="flex items-center gap-2">
                <input
                  value={cat.name}
                  onChange={e => patchAt(i, { name: e.target.value })}
                  className="flex-1 min-w-0 bg-white/[0.06] rounded-lg px-2.5 py-1.5 text-sm outline-none border border-transparent focus:border-red-500/40"
                />
                <button
                  onClick={() => moveAt(i, -1)}
                  disabled={i === 0}
                  className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-white/40 disabled:opacity-20 transition-colors"
                  title="上移"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  onClick={() => moveAt(i, 1)}
                  disabled={i === feedCategories.length - 1}
                  className="w-7 h-7 rounded-lg hover:bg-white/10 flex items-center justify-center text-white/40 disabled:opacity-20 transition-colors"
                  title="下移"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                <button
                  onClick={() => removeAt(i)}
                  className="w-7 h-7 rounded-lg hover:bg-red-500/15 flex items-center justify-center text-white/40 hover:text-red-400 transition-colors"
                  title="删除类别"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              {allUsedTags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {allUsedTags.map(tag => {
                    const active = cat.tags.includes(tag)
                    return (
                      <button
                        key={tag}
                        onClick={() =>
                          patchAt(i, {
                            tags: active ? cat.tags.filter(t => t !== tag) : [...cat.tags, tag],
                          })
                        }
                        className={`px-2 py-1 rounded-md text-[11px] transition-colors ${
                          active
                            ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                            : 'bg-white/[0.06] text-white/45 border border-transparent hover:bg-white/[0.12]'
                        }`}
                      >
                        {tag}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <p className="mt-2.5 text-[11px] text-white/25">
                  暂无视频标签。先在经典界面右键视频卡片打标签，再回来绑定。
                </p>
              )}
              {cat.tags.length === 0 && allUsedTags.length > 0 && (
                <p className="mt-2 text-[10px] text-white/25">未绑定标签：展示全部视频</p>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 px-5 py-4 border-t border-white/[0.06]">
          <input
            value={newName}
            onChange={e => setNewName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') addCategory() }}
            placeholder="新类别名称"
            className="flex-1 min-w-0 bg-white/[0.06] rounded-lg px-3 py-2 text-sm outline-none border border-transparent focus:border-red-500/40 placeholder:text-white/25"
          />
          <button
            onClick={addCategory}
            className="shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-sm font-medium transition-colors"
          >
            <Plus className="w-4 h-4" />
            添加
          </button>
        </div>

        {/* 右下角拖拽把手 */}
        <div
          onMouseDown={startResize}
          className="absolute bottom-0 right-0 w-7 h-7 flex items-end justify-end p-1.5 cursor-se-resize text-white/30 hover:text-white/50"
        >
          <Expand className="w-3.5 h-3.5" />
        </div>
      </div>
    </div>,
    document.body
  )
}
