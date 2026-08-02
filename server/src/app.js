// =============================================================================
// 应用构建器：中间件 + 路由注册
// =============================================================================

import express from 'express';
import cors from 'cors';
import config from './config.js';
import streamRoutes from './routes/stream.js';
import videoRoutes from './routes/videos.js';
import thumbnailRoutes from './routes/thumbnail.js';
import imageRoutes from './routes/images.js';
import fileRoutes from './routes/files.js';
import tagRoutes from './routes/tags.js';
import systemRoutes from './routes/system.js';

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
// 缩略图静态服务
// =============================================================================

app.use('/thumbnails/imgs', express.static(config.thumbnailImgDir));
app.use('/thumbnails/clips', express.static(config.thumbnailClipsDir));

// =============================================================================
// 注册路由
// =============================================================================

streamRoutes(app);
thumbnailRoutes(app);
videoRoutes(app);
imageRoutes(app);
fileRoutes(app);
tagRoutes(app);
systemRoutes(app);

export default app;
