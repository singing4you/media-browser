// =============================================================================
// 应用构建器：中间件 + 路由注册
// =============================================================================

import express from 'express';
import cors from 'cors';
import videoRoutes from './routes/videos.js';
import imageRoutes from './routes/images.js';
import fileRoutes from './routes/files.js';
import tagRoutes from './routes/tags.js';
import thumbnailRoutes from './routes/thumbnail.js';
import settingsRoutes from './routes/settings.js';
import autoTagRoutes from './routes/auto-tag.js';
import javBossRoutes from './routes/javboss.js';
import crawlRoutes from './routes/crawl.js';

const app = express();

// =============================================================================
// 全局中间件
// =============================================================================

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Range'],
  exposedHeaders: ['Content-Length', 'Content-Range', 'Accept-Ranges'],
}));
app.use(express.json());

// =============================================================================
// 注册路由
// =============================================================================

videoRoutes(app);
imageRoutes(app);
fileRoutes(app);
tagRoutes(app);
thumbnailRoutes(app);
settingsRoutes(app);
autoTagRoutes(app);
javBossRoutes(app);
crawlRoutes(app);

export default app;
