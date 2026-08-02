import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import config from '../config.js'
import * as db from '../db/index.js'
import { walkDirAsync, VIDEO_EXTS } from '../utils/mediaFiles.js'
import { getVideoMetadata } from './media.js'

let ffprobeAvailable = false
try {
  execSync('ffprobe -version', { stdio: 'ignore' })
  ffprobeAvailable = true
} catch {
  console.warn('[Scanner] ffprobe not found, metadata extraction disabled')
}

let scanInProgress = false
let scanStatus = {
  running: false,
  progress: 0,
  currentRoot: null,
  totalFiles: 0,
  scannedFiles: 0,
  added: 0,
  removed: 0,
  updated: 0,
  lastScanTime: null,
  error: null,
}

export function getScanStatus() {
  return scanStatus
}

export async function extractAllMissingMetadata() {
  if (!ffprobeAvailable) return { extracted: 0, failed: 0 }
  const missing = db.getVideos().filter(f => !f.duration || f.duration <= 0)
  let extracted = 0
  let failed = 0

  const limit = config.metadataExtractionConcurrency
  for (let i = 0; i < missing.length; i += limit) {
    const batch = missing.slice(i, i + limit)
    const results = await Promise.allSettled(batch.map(async f => {
      const metadata = await getVideoMetadata(f.path)
      if (!metadata) return false
      db.updateVideo(f.path.replace(/\\/g, '/'), {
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
  return { extracted, failed }
}

export async function syncWithDatabase(mediaPaths) {
  if (scanInProgress) return { added: 0, removed: 0, updated: 0, total: 0, status: 'already_scanning' }
  scanInProgress = true
  scanStatus = { ...scanStatus, running: true, progress: 0, error: null, lastScanTime: new Date().toISOString() }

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
      scannedRoots.push(rootPath.replace(/\\/g, '/').replace(/\/+$/, '') + '/')
      scanStatus.currentRoot = rootPath
      const files = await walkDirAsync(rootPath)
      diskFiles.push(...files)
      scanStatus.totalFiles = diskFiles.length
    }

    // 第二阶段：一个事务内完成增删改（要么全部生效，要么全部回滚）
    let addedCount = 0
    let removedCount = 0
    let updatedCount = 0
    let removedFolderMetaCount = 0
    const seenPaths = new Set()

    db.runTransaction(() => {
      for (const file of diskFiles) {
        const normalizedPath = file.path.replace(/\\/g, '/')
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

        scanStatus.scannedFiles++
        scanStatus.progress = diskFiles.length ? scanStatus.scannedFiles / diskFiles.length : 1
      }

      // 清理已消失的文件：仅限本次扫描成功的根目录之下
      const sweep = (rows, deleteFn) => {
        for (const row of rows) {
          const p = row.path.replace(/\\/g, '/')
          if (seenPaths.has(p)) continue      // disk（seenPaths） 中如果有数据库条目 p， 就保留

          // 如果没有扫描到数据库条目 p 对应的这个文件
          // 并且扫描的目录中，包含了p所在的目录，就说明p被删掉了，就删除数据库记录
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

    scanStatus.added = addedCount
    scanStatus.removed = removedCount
    scanStatus.updated = updatedCount
    return { added: addedCount, removed: removedCount, updated: updatedCount, removedFolders: removedFolderMetaCount, total: diskFiles.length }
  } catch (err) {
    scanStatus.error = err.message
    throw err
  } finally {
    scanInProgress = false
    scanStatus.running = false
  }
}
// 完整同步：文件扫描 + 缺失元数据提取（启动自动同步和手动 scan 接口共用）
export async function runFullSync() {
  const result = await syncWithDatabase(config.mediaPaths)
  const metadata = await extractAllMissingMetadata()
  return { ...result, metadata }
}
// =============================================================================
// 自动同步（启动后执行）
// =============================================================================

export async function autoSyncFilesystem() {
  try {
    console.log('[AutoSync] Starting filesystem sync...');
    const result = await runFullSync();
    console.log(`[AutoSync] Done: ${result.added} added, ${result.removed} removed, ${result.updated} updated, ${result.removedFolders} orphan folder meta removed, ${result.total} total`);
    console.log(`[AutoSync] Metadata: ${result.metadata.extracted} extracted, ${result.metadata.failed} failed`);
  } catch (err) {
    // 打印完整 Error（含堆栈），err.message 无法定位错误来源
    console.error('[AutoSync] Error:', err);
  }
}
