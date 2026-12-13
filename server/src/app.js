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
import javLibraryRoutes from './routes/jav-library.js';

const app = express();

// =============================================================================
// 全局中间件
// =============================================================================

// JAV 资源库导入（浏览器书签脚本从 https 站点发到本机 http://127.0.0.1）：
// 文本请求体单独放开到 5MB（全局 JSON 解析只有 100KB），并放行 Chrome 的私有网络预检。
// 必须放在 cors / express.json 之前：OPTIONS 预检由 cors 直接应答，这里先把响应头加上。
app.use('/api/jav/import', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  next();
});
app.use('/api/jav/import', express.text({ type: 'text/plain', limit: '5mb' }));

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
javLibraryRoutes(app);

export default app;
