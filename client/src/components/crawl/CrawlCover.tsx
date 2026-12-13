// 资源封面：统一走后端代理（站点图片有防盗链），加载失败自动重试两次，仍失败则显示占位图标。
// variant='contain'：模糊铺底 + 完整显示原图（源站封面横版/竖版混杂，网格里不裁切更好挑）
import { useState } from 'react'
import { Film } from 'lucide-react'
import { crawlCoverUrl } from '../../api'

interface CrawlCoverProps {
  url: string
  className?: string
  variant?: 'fill' | 'contain'
}

export function CrawlCover({ url, className = '', variant = 'fill' }: CrawlCoverProps) {
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)

  if (!url || failed) {
    return (
      <div className={`flex h-full w-full items-center justify-center text-white/20 ${className}`}>
        <Film className="h-1/4 w-1/4 max-h-8 max-w-8" />
      </div>
    )
  }

  // 加 &retry= 让浏览器重新请求（源站/网络抖动时第一次失败很常见）
  const src = `${crawlCoverUrl(url)}${attempt > 0 ? `&retry=${attempt}` : ''}`
  const handleError = () => {
    if (attempt < 2) window.setTimeout(() => setAttempt((value) => value + 1), 900)
    else setFailed(true)
  }

  if (variant === 'fill') {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={handleError}
        className={`h-full w-full object-cover ${className}`}
      />
    )
  }

  return (
    <div className={`relative h-full w-full overflow-hidden bg-black/50 ${className}`}>
      <img
        src={src}
        alt=""
        aria-hidden
        loading="lazy"
        onError={handleError}
        className="absolute inset-0 h-full w-full scale-110 object-cover opacity-55 blur-xl"
      />
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={handleError}
        className="relative h-full w-full object-contain"
      />
    </div>
  )
}
