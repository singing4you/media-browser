# Media Browser（image-viewer）

本地多媒体浏览器：在网页里浏览、搜索、分类本地媒体库。

- 🎬 **视频**：缩略图、悬停预览帧、时长/分辨率元数据
- 🖼️ **图片**：按文件夹聚合浏览，灯箱支持快捷键（←/→ 切换、R 旋转、C 压缩图/原图）
- 🏷️ **层级标签**：自由字符串标签，用 `-` 表示层级（如 `动作电影-成龙`），按前缀自动聚合，视频和图片文件夹均可打标签
- 🔄 **自动同步**：启动时扫描媒体目录增量入库，移动硬盘离线不会误删记录

## 快速开始

环境要求：**Node.js ≥ 20**（推荐 22+）；可选安装 **ffmpeg / ffprobe**（用于视频缩略图、预览帧、元数据提取，缺失时这些功能自动降级，不影响浏览）。

```bash
# 1. 安装依赖（npm workspaces，根目录一次装完前后端）
npm install

# 2. 配置媒体目录：编辑 server/.env（见下文）

# 3. 启动后端（:3002）
npm run server

# 4. 启动前端（:5173），浏览器打开 http://localhost:5173
npm run client
```

Windows 下也可以直接双击 `start_app.bat` 一键启动前后端。

首次启动会自动扫描 `MEDIA_PATHS` 中的目录建立索引；数据库结构变更会随启动自动迁移，无需手动处理。

## 配置（server/.env）

| 键 | 说明 | 默认值 |
|---|---|---|
| `MEDIA_PATHS` | 媒体根目录，**分号分隔的绝对路径** | （空） |
| `PORT` | 后端端口 | `3002` |
| `DB_PATH` | 数据库文件路径（绝对路径） | `server/data/media.db` |
| `THUMBNAIL_IMG_DIR` 等 | 缩略图/预览帧/雪碧图目录 | `server/data/thumbnails/*` |
| `THUMBNAIL_SIZE` | 缩略图宽度 | `320` |
| `DEFAULT_PAGE_SIZE` / `MAX_PAGE_SIZE` | 分页大小 | `100` / `2000` |

注意：`.env` 中的路径**必须写绝对路径**；数字配置只写纯数字（不会进行算术运算）。

## 常用命令（在仓库根目录执行）

| 命令 | 作用 |
|---|---|
| `npm run server` | 启动后端 |
| `npm run dev:server` | nodemon 启动后端（改动自动重启） |
| `npm run client` | 启动前端 dev 服务器 |
| `npm run build:client` | 前端构建（tsc + vite build） |
| `npm install` | 安装/同步全部依赖 |

## 目录结构

```
image-viewer/
├── package.json          # npm workspaces 根（统一依赖与启动命令）
├── start_app.bat         # Windows 一键启动
├── AGENTS.md             # 项目约定（供开发者与 AI 助手遵守）
├── server/               # Express 后端
│   ├── index.js          # 启动入口（含端口清理 + 启动后自动同步）
│   └── src/
│       ├── config.js     # 集中配置（.env 覆盖默认值）
│       ├── app.js        # 中间件 + 路由注册
│       ├── db/           # 数据访问层：database（连接/schema/事务/基础查询）、
│       │                 #   helpers（通用 CRUD + 标签通用操作，内部）、
│       │                 #   videos / images（领域薄封装）、index（桶入口）
│       ├── lib/          # http（asyncHandler/响应构造）、
│       │                 #   media（扩展名/路径校验/目录遍历 + 缩略图/元数据/预览帧）、
│       │                 #   scanner（媒体库扫描同步 + 扫描后后台增强）
│       └── routes/       # videos / images / files / tags / thumbnail
└── client/               # React 19 + Vite + TypeScript + Tailwind 前端
    └── src/
        ├── lib/          # media-adapter（API 层）、MediaContext（全局 store）
        ├── pages/        # Home（媒体库）、Watch（播放页）
        └── components/   # VideoPlayer 等
```

## 数据模型（SQLite / better-sqlite3，WAL 模式）

- `video_files`：视频（路径、大小、时长、分辨率、缩略图、预览帧）+ `tags`
- `image_files`：图片（路径、大小、`dir_path` 所属目录）
- `image_folders`：图片文件夹元数据（`tags`，首次打标签时自动创建）

标签是记录在行的 JSON 数组，元素为字符串（仅一级标签，无层级前缀匹配）。标签按媒体类型拆分：视频标签只动 `video_files`，图片标签只动 `image_folders`，同名互不影响。

## API 概览

- 视频：`GET /api/videos`（全量）、`GET /api/videos/:path/tags`、`POST|DELETE /api/videos/:path/tags/:tag`、`POST /api/video-metadata/batch`、`GET /api/video-folders/summary`
- 图片：`GET /api/image-folders`、`GET /api/image-folders/:dir/images`、`GET /api/image-folders/:dir/tags`、`POST|DELETE /api/image-folders/:dir/tags/:tag`
- 标签（按类型，`type=video|image`）：`GET /api/tags?type=`、`POST /api/tags/rename`、`DELETE /api/tags/:tagName?type=`
- 其他：`GET /api/stream?path=`（支持 Range）、`GET /api/thumbnail?path=&size=`、`GET /api/frame?path=&t=`、`POST /api/scan`

## 备注

- `media.db-wal` / `media.db-shm` 是 SQLite WAL 模式的正常产物，请勿删除
- `server/data/media.db.bak-before-refactor` 是数据模型重构前的备份，确认稳定后可自行删除
- `.env` 与个人媒体索引（`server/data/`）不纳入版本管理
