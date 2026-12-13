// =============================================================================
// 搴旂敤鏋勫缓鍣細涓棿浠?+ 璺敱娉ㄥ唽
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
import madouRoutes from './routes/madou.js';

const app = express();

// =============================================================================
// 鍏ㄥ眬涓棿浠?
// =============================================================================

// JAV 璧勬簮搴撳鍏ワ紙娴忚鍣ㄤ功绛捐剼鏈粠 https 绔欑偣鍙戝埌鏈満 http://127.0.0.1锛夛細
// 鏂囨湰璇锋眰浣撳崟鐙斁寮€鍒?5MB锛堝叏灞€ JSON 瑙ｆ瀽鍙湁 100KB锛夛紝骞舵斁琛?Chrome 鐨勭鏈夌綉缁滈妫€銆?
// 蹇呴』鏀惧湪 cors / express.json 涔嬪墠锛歄PTIONS 棰勬鐢?cors 鐩存帴搴旂瓟锛岃繖閲屽厛鎶婂搷搴斿ご鍔犱笂銆?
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
// 娉ㄥ唽璺敱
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
madouRoutes(app);

export default app;
