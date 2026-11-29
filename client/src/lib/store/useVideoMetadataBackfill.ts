// 视频元数据补全：批量拉取时长/缩略图并写回 store（MediaGrid 与推荐流共用）。
// 规则：打开/刷新主页面（文档加载）时，把全库「缺时长或缺封面」的视频都补读一遍；
// SPA 内回退到主页、切换界面不会重新加载文档，模块级标记保持 → 不重跑。
import { useEffect, useRef } from 'react'
import { fetchVideoMetadataBatch } from '../../api'
import { formatDuration, toAbsoluteApiUrl } from '../media-utils'
import type { VideoItem } from '../mappers'

// 每批请求的视频数：配合后端 METADATA_EXTRACTION_CONCURRENCY 限制单次请求耗时
const BATCH_SIZE = 20
// 非本次文档加载（回退/切换界面进入主页）时只补前 200 个，避免每次进主页都全库扫描
const LAZY_SCAN_LIMIT = 200

// 模块级标记：本次文档加载是否已启动过全量补扫。
// SPA 路由切换不会重新加载文档，标记保持 → 回退到主页不重跑；只有 F5 / 重新打开页面才会重置
let documentFullScanStarted = false

export function useVideoMetadataBackfill(
  videos: VideoItem[],
  enabled: boolean,
  updateVideoMetadata: (videoPath: string, updates: Partial<VideoItem>) => void,
) {
  const fetchedPathsRef = useRef<Set<string>>(new Set())
  const isFetchingRef = useRef(false)
  // 挂载时决定本轮是否全量补扫，组件生命周期内保持不变（全量模式会分批取到没有缺失项为止）
  const fullScanRef = useRef(!documentFullScanStarted)

  useEffect(() => {
    if (!enabled) return
    const isFullScan = fullScanRef.current
    if (isFullScan) documentFullScanStarted = true

    const fetchMissingMetadata = async () => {
      isFetchingRef.current = true
      try {
        // 全量模式循环取批直到没有缺失项；非全量模式只取一批
        while (true) {
          const scope = isFullScan ? videos : videos.slice(0, LAZY_SCAN_LIMIT)
          const batchPaths = scope
            .filter(v => !v.metadataLoaded || !v.hasThumbnail)
            .map(v => v.path)
            .filter(p => !fetchedPathsRef.current.has(p))
            .slice(0, BATCH_SIZE)
          if (batchPaths.length === 0) break
          // 先登记再请求：无结果（文件损坏等）的视频本次会话不再重复请求，下次刷新再试
          for (const p of batchPaths) fetchedPathsRef.current.add(p)

          const metaMap = await fetchVideoMetadataBatch(batchPaths)
          for (const [p, meta] of Object.entries(metaMap)) {
            if (!meta) continue
            const updates: Partial<VideoItem> = {
              duration: formatDuration(meta.duration),
              durationSeconds: meta.duration,
              metadataLoaded: true,
              hasThumbnail: !!meta.thumbnail,
            }
            if (meta.thumbnail) updates.thumbnail = toAbsoluteApiUrl(meta.thumbnail)
            updateVideoMetadata(p, updates)
          }
          if (!isFullScan) break
        }
      } catch (err) {
        console.error('Batch metadata fetch failed:', err)
      } finally {
        isFetchingRef.current = false
      }
    }

    if (!isFetchingRef.current) fetchMissingMetadata()
  }, [videos, enabled, updateVideoMetadata])
}
