import fs from 'fs';
import config from '../config.js';
import { isPathAllowed } from '../utils/mediaFiles.js';

// res.sendFile（底层为 send 库）内置处理 Range/206/416/Content-Type/Accept-Ranges/HEAD，
// 无需手写流式传输逻辑
export default function (app) {
  app.get('/api/stream', (req, res) => {
    const filePath = req.query.path;
    if (!filePath) return res.status(400).json({ error: 'Missing path parameter' });
    const decodedPath = decodeURIComponent(filePath);
    if (!isPathAllowed(decodedPath)) return res.status(403).json({ error: 'Access denied' });
    if (!fs.existsSync(decodedPath)) return res.status(404).json({ error: 'File not found' });

    res.sendFile(decodedPath, {
      maxAge: config.cacheMaxAge * 1000, // sendFile 的 maxAge 单位为毫秒
      acceptRanges: true,
    });
  });
}
