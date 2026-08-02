import fs from 'fs';
import path from 'path';
import config from '../config.js';
import { isPathAllowed } from '../utils/mediaFiles.js';
import { generateThumbnail } from '../services/media.js';

export default function (app) {
  app.get('/api/thumbnail/:hash', async (req, res) => {
    try {
      const filePath = req.query.path;
      if (!filePath) return res.status(400).json({ error: 'Missing path' });
      const decodedPath = decodeURIComponent(filePath);
      if (!isPathAllowed(decodedPath)) return res.status(403).json({ error: 'Access denied' });
      if (!fs.existsSync(decodedPath)) return res.status(404).json({ error: 'File not found' });

      // size 可选：默认取 THUMBNAIL_SIZE；缓存按宽度区分，改环境变量会自动生成新尺寸
      const parsed = parseInt(req.query.size, 10);
      const size = Number.isNaN(parsed) ? config.thumbnailSize : Math.max(16, Math.min(parsed, 4096));

      const thumbnailName = await generateThumbnail(decodedPath, size);
      if (!thumbnailName) return res.status(500).json({ error: 'Thumbnail generation failed' });

      res.set({
        'Cache-Control': `public, max-age=${config.cacheMaxAge}`,
        'Content-Type': 'image/jpeg',
      });
      res.sendFile(path.join(config.thumbnailImgDir, thumbnailName));
    } catch (error) {
      res.status(500).json({ error: 'Server error' });
    }
  });
}
