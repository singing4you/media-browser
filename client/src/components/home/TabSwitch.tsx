// 视频 / 图片 / JAV / 资源 Tab 切换（经典界面 MediaHeader 与推荐流 FeedHeader 共用）：
// 中性白色高亮，在 #0f0f0f 与 #161823 两种深色容器里都自然显示。
// JAV 页签内嵌 JavBoss 自己的 Web UI（见 components/jav/JavBossPanel.tsx）；
// 资源页签是麻豆区磁力链接爬取（见 components/crawl/CrawlPanel.tsx）。
import { Clapperboard, Film, Image as ImageIcon, Magnet } from 'lucide-react'
import { useMediaStore } from '../../lib/MediaContext'

const TABS = [
  { id: 'videos', icon: Film, label: '视频', title: '视频' },
  { id: 'images', icon: ImageIcon, label: '图片', title: '图片' },
  { id: 'jav', icon: Clapperboard, label: 'JAV', title: 'JAV（内嵌 JavBoss）' },
  { id: 'crawl', icon: Magnet, label: '资源', title: '资源爬取（麻豆区磁力链接）' },
] as const

export function TabSwitch({ compact = false }: { compact?: boolean }) {
  const { currentTab, setTab } = useMediaStore()

  return (
    <div className="flex items-center bg-white/[0.05] rounded-lg p-0.5 shrink-0">
      {TABS.map(({ id, icon: Icon, label, title }) => (
        <button
          key={id}
          onClick={() => setTab(id)}
          title={title}
          aria-pressed={currentTab === id}
          className={`${compact ? 'px-2.5' : 'px-3'} py-1.5 rounded-md text-xs font-medium transition-all duration-200 flex items-center gap-1.5 ${
            currentTab === id
              ? 'bg-white/[0.1] text-white'
              : 'text-white/40 hover:text-white/70'
          }`}
        >
          <Icon className="w-3 h-3" />
          {!compact && label}
        </button>
      ))}
    </div>
  )
}
