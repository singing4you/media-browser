// =============================================================================
// 路由：扫描状态 & 手动同步
// =============================================================================

import * as scanner from '../services/scanner.js';
import { asyncHandler } from '../utils/http.js';

export default function (app) {
  app.get('/api/scan-status', (req, res) => {
    res.json(scanner.getScanStatus());
  });

  app.post('/api/scan', asyncHandler(async (req, res) => {
    const result = await scanner.runFullSync();
    res.json({
      success: true,
      added: result.added,
      removed: result.removed,
      updated: result.updated,
      removedFolders: result.removedFolders,
      total: result.total,
      metadataExtracted: result.metadata.extracted,
    });
  }));
}
