// 资源页签的左侧来源栏（参考 JavBoss 的侧边导航）：目前只有「国产」一个可用来源，
// 「JAV」跳到已有的 JAV 页签（JavBoss），底部是源站设置。将来接新来源只需在这里加一项。
import { Clapperboard, Flame, Globe } from 'lucide-react'

interface CrawlSourceRailProps {
  // 当前源站地址（只用于提示）
  sourceUrl: string
  onOpenJav: () => void
  onOpenSource: () => void
}

const railButton =
  'flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-[11px] font-medium transition-colors'

export function CrawlSourceRail({ sourceUrl, onOpenJav, onOpenSource }: CrawlSourceRailProps) {
  return (
    <aside className="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-white/[0.06] bg-[#12131a] px-1.5 py-3 sm:w-20">
      <button
        className={`${railButton} bg-white/[0.1] text-white`}
        title="国产资源（麻豆区 / 糖心 / JVID 等）"
        aria-current="page"
      >
        <Flame className="h-5 w-5 text-red-400" />
        国产
      </button>

      <button
        onClick={onOpenJav}
        className={`${railButton} text-white/45 hover:bg-white/[0.06] hover:text-white/80`}
        title="JAV 资源在「JAV」页签（JavBoss）里浏览与播放，点击前往"
      >
        <Clapperboard className="h-5 w-5" />
        JAV
      </button>

      <div className="mt-auto w-full">
        <button
          data-action="source"
          onClick={onOpenSource}
          className={`${railButton} text-white/45 hover:bg-white/[0.06] hover:text-white/80`}
          title={`源站设置（当前：${sourceUrl || '未配置'}）`}
        >
          <Globe className="h-5 w-5" />
          源站
        </button>
      </div>
    </aside>
  )
}
