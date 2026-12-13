// 资源页签 · 作品详情：左侧大图（完整封面），右侧标题 / 女优 / 磁力链接（复制、唤起下载软件）
import { useEffect } from 'react'
import { Check, Copy, Download, ExternalLink, X } from 'lucide-react'
import type { CrawlVideo } from '../../api/types'
import { useBackdropDismiss } from '../../lib/useBackdropDismiss'
import { CrawlCover } from './CrawlCover'
import { shortHash } from './crawl-utils'

interface CrawlDetailModalProps {
  video: CrawlVideo
  // 当前刚复制成功的磁力 key（与列表共用，复制态同步）
  copied: string
  // 是否已加入多选（触屏没有 Ctrl+点击，详情里也提供选择入口）；不传 onToggle 时隐藏该按钮
  selected?: boolean
  onCopy: (text: string, key: string) => void
  onToggle?: () => void
  onClose: () => void
  // 搜索结果显示作品属于哪个角色；点一下跳到该角色的全部作品
  roleName?: string
  onOpenRole?: () => void
  // 链接类型的叫法：国产源是「磁力」，JAV 库里可能是 ed2k，传「链接」
  linkLabel?: string
}

export function CrawlDetailModal({
  video,
  copied,
  selected = false,
  onCopy,
  onToggle,
  onClose,
  roleName = '',
  onOpenRole,
  linkLabel = '磁力',
}: CrawlDetailModalProps) {
  const { backdropProps, dialogProps } = useBackdropDismiss(onClose)

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      data-detail-modal
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm md:p-6"
      {...backdropProps}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#1e1f29] shadow-2xl md:flex-row"
        {...dialogProps}
      >
        <div className="flex min-h-[220px] flex-1 items-center justify-center bg-black/60 md:max-w-[60%]">
          <div className="h-full max-h-[60vh] w-full md:max-h-[80vh]">
            <CrawlCover url={video.cover} variant="contain" />
          </div>
        </div>

        <div className="flex w-full flex-col overflow-y-auto custom-scrollbar p-5 md:w-[40%]">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-base font-semibold leading-snug text-white">{video.title}</h2>
            <button
              onClick={onClose}
              className="shrink-0 rounded-lg p-1 text-white/40 transition-colors hover:bg-white/10 hover:text-white/80"
              title="关闭（Esc）"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <dl className="mt-4 space-y-2 text-xs">
            {roleName && (
              <div className="flex gap-3">
                <dt className="w-12 shrink-0 text-white/35">角色</dt>
                <dd>
                  {onOpenRole ? (
                    <button
                      onClick={onOpenRole}
                      className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[11px] text-white/75 transition-colors hover:bg-white/15 hover:text-white"
                      title="查看该角色的全部作品"
                    >
                      {roleName} ↗
                    </button>
                  ) : (
                    <span className="text-white/75">{roleName}</span>
                  )}
                </dd>
              </div>
            )}
            <div className="flex gap-3">
              <dt className="w-12 shrink-0 text-white/35">日期</dt>
              <dd className="text-white/75">{video.date || '未知'}</dd>
            </div>
            {video.category && (
              <div className="flex gap-3">
                <dt className="w-12 shrink-0 text-white/35">分类</dt>
                <dd className="text-white/75">{video.category}</dd>
              </div>
            )}
            {video.models.length > 0 && (
              <div className="flex gap-3">
                <dt className="w-12 shrink-0 text-white/35">女优</dt>
                <dd className="flex flex-wrap gap-1">
                  {video.models.map((model) => (
                    <span key={model} className="rounded bg-red-500/10 px-1.5 py-0.5 text-[11px] text-red-300/85">
                      {model}
                    </span>
                  ))}
                </dd>
              </div>
            )}
          </dl>

          <div className="mt-5">
            <h3 className="text-xs font-medium text-white/60">{linkLabel === '磁力' ? '磁力链接' : '链接'}</h3>
            {video.magnets.length === 0 ? (
              <p className="mt-2 text-xs text-white/30">
                {linkLabel === '磁力' ? '源站上这个作品的下载区是空的，没有磁力链接' : '这部作品没有保存任何链接'}
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {video.magnets.map((magnet) => {
                  const key = `${video.id}:${magnet.infoHash}`
                  return (
                    <div key={magnet.infoHash} className="rounded-xl border border-white/[0.06] bg-black/25 p-2.5">
                      <div className="truncate font-mono text-[11px] text-white/55" title={magnet.url}>
                        {magnet.label || shortHash(magnet.infoHash)}
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <button
                          onClick={() => onCopy(magnet.url, key)}
                          className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white/85 transition-colors hover:bg-white/20"
                        >
                          {copied === key ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-400" /> 已复制
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> 复制{linkLabel}
                            </>
                          )}
                        </button>
                        <a
                          href={magnet.url}
                          className="flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white/85 transition-colors hover:bg-white/20"
                          title="用已关联的下载软件打开"
                        >
                          <Download className="h-3 w-3" /> 下载
                        </a>
                        <span className="ml-auto font-mono text-[10px] text-white/25">{shortHash(magnet.infoHash)}</span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="mt-auto flex items-center justify-between gap-3 pt-5">
            <a
              href={video.link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-white/45 transition-colors hover:text-white/80"
            >
              <ExternalLink className="h-3.5 w-3.5" /> 在源站打开详情页
            </a>
            {onToggle && (
              <button
                onClick={onToggle}
                aria-pressed={selected}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  selected
                    ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30'
                    : 'bg-white/10 text-white/80 hover:bg-white/20'
                }`}
              >
                <Check className={`h-3.5 w-3.5 ${selected ? 'opacity-100' : 'opacity-30'}`} />
                {selected ? '已加入选择' : '加入选择'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
