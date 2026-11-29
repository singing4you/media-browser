// =============================================================================
// AI 自动打标签：LLM 建议（不落库，前端确认后再走 batch-add）+ 连通性测试
// =============================================================================

import normalizePath from 'normalize-path'
import * as db from '../db/index.js'
import { isPathAllowed } from '../lib/media.js'
import { testLlmConnection } from '../lib/llm.js'
import { suggestTagsForFiles } from '../lib/auto-tag.js'

// 单次最多建议的文件数：prompt 体积 / 模型输出上限 / 前端一次确认的可读性综合权衡
const MAX_SUGGEST_FILES = 50

export default function (app) {
  // 为一组「已在库中的视频 / 图片文件夹」生成标签建议；LLM 未配置/上游失败统一 502（不是 500 裸崩）
  // type 缺省为 video（兼容旧前端）；显式传非法值直接 400，避免静默打错标签体系
  app.post('/api/auto-tag/suggest', async (req, res) => {
    const { paths, tags, allowNewTags, type } = req.body || {}
    const targetType = type === undefined || type === null || type === '' ? 'video' : type
    if (targetType !== 'video' && targetType !== 'image') {
      return res.status(400).json({ success: false, error: "type 必须是 'video' 或 'image'" })
    }
    const isImage = targetType === 'image'

    // 入参校验：只接受非空、≤50 的路径数组
    if (!Array.isArray(paths) || paths.length === 0) {
      return res.status(400).json({ success: false, error: 'paths 必须是非空数组' })
    }
    if (paths.length > MAX_SUGGEST_FILES) {
      return res.status(400).json({ success: false, error: `paths 最多 ${MAX_SUGGEST_FILES} 个` })
    }

    // 业务校验：逐个确认路径在媒体目录内、且是库中已有的视频 / 有图片的文件夹；不合法的收集进 errors 跳过
    const errors = []
    const files = []
    for (const rawPath of paths) {
      const filePath = typeof rawPath === 'string' ? rawPath : ''
      if (!filePath) {
        errors.push({ path: rawPath, error: '路径必须是非空字符串' })
        continue
      }
      if (!isPathAllowed(filePath)) {
        errors.push({ path: filePath, error: '路径不在媒体目录内' })
        continue
      }
      if (isImage) {
        // 图片文件夹没有独立记录：以「目录下有图片」作为在库判断；name 取目录末级名
        if (db.getImagesByFolder(filePath).length === 0) {
          errors.push({ path: filePath, error: '图片文件夹不在库中' })
          continue
        }
        const normalized = normalizePath(filePath)
        files.push({ path: filePath, name: normalized.split('/').pop() || normalized })
        continue
      }
      const row = db.getVideoByPath(filePath)
      if (!row) {
        errors.push({ path: filePath, error: '视频不在库中' })
        continue
      }
      files.push({ path: row.path, name: row.name })
    }
    if (files.length === 0) {
      return res.status(400).json({
        success: false,
        error: isImage ? '没有可处理的合法图片文件夹路径' : '没有可处理的合法视频路径',
        errors,
      })
    }

    // 客户端断开：立刻 abort 上游 LLM 请求，避免继续消耗 token / 占用连接。
    // 注意必须监听 res（响应流）而不是 req：Node ≥16 的 req 'close' 在请求体读完后就立即触发，
    // 会把正常的 LLM 请求也 abort 掉（已实测）；res 'close' + writableEnded 才是「响应未完成就断开」。
    const controller = new AbortController()
    let clientClosed = false
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true
        controller.abort()
      }
    })

    try {
      const candidateTags = (Array.isArray(tags) ? tags : [])
        .map(tag => (typeof tag === 'string' ? tag.trim() : ''))
        .filter(Boolean)
      const { results, usage } = await suggestTagsForFiles({
        files,
        candidateTags,
        allowNewTags: allowNewTags === true,
        targetType,
        signal: controller.signal,
      })
      res.json({ success: true, results, errors, ...(usage ? { usage } : {}) })
    } catch (err) {
      if (clientClosed) return // 客户端已断开，响应无处可写
      // 打印完整 Error（含堆栈）；错误信息已抹掉 API Key，见 lib/llm.js
      console.error('[AutoTag] 生成标签建议失败:', err)
      res.status(502).json({ success: false, error: err.message })
    }
  })

  // 测试 LLM 配置是否可用（设置面板「测试连接」）
  app.post('/api/auto-tag/test', async (req, res) => {
    try {
      const { model, latencyMs } = await testLlmConnection()
      res.json({ success: true, model, latencyMs })
    } catch (err) {
      console.error('[AutoTag] 测试 LLM 连接失败:', err)
      res.status(502).json({ success: false, error: err.message })
    }
  })
}
