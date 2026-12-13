// =============================================================================
// 批量爬取（「一键爬取全部角色」）：逐个角色慢慢抓，已抓过的自动跳过。
// 单角色串行 + 每个角色之间随机等待 4~8 秒，避免请求过密被源站封 IP；
// 可随时停止（当前角色抓完后停）。每抓 20 个角色自动导出一次仓库数据。
// =============================================================================

import {
  crawlTag,
  describeNetworkError,
  getCrawlRoles,
  getLoadedRoles,
  getMoreCrawlRoles,
  readTagCache,
  saveTagCache,
} from './madouqu.js'
import { exportCrawlLibrary } from './crawl-export.js'

const ROLE_DELAY_MIN = 4_000
const ROLE_DELAY_MAX = 8_000
const EXPORT_EVERY = 20
const MAX_CONSECUTIVE_ERRORS = 8

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let bulk = null

function snapshot() {
  if (!bulk) {
    return {
      status: 'idle',
      total: 0,
      done: 0,
      skipped: 0,
      videos: 0,
      magnets: 0,
      errors: [],
      current: null,
      startedAt: 0,
      elapsedMs: 0,
      etaMs: 0,
      lastExport: null,
    }
  }
  const elapsedMs = bulk.startedAt ? Date.now() - bulk.startedAt : 0
  const remaining = Math.max(0, bulk.total - bulk.done)
  // 用「实际抓过的角色」的平均耗时估算（跳过缓存的角色几乎不耗时，不能算进去）
  const perRole = bulk.crawledRoles > 0 ? bulk.roleDurationMs / bulk.crawledRoles : (ROLE_DELAY_MIN + ROLE_DELAY_MAX) / 2 + 2_000
  return {
    status: bulk.status,
    total: bulk.total,
    done: bulk.done,
    skipped: bulk.skipped,
    videos: bulk.videos,
    magnets: bulk.magnets,
    errors: bulk.errors.slice(-20),
    errorCount: bulk.errors.length,
    current: bulk.current ? { ...bulk.current } : null,
    startedAt: bulk.startedAt,
    elapsedMs,
    etaMs: remaining * perRole,
    lastExport: bulk.lastExport,
  }
}

export function getBulkStatus() {
  return snapshot()
}

/** 启动批量爬取（已在跑就直接返回当前状态）。refresh=true 时不跳过已缓存角色 */
export async function startBulkCrawl({ refresh = false } = {}) {
  if (bulk?.status === 'running') return snapshot()

  // 确保拿到完整的热门角色列表（有缓存时是秒回；失败则用已有缓存）
  await getCrawlRoles()
  await getMoreCrawlRoles()
  const roles = getLoadedRoles().filter((role) => role.count > 0)

  bulk = {
    status: 'running',
    total: roles.length,
    done: 0,
    skipped: 0,
    videos: 0,
    magnets: 0,
    errors: [],
    current: null,
    startedAt: Date.now(),
    crawledRoles: 0,
    roleDurationMs: 0,
    stopRequested: false,
    lastExport: null,
  }
  console.log(`[Crawl] 开始批量爬取：${roles.length} 个角色（每个间隔 4~8 秒）`)
  void runBulk(roles, refresh)
  return snapshot()
}

/** 请求停止：当前角色抓完后退出 */
export function stopBulkCrawl() {
  if (!bulk || bulk.status !== 'running') return snapshot()
  bulk.stopRequested = true
  return snapshot()
}

async function runBulk(roles, refresh) {
  let consecutiveErrors = 0
  try {
    for (const role of roles) {
      if (bulk.stopRequested) {
        bulk.status = 'stopped'
        break
      }
      const roleStartedAt = Date.now()

      // 已抓过的角色直接跳过，不额外等待
      if (!refresh) {
        const cached = readTagCache(role.id)
        if (cached) {
          bulk.done += 1
          bulk.skipped += 1
          continue
        }
      }

      bulk.current = { id: role.id, name: role.name, done: 0, total: role.count || 0 }
      try {
        const result = await crawlTag(role, {
          onProgress: ({ done, total }) => {
            if (bulk.current) {
              bulk.current.done = done
              bulk.current.total = total
            }
          },
        })
        saveTagCache(role, result)
        bulk.videos += result.videos.length
        bulk.magnets += result.videos.reduce((sum, video) => sum + video.magnets.length, 0)
        consecutiveErrors = 0
        console.log(`[Crawl] 批量：${role.name} 完成（${result.videos.length} 个作品）`)
      } catch (error) {
        consecutiveErrors += 1
        const reason = describeNetworkError(error)
        bulk.errors.push({ role: role.name, error: reason })
        console.error(`[Crawl] 批量：${role.name} 失败：`, error)
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          bulk.status = 'error'
          bulk.error = `连续 ${consecutiveErrors} 个角色失败（${reason}），已停止`
          break
        }
      }

      bulk.done += 1
      bulk.current = null
      bulk.crawledRoles += 1

      if (bulk.done % EXPORT_EVERY === 0) {
        try {
          bulk.lastExport = exportCrawlLibrary()
        } catch (error) {
          console.error('[Crawl] 自动导出失败：', error)
        }
      }

      await sleep(ROLE_DELAY_MIN + Math.floor(Math.random() * (ROLE_DELAY_MAX - ROLE_DELAY_MIN)))
      // 单角色耗时（含爬取 + 间隔），用于估算剩余时间
      bulk.roleDurationMs += Date.now() - roleStartedAt
    }
  } finally {
    if (bulk.status === 'running') bulk.status = 'done'
    bulk.current = null
    try {
      bulk.lastExport = exportCrawlLibrary()
    } catch (error) {
      console.error('[Crawl] 收尾导出失败：', error)
    }
    console.log(`[Crawl] 批量结束：${bulk.status}，${bulk.done}/${bulk.total} 个角色`)
  }
}
