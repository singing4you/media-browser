// =============================================================================
// 运行时设置：前端设置面板读写（转码缓存开关 / 缓存目录 / 缓存占用统计与清理）
// =============================================================================

import config from '../config.js';
import { asyncHandler } from '../lib/http.js';
import { getPublicSettings, updateSettings, getTranscodeCacheDir } from '../lib/settings.js';
import { getTranscodeCacheStats, clearTranscodeCache } from '../lib/media.js';
import { wakeJavAuto } from '../lib/jav.js';

// 设置面板的完整快照：运行时偏好 + 实际生效的缓存目录 + 缓存统计
// 扫描根目录是启动时从 .env 读的部署级配置（mediaPaths），这里只读下发，改完需重启
function buildSettingsPayload() {
  return {
    ...getPublicSettings(),
    effectiveTranscodeCacheDir: getTranscodeCacheDir(),
    cache: getTranscodeCacheStats(),
    mediaPaths: config.mediaPaths,
  };
}

export default function (app) {
  // 读取设置（含 LLM 配置：API Key 不下发，只给 llmApiKeySet 标记）
  app.get('/api/settings', asyncHandler(async (req, res) => {
    res.json(buildSettingsPayload());
  }));

  // 更新设置（校验失败 400）；保存即生效，无需重启
  app.put('/api/settings', (req, res) => {
    try {
      const patch = req.body || {};
      updateSettings(patch);
      // 打开自动抓取时立刻启动后台队列（否则要等下次扫描/重启）
      if (patch.javAutoScrape === true) wakeJavAuto();
      res.json(buildSettingsPayload());
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // 清空转码缓存
  app.post('/api/transcode-cache/clear', asyncHandler(async (req, res) => {
    const result = clearTranscodeCache();
    res.json({ success: true, ...result, cache: getTranscodeCacheStats() });
  }));
}
