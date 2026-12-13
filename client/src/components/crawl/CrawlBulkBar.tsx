// 资源页 · 批量爬取状态条：显示「一键爬取全部角色」的进度、当前角色、预计剩余时间，
// 提供停止 / 继续 / 重试 / 导出 / 关闭。慢速串行抓取，避免源站封 IP。
import { CheckCircle2, Download, PauseCircle, Play, RefreshCw, X } from 'lucide-react'
import type { CrawlBulkStatus } from '../../api/types'
import { Spinner } from '../home/Spinner'
import { formatDuration } from './crawl-utils'

interface CrawlBulkBarProps {
  bulk: CrawlBulkStatus
  // 手动导出等操作的临时提示
  notice?: string
  onStop: () => void
  onStart: () => void
  onClose: () => void
  onExport: () => void
}

export function CrawlBulkBar({ bulk, notice = '', onStop, onStart, onClose, onExport }: CrawlBulkBarProps) {
  const percent = bulk.total > 0 ? Math.min(100, (bulk.done / bulk.total) * 100) : 0
  const running = bulk.status === 'running'
  const current = bulk.current

  return (
    <div className="border-b border-white/[0.06] bg-[#12131a]">
      <div className="mx-auto w-full max-w-[1700px] px-4 py-2.5 md:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="flex items-center gap-2 text-xs font-medium text-white/85">
            {running ? <Spinner /> : bulk.status === 'done' ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <PauseCircle className="h-4 w-4 text-amber-400" />}
            {running ? '慢速爬取全部角色' : bulk.status === 'done' ? '批量爬取已完成' : bulk.status === 'error' ? '批量爬取已中断' : '批量爬取已停止'}
          </span>

          <span className="text-[11px] text-white/45">
            {bulk.done}/{bulk.total} 个角色
            {bulk.skipped > 0 ? `（跳过已抓 ${bulk.skipped}）` : ''}
            {current ? ` · 当前「${current.name}」${current.total > 0 ? ` ${current.done}/${current.total}` : ''}` : ''}
            {` · 作品 ${bulk.videos.toLocaleString('zh-CN')} · 磁力 ${bulk.magnets.toLocaleString('zh-CN')}`}
            {running ? ` · 已用 ${formatDuration(bulk.elapsedMs)} · 预计还需 ${formatDuration(bulk.etaMs)}` : ''}
          </span>

          <div className="ml-auto flex items-center gap-1.5">
            {running && (
              <button
                onClick={onStop}
                className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white/80 transition-colors hover:bg-white/15"
                title="当前角色抓完后停止"
              >
                <PauseCircle className="h-3.5 w-3.5" /> 停止
              </button>
            )}
            {!running && bulk.status !== 'done' && (
              <button
                onClick={onStart}
                className="flex items-center gap-1.5 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-red-500"
              >
                <Play className="h-3.5 w-3.5" /> 继续
              </button>
            )}
            {!running && (
              <button
                onClick={onExport}
                className="flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white/80 transition-colors hover:bg-white/15"
                title="把已抓取的角色与磁力链接导出到仓库 crawl-library/"
              >
                <Download className="h-3.5 w-3.5" /> 导出数据
              </button>
            )}
            <button
              onClick={onClose}
              className="rounded-lg p-1 text-white/35 transition-colors hover:bg-white/10 hover:text-white/70"
              title="收起（不会停止后台任务）"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {running && (
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-red-500 transition-all duration-500" style={{ width: `${percent}%` }} />
          </div>
        )}

        {bulk.status === 'error' && bulk.error && (
          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-amber-300/90">
            <RefreshCw className="h-3 w-3" /> {bulk.error}
          </div>
        )}
        {notice && <div className="mt-1 text-[11px] text-emerald-400/80">{notice}</div>}
        {bulk.status === 'done' && bulk.lastExport && (
          <div className="mt-1 text-[11px] text-white/35">
            已写入 crawl-library/：{bulk.lastExport.roles} 个角色 / {bulk.lastExport.videos} 个作品 / {bulk.lastExport.magnets} 条磁力（
            {(bulk.lastExport.bytes / 1024 / 1024).toFixed(1)}MB）
          </div>
        )}
      </div>
    </div>
  )
}
