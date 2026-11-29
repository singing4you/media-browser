// JAV 信息弹窗：视频右键「JAV 信息」打开。
// 展示后台抓取到的番号元数据；未抓取 / 抓取失败时可「重新拉取」，之后每 1.5 秒轮询一次（约 30 秒超时）。
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Clapperboard, X, Loader2, RefreshCw, AlertTriangle, Database } from 'lucide-react'
import { fetchJavInfo, rescrapeJav } from '../../api'
import { useBackdropDismiss } from '../../lib/useBackdropDismiss'
import type { JavInfoResponse } from '../../api/types'

const POLL_INTERVAL_MS = 1500
const POLL_TIMEOUT_MS = 30_000

const BTN_SECONDARY =
  'shrink-0 inline-flex items-center gap-1.5 px-3 h-8 rounded-lg bg-white/[0.07] border border-white/[0.07] ' +
  'hover:bg-white/[0.13] text-xs font-medium text-white/85 transition-colors disabled:opacity-40 disabled:pointer-events-none'

// 抓取状态 → 文案 / 配色
const STATUS_META: Record<string, { label: string; cls: string }> = {
  ok: { label: '已抓取', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25' },
  pending: { label: '排队中', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/25' },
  failed: { label: '抓取失败', cls: 'bg-red-500/15 text-red-300 border-red-500/25' },
  skipped: { label: '已跳过', cls: 'bg-white/[0.08] text-white/50 border-white/10' },
}

// 模块内专用：状态文案与配色（未知状态原样展示）
function statusMeta(status: string) {
  return STATUS_META[status] ?? {
    label: status || '未知',
    cls: 'bg-white/[0.08] text-white/50 border-white/10',
  }
}

// 模块内专用：秒级发行时间 → YYYY-MM-DD（按本地时区；0 = 未知）
function formatReleaseDate(unix: number): string {
  if (!unix) return ''
  const date = new Date(unix * 1000)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

// 模块内专用：详情行（左标签右值，多处复用）
function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-3 text-xs">
      <span className="w-16 shrink-0 text-white/35">{label}</span>
      <span className="min-w-0 flex-1 text-white/80 break-words">{value}</span>
    </div>
  )
}

export function JavInfoDialog({ path, onClose }: { path: string; onClose: () => void }) {
  const [info, setInfo] = useState<JavInfoResponse | null>(null)
  const [loading, setLoading] = useState(true)
  // 「重新拉取」后的轮询中（按钮 loading + 暂停重复点击）
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  // 远程封面加载失败时隐藏（不少抓取源有防盗链）
  const [coverError, setCoverError] = useState(false)
  const aliveRef = useRef(true)
  const timerRef = useRef<number | null>(null)
  const deadlineRef = useRef(0)

  const { backdropProps, dialogProps } = useBackdropDismiss(onClose)

  const stopPolling = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const load = useCallback(async (): Promise<JavInfoResponse | null> => {
    const data = await fetchJavInfo(path)
    if (aliveRef.current) setInfo(data)
    return data
  }, [path])

  // 打开（含 path 变化）时拉取一次；卸载时清理轮询定时器
  useEffect(() => {
    aliveRef.current = true
    setLoading(true)
    setInfo(null)
    setCoverError(false)
    setNotice('')
    setRefreshing(false)
    void load().finally(() => {
      if (aliveRef.current) setLoading(false)
    })
    return () => {
      aliveRef.current = false
      stopPolling()
    }
  }, [load, stopPolling])

  // Esc 关闭
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  // 轮询：直到抓取成功 / 失败，或超过约 30 秒
  const startPolling = useCallback(() => {
    stopPolling()
    deadlineRef.current = Date.now() + POLL_TIMEOUT_MS
    timerRef.current = window.setInterval(() => {
      void load().then(data => {
        if (!aliveRef.current) return
        const status = data?.jav?.status
        if (status !== 'ok' && status !== 'failed' && Date.now() <= deadlineRef.current) return
        stopPolling()
        setRefreshing(false)
        if (status === 'ok') setNotice('')
        else if (status === 'failed') setNotice(`抓取失败：${data?.jav?.error || '未知原因'}`)
        else setNotice('等待超时：抓取器可能仍在排队，稍后可再次点击「重新拉取」')
      })
    }, POLL_INTERVAL_MS)
  }, [load, stopPolling])

  const handleRescrape = async () => {
    if (refreshing) return
    setRefreshing(true)
    setNotice('正在加入抓取队列…')
    const ok = await rescrapeJav(path)
    if (!aliveRef.current) return
    if (!ok) {
      setRefreshing(false)
      setNotice('重新拉取失败，请确认后端服务正常后重试')
      return
    }
    setNotice('已加入抓取队列，正在等待结果…')
    startPolling()
  }

  const handleReload = () => {
    setLoading(true)
    void load().finally(() => {
      if (aliveRef.current) setLoading(false)
    })
  }

  const code = info?.code || ''
  const jav = info?.jav ?? null
  const meta = statusMeta(jav?.status || '')
  // 用 const 别名做类型收窄：详情分支里 jav 一定非 null 且已抓取成功
  const hasDetails = jav !== null && jav.status === 'ok'

  return createPortal(
    <div
      className="fixed inset-0 z-[200] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      {...backdropProps}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="JAV 信息"
        className="relative w-full max-w-xl max-h-[85vh] flex flex-col bg-[#1e1f29] rounded-2xl border border-white/10 shadow-[0_32px_80px_-12px_rgba(0,0,0,0.85)] overflow-hidden"
        {...dialogProps}
      >
        {/* 头部 */}
        <div className="shrink-0 flex items-center gap-2.5 px-5 py-4 border-b border-white/[0.06]">
          <div className="w-8 h-8 rounded-lg bg-red-500/15 flex items-center justify-center shrink-0">
            <Clapperboard className="w-4 h-4 text-red-300" />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-semibold">JAV 信息</h2>
            <p className="text-[10px] text-white/30 mt-0.5 truncate">
              {code ? `番号 ${code}` : '从文件名识别番号，后台抓取元数据'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="关闭"
            className="w-8 h-8 shrink-0 rounded-full hover:bg-white/10 flex items-center justify-center text-white/50 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 内容区 */}
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar px-5 py-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-white/30">
              <Loader2 className="w-5 h-5 animate-spin" />
              <p className="text-[11px] mt-2">正在读取 JAV 信息…</p>
            </div>
          ) : !info ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <AlertTriangle className="w-8 h-8 text-amber-400/70 mb-3" />
              <p className="text-sm font-medium text-white/80">读取 JAV 信息失败</p>
              <p className="text-[11px] text-white/35 mt-1.5 leading-relaxed">请确认后端服务正常运行后重试</p>
              <button onClick={handleReload} className={`${BTN_SECONDARY} mt-4`}>
                <RefreshCw className="w-3.5 h-3.5" />
                重试
              </button>
            </div>
          ) : !code ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <div className="w-12 h-12 rounded-full bg-white/[0.05] flex items-center justify-center mb-4">
                <Clapperboard className="w-6 h-6 text-white/25" />
              </div>
              <p className="text-sm font-medium text-white/80">文件名里没有识别到番号</p>
              <p className="text-[11px] text-white/35 mt-2 leading-relaxed max-w-sm">
                文件名需包含类似 <span className="font-mono text-white/55">ABC-123</span> 的番号。可在「设置 → JAV 元数据」中手动触发识别并排队。
              </p>
            </div>
          ) : !hasDetails ? (
            // 已识别番号，但还没抓到元数据 / 抓取失败 / 已跳过
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <div className="w-12 h-12 rounded-full bg-amber-500/10 flex items-center justify-center mb-4">
                <Database className="w-6 h-6 text-amber-300" />
              </div>
              <p className="text-sm font-medium text-white/85">
                已识别番号 <span className="font-mono text-red-300">{code}</span>，尚未抓取到信息
              </p>
              <p className="text-[11px] text-white/35 mt-2 leading-relaxed max-w-sm">
                {jav?.status === 'failed'
                  ? '上次抓取失败，可重新加入队列再试一次。'
                  : jav?.status === 'pending'
                    ? '正在抓取队列中排队，抓取器会按设置里的间隔逐个处理番号。'
                    : '抓取器还没有处理到该番号，点击下方「重新拉取」立即排队。'}
              </p>
              <div className="flex items-center gap-2 mt-3">
                <span className={`px-2 py-0.5 rounded-md border text-[10px] ${meta.cls}`}>{meta.label}</span>
                {jav && jav.attempts > 0 && (
                  <span className="text-[10px] text-white/30">已尝试 {jav.attempts} 次</span>
                )}
              </div>
              {jav?.status === 'failed' && jav.error && (
                <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/[0.06] px-3 py-2 mt-3 text-left max-w-full">
                  <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                  <p className="text-[11px] text-red-300 leading-relaxed break-words">失败原因：{jav.error}</p>
                </div>
              )}
              <button onClick={() => void handleRescrape()} disabled={refreshing} className={`${BTN_SECONDARY} mt-4`}>
                {refreshing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {refreshing ? '等待抓取…' : '重新拉取'}
              </button>
              {notice && <p className="text-[10px] text-white/35 mt-2 leading-relaxed">{notice}</p>}
            </div>
          ) : (
            // 抓取成功：封面 + 元数据
            <div className="space-y-4">
              <div className="flex gap-4">
                <div
                  className="shrink-0 w-[124px] rounded-xl overflow-hidden bg-neutral-800 border border-white/[0.06]"
                  style={{ aspectRatio: '3/4' }}
                >
                  {jav.coverUrl && !coverError ? (
                    <img
                      src={jav.coverUrl}
                      alt={code}
                      referrerPolicy="no-referrer"
                      loading="lazy"
                      className="w-full h-full object-cover"
                      onError={() => setCoverError(true)}
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-white/20">
                      <Clapperboard className="w-6 h-6" />
                      <span className="text-[10px]">暂无封面</span>
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded-md bg-red-500/15 text-red-300 text-[11px] font-mono border border-red-500/25">
                      {code}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10px] ${meta.cls}`}>{meta.label}</span>
                    {jav.isUncensored && (
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.08] text-white/50 text-[10px] border border-white/10">
                        无码
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white/90 leading-snug break-words">
                      {jav.zhTitle || jav.title || '（无标题）'}
                    </p>
                    {jav.zhTitle && jav.title && jav.title !== jav.zhTitle && (
                      <p className="text-[11px] text-white/40 mt-1 leading-relaxed break-words">{jav.title}</p>
                    )}
                  </div>
                  {jav.actors.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {jav.actors.map(actor => (
                        <span
                          key={actor}
                          className="px-1.5 py-0.5 rounded bg-pink-500/15 text-pink-200 text-[10px] border border-pink-500/20"
                        >
                          {actor}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.06] bg-black/20 px-4 py-3 space-y-2">
                <InfoRow label="演员" value={jav.actors.length > 0 ? jav.actors.join('、') : '—'} />
                <InfoRow label="厂商" value={jav.studio || '—'} />
                <InfoRow label="系列" value={jav.series || '—'} />
                <InfoRow label="发行日期" value={formatReleaseDate(jav.releaseUnix) || '—'} />
                <InfoRow label="时长" value={jav.durationMin > 0 ? `${jav.durationMin} 分钟` : '—'} />
                <InfoRow label="提供方" value={jav.provider || '—'} />
              </div>

              {jav.tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {jav.tags.map(tag => (
                    <span key={tag} className="px-1.5 py-0.5 rounded-md bg-white/[0.06] text-white/50 text-[10px]">
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                <button onClick={() => void handleRescrape()} disabled={refreshing} className={BTN_SECONDARY}>
                  {refreshing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  {refreshing ? '等待抓取…' : '重新拉取'}
                </button>
                {notice && <span className="text-[10px] text-white/35 leading-relaxed">{notice}</span>}
              </div>
            </div>
          )}
        </div>

        {/* 底部：路径 + 关闭 */}
        <div className="shrink-0 flex items-center gap-3 px-5 py-3 border-t border-white/[0.06]">
          <p className="flex-1 min-w-0 truncate text-[10px] text-white/25" title={path}>{path}</p>
          <button onClick={onClose} className={BTN_SECONDARY}>关闭</button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
