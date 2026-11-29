// =============================================================================
// 内置 JavBoss 运行时：查询状态 / 手动启动（JAV 页签的「启动 JavBoss」按钮用）
// =============================================================================

import { asyncHandler } from '../lib/http.js'
import { getJavBossRuntimeStatus, ensureJavBossStarted } from '../lib/javboss.js'

export default function (app) {
  app.get('/api/javboss/status', asyncHandler(async (req, res) => {
    res.json({ success: true, ...(await getJavBossRuntimeStatus()) })
  }))

  app.post('/api/javboss/start', asyncHandler(async (req, res) => {
    const result = await ensureJavBossStarted()
    res.json({ success: true, ...result, status: await getJavBossRuntimeStatus() })
  }))
}
