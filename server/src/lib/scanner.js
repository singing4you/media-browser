import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import normalizePath from 'normalize-path'
import config from '../config.js'
import * as db from '../db/index.js'
import { walkDirAsync, VIDEO_EXTS, getVideoMetadata, generateThumbnail } from './media.js'


// -----------------------------------------------------------------------------
// ffprobe 可用性检测：缺失时跳过元数据提取，仅保留文件同步
// -----------------------------------------------------------------------------
let ffprobeAvailable = false
try {
  execSync('ffprobe -version', { stdio: 'ignore' })
  ffprobeAvailable = true
} catch {
  console.warn('[Scanner] ffprobe not found, metadata extraction disabled')
}

// -----------------------------------------------------------------------------
// 扫描状态：单飞标记（防止并发扫描）
// -----------------------------------------------------------------------------
let scanInProgress = false

// -----------------------------------------------------------------------------
// 磁盘同步：遍历媒体根目录 → 事务内增删改数据库 → 触发后台增强
// 未扫描到的根目录（如移动硬盘未挂载）下的记录不参与清理，防批量误删
// -----------------------------------------------------------------------------
export async function syncWithDatabase(mediaPaths = config.mediaPaths) {
  if (scanInProgress) return { added: 0, removed: 0, updated: 0, total: 0, status: 'already_scanning' }
  scanInProgress = true

  try {
    // 第一阶段：遍历磁盘（异步 IO），收集文件清单。
    // 记录实际扫描成功的根目录：未扫描的根（如移动硬盘未挂载）下的记录不参与清理，
    // 防止磁盘暂时离线导致数据库记录被批量误删
    const scannedRoots = []
    const diskFiles = []
    for (const rootPath of mediaPaths) {
      if (!fs.existsSync(rootPath)) {
        console.warn('[Scanner] 根目录不可访问，跳过:', rootPath)
        continue
      }
      scannedRoots.push(normalizePath(rootPath, true) + '/')
      const files = await walkDirAsync(rootPath)
      diskFiles.push(...files)
    }

    // 第二阶段：一个事务内完成增删改（要么全部生效，要么全部回滚）
    let addedCount = 0
    let removedCount = 0
    let updatedCount = 0
    let removedFolderMetaCount = 0
    const seenPaths = new Set()

    db.runTransaction(() => {
      for (const file of diskFiles) {
        const normalizedPath = normalizePath(file.path)
        seenPaths.add(normalizedPath)

        // 录入数据库
        const isVideo = VIDEO_EXTS.includes(path.extname(normalizedPath).toLowerCase())
        const existingFile = isVideo ? db.getVideoByPath(normalizedPath) : db.getImageByPath(normalizedPath)
        if (!existingFile) {
          const create = isVideo ? db.createVideo : db.createImage
          create({ name: file.name, path: normalizedPath, size: file.stat.size })
          addedCount++
        } else if (existingFile.size !== file.stat.size) {
          const update = isVideo ? db.updateVideo : db.updateImage
          update(normalizedPath, { size: file.stat.size })
          updatedCount++
        }
      }

      // 清理已消失的文件：仅限本次扫描成功的根目录之下
      // （磁盘上已不存在、且其目录属于扫描范围 → 数据库记录失效，删除）
      const sweep = (rows, deleteFn) => {
        for (const row of rows) {
          const p = normalizePath(row.path)
          if (seenPaths.has(p)) continue
          if (scannedRoots.some(root => p.startsWith(root))) {
            deleteFn(p)
            removedCount++
          }
        }
      }
      sweep(db.getVideos(), db.deleteVideo)
      sweep(db.getImages(), db.deleteImage)

      // 文件清理之后再清目录元数据：image_files 中已无任何图片的目录，其 tags 一并删除
      removedFolderMetaCount = db.deleteOrphanFolderMetas(scannedRoots)
    })

    // 后台增强（fire-and-forget，不阻塞本次同步返回）：补提缺失元数据 → 生成全部视频封面
    ;(async () => {
      try {
        // 补提缺失时长/分辨率的视频元数据（无 ffprobe 时跳过）
        const limit = config.metadataExtractionConcurrency
        let extracted = 0
        let failed = 0
        if (ffprobeAvailable) {
          const missing = db.getVideos().filter(f => !f.duration || f.duration <= 0)
          for (let i = 0; i < missing.length; i += limit) {
            const batch = missing.slice(i, i + limit)
            const results = await Promise.allSettled(batch.map(async f => {
              const metadata = await getVideoMetadata(f.path)
              if (!metadata) return false
              db.updateVideo(normalizePath(f.path), {
                duration: metadata.duration,
                width: metadata.width,
                height: metadata.height,
              })
              return true
            }))
            for (const r of results) {
              if (r.status === 'fulfilled' && r.value) extracted++
              else failed++
            }
          }
        }
        console.log(`[AutoSync] Metadata: ${extracted} extracted, ${failed} failed`)

        // 为全部视频生成封面（含刚补提元数据的新文件）
        const videos = db.getVideos()
        for (let i = 0; i < videos.length; i += limit) {
          await Promise.all(videos.slice(i, i + limit).map(v => generateThumbnail(v.path)))
        }
        console.log('[AutoSync] Covers: thumbnail pass done')
      } catch (err) {
        // 打印完整 Error（含堆栈），err.message 无法定位错误来源
        console.error('[AutoSync] Background enrichment error:', err)
      }
    })()
    return { added: addedCount, removed: removedCount, updated: updatedCount, removedFolders: removedFolderMetaCount, total: diskFiles.length }
  } finally {
    scanInProgress = false
  }
}

