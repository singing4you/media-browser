// 资源页签：选角色 → 一键抓取该角色在源站上的全部作品磁力链接与封面 → 封面网格里挑选 / 复制 / 导出。
// 抓取全部在后端完成（源站有 Cloudflare，浏览器直接 fetch 会被 CORS/防盗链挡住），
// 本组件只负责角色选择、轮询进度和结果渲染。
// 与 JavBossPanel 一样是 fixed 覆盖层：切走只是 hidden，不卸载（抓取结果和选择状态都保留）。
// 角色列表只在第一次切到本页签时才拉（见 useCrawl 的 active 参数），不影响首屏。
import { useEffect, useState } from 'react'
import { useMediaStore } from '../../lib/MediaContext'
import { useCrawl } from '../../lib/store/useCrawl'
import { exportCrawlLibrary } from '../../api'
import { CrawlSourceRail } from './CrawlSourceRail'
import { CrawlRoleGrid } from './CrawlRoleGrid'
import { CrawlResults } from './CrawlResults'
import { CrawlSourceDialog } from './CrawlSourceDialog'
import { CrawlBulkBar } from './CrawlBulkBar'

export function CrawlPanel({ active }: { active: boolean }) {
  const { setTab } = useMediaStore()
  const crawl = useCrawl(active)
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false)
  // 批量状态条：用户点「收起」后按本次任务的 startedAt 记住，新任务开始会重新出现
  const [bulkBarClosedFor, setBulkBarClosedFor] = useState(0)
  const [exportNote, setExportNote] = useState('')
  const { selectedRole } = crawl
  const bulk = crawl.bulk
  const showBulkBar = Boolean(bulk && bulk.status !== 'idle' && bulkBarClosedFor !== bulk.startedAt)

  // 面板盖住视口时锁住底层页面滚动（与 JavBossPanel 一致）
  useEffect(() => {
    if (!active) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [active])

  return (
    <div className={`fixed inset-x-0 bottom-0 top-14 z-40 flex bg-[#161823] text-white ${active ? '' : 'hidden'}`}>
      <CrawlSourceRail
        sourceUrl={crawl.rolesMeta.sourceUrl}
        onOpenJav={() => setTab('jav')}
        onOpenSource={() => setSourceDialogOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {showBulkBar && bulk && (
          <CrawlBulkBar
            bulk={bulk}
            notice={exportNote}
            onStop={() => void crawl.stopBulk()}
            onStart={() => void crawl.startBulk()}
            onClose={() => setBulkBarClosedFor(bulk.startedAt)}
            onExport={() => {
              void exportCrawlLibrary().then((result) => {
                setExportNote(result ? `已导出 ${result.roles} 个角色 / ${result.magnets} 条磁力` : '导出失败')
                window.setTimeout(() => setExportNote(''), 5000)
              })
            }}
          />
        )}

        <div className="min-w-0 flex-1 overflow-y-auto custom-scrollbar">
          {selectedRole ? (
            // key 随角色变化：换角色时选择、筛选、滚动位置全部重置
            <CrawlResults
              key={selectedRole.id || selectedRole.name}
              role={selectedRole}
              job={crawl.job}
              videos={crawl.videos}
              running={crawl.running}
              error={crawl.error}
              onBack={() => crawl.selectRole(null)}
              onStart={crawl.run}
            />
          ) : (
            <CrawlRoleGrid
              roles={crawl.roles}
              loading={crawl.rolesLoading}
              loadingMore={crawl.rolesLoadingMore}
              error={crawl.rolesError}
              meta={crawl.rolesMeta}
              onSelect={crawl.selectRole}
              onRefresh={() => void crawl.loadRoles(true)}
              onOpenSource={() => setSourceDialogOpen(true)}
              bulkRunning={bulk?.status === 'running'}
              bulkStarting={crawl.bulkStarting}
              onStartBulk={() => void crawl.startBulk()}
              onExport={async () => (await exportCrawlLibrary()) ?? null}
              titleSearch={crawl.titleSearch}
              titleSearching={crawl.titleSearching}
              titleSearchError={crawl.titleSearchError}
              onSearchTitles={(text) => void crawl.searchTitles(text)}
              onClearTitleSearch={crawl.clearTitleSearch}
            />
          )}
        </div>
      </div>

      {sourceDialogOpen && (
        <CrawlSourceDialog
          proxy={crawl.rolesMeta.proxy}
          onClose={() => setSourceDialogOpen(false)}
          onSaved={crawl.reloadForNewSource}
        />
      )}
    </div>
  )
}
