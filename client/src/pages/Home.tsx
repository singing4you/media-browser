import { MediaHeader } from '../components/home/MediaHeader'
import { MediaToolbar } from '../components/home/MediaToolbar'
import { MediaGrid } from '../components/home/MediaGrid'
import { TagManagerDialog } from '../components/home/TagManagerDialog'
import { AutoTagDialog } from '../components/home/AutoTagDialog'
import { FeedHome } from '../components/feed/FeedHome'
import { JavBossPanel } from '../components/jav/JavBossPanel'
import { CrawlPanel } from '../components/crawl/CrawlPanel'
import { useMediaStore } from '../lib/MediaContext'

export default function HomePage() {
  const { viewMode, currentTab, tagManagerOpen, setTagManagerOpen, autoTagRequest, closeAutoTag } = useMediaStore()

  // 顶层弹窗（经典界面与推荐流共用、全站唯一）：
  // - 标签管理：头部入口只负责 setTagManagerOpen
  // - AI 自动打标签：右键「AI 自动打标签」等入口只设置 autoTagRequest，这里统一渲染
  // 顺序：AI 弹窗放在标签管理之后 → 后挂载、覆盖在标签管理之上
  const dialogs = (
    <>
      <TagManagerDialog open={tagManagerOpen} onClose={() => setTagManagerOpen(false)} />
      {autoTagRequest && (
        <AutoTagDialog
          open
          kind={autoTagRequest.kind}
          currentFilterPaths={autoTagRequest.paths}
          initialScope="filtered"
          onClose={closeAutoTag}
        />
      )}
    </>
  )

  // JAV 页签：内嵌 JavBoss 自己的 Web UI。组件常驻（切走只是隐藏），
  // 固定覆盖在头部下方，所以下面两套界面在 JAV 页签只需留出占位高度（避免页面滚动）。
  const javPanel = <JavBossPanel active={currentTab === 'jav'} />
  // 资源页签：麻豆区磁力爬取。同样 fixed 覆盖 + 常驻，切走再切回不丢抓取结果。
  const crawlPanel = <CrawlPanel active={currentTab === 'crawl'} />

  // 推荐流（抖音式）界面：无侧边栏，顶部类别选项栏
  if (viewMode === 'feed') {
    return (
      <>
        <FeedHome />
        {dialogs}
        {javPanel}
        {crawlPanel}
      </>
    )
  }

  const isFullscreenTab = currentTab === 'jav' || currentTab === 'crawl'

  return (
    <>
      <div className="bg-[#0f0f0f] text-white min-h-screen">
        <MediaHeader />
        {isFullscreenTab ? (
          // JAV / 资源页签：只留占位，真正的 iframe / 爬取面板由上面的常驻组件渲染
          <div className="h-[calc(100vh-3.5rem)]" />
        ) : (
          <main className="overflow-y-auto custom-scrollbar">
            <MediaToolbar />
            <div className="p-4 md:p-6 max-w-[2200px]">
              <MediaGrid />
            </div>
          </main>
        )}
        {/* 灯箱由共享图库 ImageGallery 渲染（全站唯一实例），这里不再挂第二份 */}
      </div>
      {dialogs}
      {javPanel}
      {crawlPanel}
    </>
  )
}
