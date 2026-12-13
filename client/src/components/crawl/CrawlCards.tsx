// 资源页共用的作品卡片：封面网格卡片 / 列表行 / 选择框。
// 角色作品列表与「按片名搜索」结果共用同一套卡片，避免两边样式跑偏。
import { Check, Copy, ExternalLink } from 'lucide-react'
import type { CrawlVideo } from '../../api/types'
import { CrawlCover } from './CrawlCover'
import { shortHash } from './crawl-utils'

// 选择框：未选中时悬停卡片才出现（已选中常显），和媒体库卡片的勾选一致
export function SelectBox({ selected, onToggle }: { selected: boolean; onToggle: () => void }) {
  return (
    <button
      data-select
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      className={`flex h-6 w-6 items-center justify-center rounded-md border transition-opacity ${
        selected
          ? 'border-red-500 bg-red-500 text-white opacity-100'
          : 'border-white/50 bg-black/55 text-transparent opacity-0 group-hover:opacity-100'
      }`}
      title={selected ? '取消选择' : '选择（Ctrl/⌘+点击卡片同效）'}
      aria-pressed={selected}
    >
      <Check className="h-3.5 w-3.5" />
    </button>
  )
}

interface CrawlCardProps {
  video: CrawlVideo
  selected: boolean
  copied: string
  onToggle: (id: number) => void
  onOpen: (event: React.MouseEvent, video: CrawlVideo) => void
  onOpenDetail: (video: CrawlVideo) => void
  onCopy: (text: string, key: string) => void
  // 搜索结果显示每条来自哪个角色；不显示选择框时标签占左上角
  roleLabel?: string
  selectable?: boolean
  // 封面显示：contain = 完整显示原图（国产源横竖混杂）；cover = 裁切放大（JAV 碟封是整张展开图，裁一部分更清楚）
  coverFit?: 'contain' | 'cover'
  // 封面区域的宽高比（Tailwind 完整类名，如 aspect-[4/3]）
  coverAspectClass?: string
}

// 封面网格卡片：完整封面 + 选择框 + 标题 + 一键复制磁力
export function CrawlCard({
  video,
  selected,
  copied,
  onToggle,
  onOpen,
  onOpenDetail,
  onCopy,
  roleLabel = '',
  selectable = true,
  coverFit = 'contain',
  coverAspectClass = 'aspect-[16/10]',
}: CrawlCardProps) {
  const magnet = video.magnets[0]
  const copyKey = magnet ? `${video.id}:${magnet.infoHash}` : ''

  return (
    <div
      data-video-id={video.id}
      onClick={(event) => onOpen(event, video)}
      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border transition-colors ${
        selected
          ? 'border-red-500/70 bg-red-500/[0.06]'
          : 'border-white/[0.06] bg-white/[0.03] hover:border-white/15 hover:bg-white/[0.05]'
      }`}
    >
      <div className={`relative w-full overflow-hidden bg-black/40 ${coverAspectClass}`}>
        <CrawlCover url={video.cover} variant={coverFit === 'cover' ? 'fill' : 'contain'} />
        {selectable && (
          <div className="absolute left-2 top-2">
            <SelectBox selected={selected} onToggle={() => onToggle(video.id)} />
          </div>
        )}
        {roleLabel && (
          <span
            className={`absolute max-w-[70%] truncate rounded bg-black/65 px-1.5 py-0.5 text-[10px] text-white/85 backdrop-blur-sm ${
              selectable ? 'right-2 top-2' : 'left-2 top-2'
            }`}
            title={`来自角色：${roleLabel}`}
          >
            {roleLabel}
          </span>
        )}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-2.5 pb-1.5 pt-6 text-[10px] text-white/75">
          <span className="shrink-0">{video.date}</span>
          {video.category && <span className="truncate">{video.category}</span>}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-2.5">
        <h3 className="line-clamp-2 text-xs font-medium leading-relaxed text-white/90" title={video.title}>
          {/* 标题做成按钮：键盘可以直接聚焦打开详情（鼠标点卡片任意位置同效） */}
          <button
            onClick={(event) => {
              event.stopPropagation()
              onOpenDetail(video)
            }}
            className="text-left outline-none hover:text-white focus-visible:underline"
          >
            {video.title}
          </button>
        </h3>
        <div className="mt-auto flex items-center gap-1.5 pt-2">
          {magnet ? (
            <>
              <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-white/35" title={magnet.url}>
                {shortHash(magnet.infoHash)}
              </span>
              <button
                onClick={(event) => {
                  event.stopPropagation()
                  onCopy(magnet.url, copyKey)
                }}
                className="flex shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80 transition-colors hover:bg-white/20"
                title="复制磁力链接"
              >
                {copied === copyKey ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" /> 已复制
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" /> 复制
                  </>
                )}
              </button>
            </>
          ) : (
            <span className="text-[10px] text-white/25">无磁力链接</span>
          )}
        </div>
      </div>
    </div>
  )
}

// 列表行：缩略图 + 标题 + 女优/分类 + 磁力复制（适合逐条细看）
export function CrawlVideoRow({
  video,
  selected,
  copied,
  onToggle,
  onOpen,
  onOpenDetail,
  onCopy,
  roleLabel = '',
  selectable = true,
}: CrawlCardProps) {
  return (
    <div
      data-video-id={video.id}
      onClick={(event) => onOpen(event, video)}
      className={`group flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors ${
        selected
          ? 'border-red-500/70 bg-red-500/[0.06]'
          : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.045]'
      }`}
    >
      <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-lg bg-white/[0.05]">
        <CrawlCover url={video.cover} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-white/90" title={video.title}>
            <button
              onClick={(event) => {
                event.stopPropagation()
                onOpenDetail(video)
              }}
              className="max-w-full truncate text-left outline-none hover:text-white focus-visible:underline"
            >
              {video.title}
            </button>
          </h3>
          <span className="shrink-0 text-[11px] text-white/30">{video.date}</span>
        </div>

        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {roleLabel && (
            <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-white/60">{roleLabel}</span>
          )}
          {video.category && (
            <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-white/45">{video.category}</span>
          )}
          {video.models.map((model) => (
            <span key={model} className="rounded bg-red-500/10 px-1.5 py-0.5 text-[10px] text-red-300/80">
              {model}
            </span>
          ))}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-2">
          {video.magnets.length === 0 ? (
            <span className="text-[11px] text-white/25">该视频没有磁力链接（源站下载区为空）</span>
          ) : (
            video.magnets.map((magnet) => {
              const key = `${video.id}:${magnet.infoHash}`
              return (
                <div key={magnet.infoHash} className="flex max-w-full items-center gap-1.5 rounded-lg bg-black/25 px-2 py-1">
                  <span className="truncate font-mono text-[11px] text-white/45" title={magnet.url}>
                    {shortHash(magnet.infoHash)}
                    {magnet.label ? ` · ${magnet.label}` : ''}
                  </span>
                  <button
                    onClick={(event) => {
                      event.stopPropagation()
                      onCopy(magnet.url, key)
                    }}
                    className="flex shrink-0 items-center gap-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80 transition-colors hover:bg-white/20"
                  >
                    {copied === key ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" /> 已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> 复制
                      </>
                    )}
                  </button>
                </div>
              )
            })
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-center justify-between">
        {selectable && <SelectBox selected={selected} onToggle={() => onToggle(video.id)} />}
        <a
          href={video.link}
          target="_blank"
          rel="noreferrer"
          onClick={(event) => event.stopPropagation()}
          className="rounded-lg p-1.5 text-white/25 transition-colors hover:bg-white/10 hover:text-white/70"
          title="在源站打开详情页"
        >
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>
    </div>
  )
}
