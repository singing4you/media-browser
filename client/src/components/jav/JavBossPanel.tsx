// JavBoss 页签：内嵌 JavBoss 自己的 Web UI（独立进程，默认 http://localhost:8655）。
// "原封不动"地复用 JavBoss 前端：这里只负责 iframe 容器 + 可达性检测 + 未启动提示，
// 不修改 JavBoss 的任何页面、接口或数据。
// 用 fixed 覆盖层而不是页内普通节点：切换 Tab 时本组件保持挂载（JavBoss 内的浏览位置/登录态不丢），
// 其余 Tab 的页面照常渲染，只是被覆盖层盖住时隐藏滚动。
import { useCallback, useEffect, useRef, useState } from 'react'
import { ExternalLink, Power, RefreshCw, WifiOff } from 'lucide-react'
import { JAVBOSS_URL } from '../../config'
import { startJavBoss } from '../../api'
import { Spinner } from '../home/Spinner'
import { MadouModelsPanel, MadouVideosPanel } from './MadouPanel'

type ProbeState = 'idle' | 'probing' | 'online' | 'offline'
type JavTab = 'javboss' | 'videos' | 'models'

const JAV_TABS: { id: JavTab; label: string }[] = [
  { id: 'javboss', label: 'JavBoss' },
  { id: 'videos', label: '麻豆视频' },
  { id: 'models', label: '麻豆模特' },
]

export function JavBossPanel({ active }: { active: boolean }) {
  // 第一次切到 JAV 页签后才挂载，之后常驻（切走只是 display:none，不卸载 iframe）
  const [mounted, setMounted] = useState(active)
  const [tab, setTab] = useState<JavTab>('javboss')
  const [probe, setProbe] = useState<ProbeState>('idle')
  const [loaded, setLoaded] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  // 点击「启动 JavBoss」后等后端把内置运行时拉起来（后端会等到 healthz 就绪再返回）
  const [startingJavBoss, setStartingJavBoss] = useState(false)
  // JavBoss 从「离线」恢复成「在线」后，iframe 还停在浏览器的错误页，需要 remount 才会重新加载
  const wasOffline = useRef(false)

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => setMounted(true), 0)
    return () => window.clearTimeout(timer)
  }, [active])

  // 探测 JavBoss 是否可达：跨域 no-cors 请求只关心"能不能连上"（不读响应内容）。
  // 比只看 iframe 的 load 事件可靠——JavBoss 没启动时浏览器错误页同样会触发 load。
  const check = useCallback(async () => {
    setProbe('probing')
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 4000)
    let ok = false
    try {
      await fetch(`${JAVBOSS_URL}/healthz`, { mode: 'no-cors', cache: 'no-store', signal: controller.signal })
      ok = true
    } catch {
      ok = false
    } finally {
      window.clearTimeout(timer)
    }
    if (ok && wasOffline.current) {
      setLoaded(false)
      setReloadKey(k => k + 1)
    }
    wasOffline.current = !ok
    setProbe(ok ? 'online' : 'offline')
  }, [])

  // 第一次切到 JAV 页签时探测一次
  useEffect(() => {
    if (!mounted || probe !== 'idle') return
    const timer = window.setTimeout(() => {
      void check()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [mounted, probe, check])

  // 定时探测：离线时 5 秒重试（启动后自动加载），在线时也每 5 秒复查（JavBoss 崩了能及时回到提示层）
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(check, 5000)
    return () => window.clearInterval(timer)
  }, [active, check])

  // JAV 页签盖住视口时锁住页面滚动，避免底下的媒体库跟着滚
  useEffect(() => {
    if (!active) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [active])

  if (!mounted) return null

  // 手动启动内置 JavBoss：后端会把 javboss-runtime/javboss.exe 拉起来并等它就绪
  const handleStartJavBoss = async () => {
    setStartingJavBoss(true)
    try {
      const status = await startJavBoss()
      if (status?.running) {
        wasOffline.current = true // 让 check() 在线后 remount iframe，离开浏览器错误页
        await check()
      }
    } finally {
      setStartingJavBoss(false)
    }
  }

  const offline = probe === 'offline'
  const showLoading = !offline && !loaded

  return (
    <div className={`fixed inset-x-0 bottom-0 top-14 z-40 flex flex-col bg-white ${active ? '' : 'hidden'}`}>
      {/* 页签内子导航：JavBoss 原页面 / 麻豆视频 / 麻豆模特 */}
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-white/10 bg-[#161823] px-3">
        {JAV_TABS.map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === item.id ? 'bg-white/15 text-white' : 'text-white/45 hover:bg-white/[0.06] hover:text-white/75'
            }`}
          >
            {item.label}
          </button>
        ))}
        <span className="ml-auto text-[11px] text-white/25">
          {tab === 'javboss' ? 'JavBoss 自带界面' : '本地扫描视频 ↔ 资源站作品（只读本地，不访问资源站）'}
        </span>
      </div>

      <div className="relative min-h-0 flex-1">
        <iframe
          key={reloadKey}
          src={JAVBOSS_URL}
          title="JavBoss"
          className={`h-full w-full border-0 bg-white ${tab === 'javboss' ? '' : 'hidden'}`}
          allowFullScreen
          allow="autoplay; fullscreen; clipboard-read; clipboard-write"
          onLoad={() => setLoaded(true)}
        />

        {tab !== 'javboss' && (
          <div className="absolute inset-0 overflow-hidden bg-[#161823]">
            {tab === 'videos' ? <MadouVideosPanel active={active} /> : <MadouModelsPanel active={active} />}
          </div>
        )}

        {tab === 'javboss' && showLoading && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#161823] text-white/60">
            <Spinner />
            <span className="ml-2 text-xs">正在加载 JavBoss…</span>
          </div>
        )}

        {tab === 'javboss' && offline && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#161823] p-4 text-white">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.04] p-6 text-center">
            <WifiOff className="mx-auto mb-3 h-8 w-8 text-white/35" />
            <h3 className="text-base font-semibold">JavBoss 未连接</h3>
            <p className="mt-2 text-xs leading-relaxed text-white/45">
              这个页签内嵌的是 JavBoss 自己的 Web UI（{JAVBOSS_URL}）。
              MediaTube 默认会自动启动项目内置的 JavBoss（javboss-runtime/，端口 8655）；
              如果它还没起来，可以手动启动，或稍等自动重试。
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={handleStartJavBoss}
                disabled={startingJavBoss}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-60"
              >
                {startingJavBoss ? <Spinner /> : <Power className="h-3.5 w-3.5" />}
                启动 JavBoss
              </button>
              <button
                onClick={check}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重新检测
              </button>
              <a
                href={JAVBOSS_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                在新窗口打开
              </a>
            </div>
          </div>
        </div>
        )}
      </div>
    </div>
  )
}
