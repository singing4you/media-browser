// 资源页签的左侧来源栏（参考 JavBoss 的侧边导航）：
// 「国产」= 从源站抓取（麻豆区等），「JAV」= 本地 JAV 资源库（书签脚本 / 粘贴保存的链接），
// 底部是源站设置（只对国产源显示）。将来接新来源只需在这里加一项。
import { Clapperboard, Flame, Globe } from 'lucide-react'

export type CrawlSource = 'cn' | 'jav'

interface CrawlSourceRailProps {
  // 当前源站地址（只用于提示）
  sourceUrl: string
  activeSource: CrawlSource
  onSelectSource: (source: CrawlSource) => void
  onOpenSource: () => void
}

const railButton =
  'flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2.5 text-[11px] font-medium transition-colors'
const activeClass = 'bg-white/[0.1] text-white'
const idleClass = 'text-white/45 hover:bg-white/[0.06] hover:text-white/80'

export function CrawlSourceRail({ sourceUrl, activeSource, onSelectSource, onOpenSource }: CrawlSourceRailProps) {
  return (
    <aside className="flex w-16 shrink-0 flex-col items-center gap-1 border-r border-white/[0.06] bg-[#12131a] px-1.5 py-3 sm:w-20">
      <button
        data-source="cn"
        onClick={() => onSelectSource('cn')}
        className={`${railButton} ${activeSource === 'cn' ? activeClass : idleClass}`}
        title="国产资源：从源站抓取（麻豆区 / 糖心 / JVID 等）"
        aria-current={activeSource === 'cn' ? 'page' : undefined}
      >
        <Flame className={`h-5 w-5 ${activeSource === 'cn' ? 'text-red-400' : ''}`} />
        国产
      </button>

      <button
        data-source="jav"
        onClick={() => onSelectSource('jav')}
        className={`${railButton} ${activeSource === 'jav' ? activeClass : idleClass}`}
        title="JAV 资源库：本地保存的番号与链接（书签脚本 / 粘贴导入）"
        aria-current={activeSource === 'jav' ? 'page' : undefined}
      >
        <Clapperboard className={`h-5 w-5 ${activeSource === 'jav' ? 'text-red-400' : ''}`} />
        JAV
      </button>

      {/* 源站 / 代理只对国产源有意义：JAV 走浏览器自动化（地址固定在脚本里、代理走系统），不显示 */}
      <div className={`mt-auto w-full ${activeSource === 'cn' ? '' : 'hidden'}`}>
        <button
          data-action="source"
          onClick={onOpenSource}
          className={`${railButton} ${idleClass}`}
          title={`源站设置（当前：${sourceUrl || '未配置'}）`}
        >
          <Globe className="h-5 w-5" />
          源站
        </button>
      </div>
    </aside>
  )
}
