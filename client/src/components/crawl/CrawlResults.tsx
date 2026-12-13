// 资源页签 · 角色作品页：角色头部（抓取 / 重新抓取、进度）+ 作品网格（CrawlWorksGrid）。
// 抓取全部在后端完成，这里只负责筛选、排序、选择与展示；封面由后端代理并落盘缓存。
import { useEffect, useState } from 'react'
import { ArrowLeft, Magnet } from 'lucide-react'
import type { CrawlRole, CrawlVideo } from '../../api/types'
import type { CrawlJobMeta } from '../../lib/store/useCrawl'
import { Spinner } from '../home/Spinner'
import { CrawlWorksGrid } from './CrawlWorksGrid'
import { avatarInitial, avatarTone, formatWhen } from './crawl-utils'

interface CrawlResultsProps {
  role: CrawlRole
  job: CrawlJobMeta | null
  videos: CrawlVideo[]
  running: boolean
  error: string
  onBack: () => void
  onStart: () => void
}

export function CrawlResults({ role, job, videos, running, error, onBack, onStart }: CrawlResultsProps) {
  // 抓取中的计时器（每 200ms 刷新一次，让「已等待 Ns」动起来）
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [running])

  const elapsedSeconds = job ? Math.max(0, Math.round((now - job.startedAt) / 100) / 10) : 0
  const progressPercent = job && job.total > 0 ? Math.min(100, (job.done / job.total) * 100) : 0
  const hasResults = videos.length > 0

  return (
    <div className="mx-auto w-full max-w-[1700px] px-4 py-5 md:px-6">
      {/* 角色头部 */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          data-action="back"
          onClick={onBack}
          className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white/85"
        >
          <ArrowLeft className="h-4 w-4" /> 全部作品
        </button>

        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-semibold ${avatarTone(role.name)}`}
        >
          {avatarInitial(role.name)}
        </span>

        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h1 className="truncate text-lg font-semibold">{role.name}</h1>
            {role.count > 0 && <span className="shrink-0 text-[11px] text-white/35">源站 {role.count} 部</span>}
          </div>
          {job && job.fetchedAt > 0 && !running && (
            <p className="text-[11px] text-white/30">
              {job.cached ? '本地缓存' : '已抓取'} · {formatWhen(job.fetchedAt)}
            </p>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            data-action="start"
            onClick={onStart}
            disabled={running}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running ? <Spinner /> : <Magnet className="h-4 w-4" />}
            {running ? '抓取中…' : hasResults ? '重新抓取' : '开始爬取'}
          </button>
        </div>
      </div>

      {/* 抓取进度：分「连接源站 / 抓取中」两段，并显示已等待时间 */}
      {running && (
        <div className="mt-3 rounded-xl border border-white/[0.06] bg-white/[0.03] px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="flex items-center gap-2 text-white/70">
              <Spinner />
              {job?.phase === 'fetching' ? `正在抓取「${job.name}」的作品…` : '正在连接源站…'}
            </span>
            <span className="tabular-nums text-white/40">
              {job && job.total > 0 ? `${job.done}/${job.total} · ` : ''}
              {elapsedSeconds.toFixed(1)}s
            </span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full bg-red-500 transition-all duration-300 ${
                job && job.total > 0 ? '' : 'w-1/3 animate-pulse'
              }`}
              style={job && job.total > 0 ? { width: `${progressPercent}%` } : undefined}
            />
          </div>
          {job?.phase !== 'fetching' && elapsedSeconds >= 8 && (
            <p className="mt-2 text-[11px] text-white/30">
              源站经境外线路，连接偶尔会慢几秒到十几秒；后端已自动重试，请稍候…
            </p>
          )}
        </div>
      )}

      {/* 刷新失败但有旧缓存：提示 + 重试 */}
      {error && hasResults && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5 text-[11px] text-amber-300/90">
          <span className="min-w-0 flex-1">{error}</span>
          <button
            onClick={onStart}
            disabled={running}
            className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white transition-colors hover:bg-white/20 disabled:opacity-50"
          >
            重试
          </button>
        </div>
      )}

      {/* 抓取完成后的后台封面缓存进度 */}
      {!running && job?.coverCaching && (
        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-white/30">
          <Spinner />
          正在后台把封面缓存到本地 {job.coverDone}/{job.coverTotal}（之后源站图片失效也能显示）
        </div>
      )}

      {hasResults ? (
        <CrawlWorksGrid videos={videos} exportName={`${role.name}-磁力`} roleName={role.name} />
      ) : (
        !running && (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/10 py-20 text-center">
            <Magnet className="h-10 w-10 text-white/20" />
            <p className="mt-4 text-sm text-white/70">抓取「{role.name}」在源站上的全部作品</p>
            <p className="mt-1.5 max-w-md text-[11px] leading-relaxed text-white/30">
              {role.count > 0 ? `源站标注 ${role.count} 部。` : ''}
              会获取每部作品的标题、封面、女优与磁力链接，结果缓存在本地，下次打开秒出。
            </p>
            <button
              onClick={onStart}
              className="mt-5 flex items-center gap-1.5 rounded-lg bg-red-600 px-5 py-2.5 text-xs font-medium text-white transition-colors hover:bg-red-500"
            >
              <Magnet className="h-4 w-4" /> 开始爬取
            </button>
            {error && <p className="mt-4 max-w-lg px-4 text-[11px] leading-relaxed text-red-300/90">{error}</p>}
          </div>
        )
      )}
    </div>
  )
}
