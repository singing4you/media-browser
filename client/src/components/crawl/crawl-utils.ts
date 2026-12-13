// 资源爬取页签的纯工具：剪贴板、CSV、时间格式化、角色头像色

// 复制到剪贴板：优先 Clipboard API，非安全上下文（http 局域网访问）回退 textarea
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      area.remove()
      return ok
    } catch {
      return false
    }
  }
}

export function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

// 抓取 / 缓存时间：近期显示相对时间，久了显示具体时刻
export function formatWhen(timestamp: number): string {
  if (!timestamp) return '未知时间'
  const date = new Date(timestamp)
  const diffMs = Date.now() - date.getTime()
  const pad = (n: number) => String(n).padStart(2, '0')
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  if (diffMs < 60_000) return '刚刚'
  if (diffMs < 60 * 60_000) return `${Math.floor(diffMs / 60_000)} 分钟前`
  if (diffMs < 24 * 60 * 60_000) return `${Math.floor(diffMs / 3_600_000)} 小时前`
  if (diffMs < 48 * 60 * 60_000) return `昨天 ${clock}`
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${clock}`
}

export function shortHash(infoHash: string): string {
  if (!infoHash || infoHash.length < 12) return infoHash
  return `${infoHash.slice(0, 8)}…${infoHash.slice(-4)}`
}

// 毫秒 -> 人类可读的时长（批量爬取的已用/剩余时间）
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const totalSeconds = Math.round(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (hours > 0) return `${hours} 小时 ${minutes} 分`
  if (minutes > 0) return `${minutes} 分 ${seconds} 秒`
  return `${seconds} 秒`
}

// 角色头像：取名字首字，配一个稳定的颜色（Tailwind 需要完整类名，不能动态拼接）
const AVATAR_TONES = [
  'bg-rose-500/20 text-rose-300',
  'bg-amber-500/20 text-amber-300',
  'bg-emerald-500/20 text-emerald-300',
  'bg-sky-500/20 text-sky-300',
  'bg-violet-500/20 text-violet-300',
  'bg-teal-500/20 text-teal-300',
  'bg-orange-500/20 text-orange-300',
  'bg-pink-500/20 text-pink-300',
]

export function avatarTone(name: string): string {
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.codePointAt(0)!) % 9973
  return AVATAR_TONES[hash % AVATAR_TONES.length]
}

export function avatarInitial(name: string): string {
  return Array.from(name.trim())[0]?.toUpperCase() || '?'
}
