// 资源页签 · 源站设置：资源站换域名 / 镜像时随时替换地址（保存即生效，不用重启）。
// 保存前可以「测试连接」确认新地址是同一个类型的资源站；每个源站的角色与结果缓存互相独立。
import { useEffect, useState } from 'react'
import { CheckCircle2, ChevronDown, Globe, TriangleAlert, X } from 'lucide-react'
import { fetchSettings, updateSettings, testCrawlSource } from '../../api'
import type { CrawlProxyStatus, CrawlSourceProbe } from '../../api/types'
import { useBackdropDismiss } from '../../lib/useBackdropDismiss'
import { Spinner } from '../home/Spinner'

const DEFAULT_SOURCE = 'https://madouqu4.shop'

interface CrawlSourceDialogProps {
  // 当前生效的代理（来自角色列表响应）
  proxy?: CrawlProxyStatus
  onClose: () => void
  // 保存成功后的回调：外层刷新角色列表并清空当前结果
  onSaved: () => void | Promise<void>
}

export function CrawlSourceDialog({ proxy, onClose, onSaved }: CrawlSourceDialogProps) {
  const { backdropProps, dialogProps } = useBackdropDismiss(onClose)
  const [url, setUrl] = useState(DEFAULT_SOURCE)
  const [extraHosts, setExtraHosts] = useState('')
  const [proxyMode, setProxyMode] = useState<'auto' | 'direct' | 'custom'>('auto')
  const [proxyUrl, setProxyUrl] = useState('')
  const [advanced, setAdvanced] = useState(false)
  const [testing, setTesting] = useState(false)
  const [probe, setProbe] = useState<CrawlSourceProbe | null>(null)
  const [probeError, setProbeError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  // 读当前配置（设置接口失败时保留默认值）
  useEffect(() => {
    let cancelled = false
    void fetchSettings().then((settings) => {
      if (cancelled || !settings) return
      if (settings.crawlSourceUrl) setUrl(settings.crawlSourceUrl)
      setExtraHosts(settings.crawlCoverHosts || '')
      const configured = String(settings.crawlProxyUrl || 'auto').trim()
      if (configured === 'direct') {
        setProxyMode('direct')
      } else if (configured && configured !== 'auto') {
        setProxyMode('custom')
        setProxyUrl(configured)
      } else {
        setProxyMode('auto')
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleTest = async () => {
    setTesting(true)
    setProbe(null)
    setProbeError('')
    try {
      setProbe(await testCrawlSource(url.trim()))
    } catch (err) {
      setProbeError(err instanceof Error ? err.message : '连接失败')
    } finally {
      setTesting(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setSaveError('')
    try {
      await updateSettings({
        crawlSourceUrl: url.trim(),
        crawlCoverHosts: extraHosts,
        crawlProxyUrl: proxyMode === 'custom' ? proxyUrl.trim() || 'auto' : proxyMode,
      })
      await onSaved()
      onClose()
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      data-source-dialog
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      {...backdropProps}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#1e1f29] p-5 shadow-2xl"
        {...dialogProps}
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <Globe className="h-4 w-4 text-red-400" />
            源站设置
          </h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-white/40 transition-colors hover:bg-white/10 hover:text-white/80"
            title="关闭（Esc）"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="mt-4 block text-xs font-medium text-white/60">源站地址</label>
        <input
          value={url}
          onChange={(event) => {
            setUrl(event.target.value)
            setProbe(null)
            setProbeError('')
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void handleTest()
          }}
          placeholder="https://madouqu4.shop"
          spellCheck={false}
          className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm outline-none transition-colors placeholder:text-white/25 focus:border-red-500/50"
        />
        <p className="mt-1.5 text-[11px] leading-relaxed text-white/30">
          资源站换域名或镜像时改这里，保存即生效。角色列表与抓取结果按源站分别缓存，切换后需要重新抓取。
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            onClick={() => void handleTest()}
            disabled={testing || !url.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {testing && <Spinner />}
            {testing ? '测试中…' : '测试连接'}
          </button>
          <button
            onClick={() => setUrl(DEFAULT_SOURCE)}
            className="rounded-lg px-2 py-1.5 text-[11px] text-white/40 transition-colors hover:bg-white/[0.06] hover:text-white/70"
          >
            恢复默认
          </button>
        </div>

        {probe && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[11px] leading-relaxed text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              连接成功：源站共 {probe.siteTotal} 个角色标签，延迟 {probe.latencyMs}ms
              {probe.sample.length > 0 ? `（示例：${probe.sample.map((role) => role.name).join('、')}）` : ''}
            </span>
          </div>
        )}
        {probeError && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-300">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>连接失败：{probeError}</span>
          </div>
        )}

        {/* 网络代理：源站经境外线路，走本机代理通常更快，也能避免源站封家里的 IP */}
        <div className="mt-4">
          <label className="block text-xs font-medium text-white/60">网络代理</label>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <select
              value={proxyMode}
              onChange={(event) => setProxyMode(event.target.value as 'auto' | 'direct' | 'custom')}
              className="rounded-xl border border-white/10 bg-[#1e1f29] px-2.5 py-2 text-xs text-white/80 outline-none focus:border-red-500/50"
            >
              <option value="auto">自动（环境变量 / 系统代理）</option>
              <option value="direct">直连（不走代理）</option>
              <option value="custom">自定义代理地址</option>
            </select>
            {proxyMode === 'custom' && (
              <input
                value={proxyUrl}
                onChange={(event) => setProxyUrl(event.target.value)}
                placeholder="http://127.0.0.1:7890"
                spellCheck={false}
                className="min-w-[220px] flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs outline-none transition-colors placeholder:text-white/25 focus:border-red-500/50"
              />
            )}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-white/30">
            当前生效：{proxy?.active ? `${proxy.url}（${proxy.source === 'system' ? '系统代理' : proxy.source === 'env' ? '环境变量' : '手动设置'}）` : '直连'}
            。「自动」会先读 HTTPS_PROXY 环境变量，再读 Windows 系统代理；只支持 HTTP 代理（如 127.0.0.1:7890）。
          </p>
        </div>

        <button
          onClick={() => setAdvanced((value) => !value)}
          className="mt-4 flex items-center gap-1 text-[11px] text-white/40 transition-colors hover:text-white/70"
        >
          <ChevronDown className={`h-3 w-3 transition-transform ${advanced ? 'rotate-180' : ''}`} />
          高级：额外封面域名
        </button>
        {advanced && (
          <div className="mt-2">
            <input
              value={extraHosts}
              onChange={(event) => setExtraHosts(event.target.value)}
              placeholder="例如：img2.example.com, cdn.example.net"
              spellCheck={false}
              className="w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs outline-none transition-colors placeholder:text-white/25 focus:border-red-500/50"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-white/30">
              封面默认只允许代理抓取结果里出现过的图片域名（防滥用）。只有图片 CDN 换了新域名、又还没抓到新封面时才需要手填，逗号分隔。
            </p>
          </div>
        )}

        {saveError && <p className="mt-3 text-[11px] text-red-300">{saveError}</p>}

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg px-3.5 py-2 text-xs text-white/55 transition-colors hover:bg-white/[0.06] hover:text-white/85"
          >
            取消
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving || !url.trim()}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving && <Spinner />}
            {saving ? '保存中…' : '保存并切换'}
          </button>
        </div>
      </div>
    </div>
  )
}
