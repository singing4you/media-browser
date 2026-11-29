// =============================================================================
// 视频元数据补全：缺失时长/分辨率才探测，缺失封面才截图
// 批量元数据接口与扫描后的后台增强共用，避免两处重复实现
// =============================================================================

import * as db from '../db/index.js'
import { getVideoMetadata, generateThumbnail, hasThumbnail } from './media.js'

// 确保单个视频的时长/分辨率与封面都已就绪（已就绪的项直接跳过，不重复 spawn ffprobe/ffmpeg）
// 返回 { row, metadataUpdated, thumbnailUpdated }；视频不在库中返回 null。
// 探测失败（文件损坏/编码异常）时本轮不尝试截图，返回的 row 仍是旧值，交给下次刷新重试
export async function ensureVideoMetadata(filePath) {
  let row = db.getVideoByPath(filePath)
  if (!row) return null

  let metadataUpdated = false
  let thumbnailUpdated = false

  if (!(row.duration > 0)) {
    const metadata = await getVideoMetadata(filePath)
    if (!metadata) return { row, metadataUpdated, thumbnailUpdated }
    db.updateVideo(filePath, {
      duration: metadata.duration,
      width: metadata.width,
      height: metadata.height,
    })
    row = db.getVideoByPath(filePath)
    metadataUpdated = true
  }

  if (!hasThumbnail(filePath)) {
    try {
      thumbnailUpdated = !!(await generateThumbnail(filePath))
    } catch (err) {
      // generateThumbnail 内部已兜底，这里只防意外异常中断整批补全
      console.error('[VideoMetadata] Thumbnail error:', err)
    }
  }

  return { row, metadataUpdated, thumbnailUpdated }
}
