# Media Browser（image-viewer）

本地多媒体浏览器：在网页里浏览、搜索、分类本地媒体库。

- 🎬 **视频**：缩略图、悬停预览帧、时长/分辨率元数据
- 🖼️ **图片**：按文件夹聚合浏览，灯箱支持快捷键（←/→ 切换、R 旋转、C 压缩图/原图）
- 🧩 **JAV 页签**：主页顶部的「JAV」页签内嵌 JavBoss 自己的 Web UI（`javboss/` 是原封不动搬入的 JavBoss 源码），在同一个站点里直接使用 JavBoss 的扫描 / 刮削 / 管理 / 播放界面
- 🏷️ **层级标签**：自由字符串标签，用 `-` 表示层级（如 `动作电影-成龙`），按前缀自动聚合，视频和图片文件夹均可打标签
- ❤️ **收藏**：视频文件与图片文件夹一键收藏（卡片爱心 / 右键菜单批量），推荐流「收藏」类别与图库「只看收藏」快速回看；收藏存数据库，重启不丢
- 🔄 **自动同步**：启动时扫描媒体目录增量入库，移动硬盘离线不会误删记录

## 快速开始

环境要求：**Node.js ≥ 20**（推荐 22+）；可选安装 **ffmpeg / ffprobe**（用于视频缩略图、预览帧、元数据提取，缺失时这些功能自动降级，不影响浏览）。
想要 JAV 元数据自动抓取（识别番号 / 拉取信息 / 自动打标签）还需要 **Go ≥ 1.25**（只用于把 `javboss/` 里的抓取器编译成本地 helper，见下文「JAV 元数据」）。

```bash
# 1. 安装依赖（npm workspaces，根目录一次装完前后端）
npm install

# 2. 配置媒体目录：编辑 server/.env（见下文）

# 3. 编译 JAV 抓取器（可选；需要 Go ≥ 1.25，产物 server/bin/javprovider.exe 不进 git）
npm run build:jav-helper

# 4. 启动后端（:3002）
npm run server

# 5. 启动前端（:5173），浏览器打开 http://localhost:5173
npm run client
```

Windows 下也可以直接双击 `start_app.bat` 一键启动前后端。

首次启动会自动扫描 `MEDIA_PATHS` 中的目录建立索引；数据库结构变更会随启动自动迁移，无需手动处理。

## 界面版本（抖音版 / 经典）

- **抖音版（推荐流）**：**默认界面**，后续新功能只在这里维护。顶部可切换「视频 / 图片」：视频是抖音式推荐流（类别栏 + 主推播放器 + 全屏沉浸播放），图片就是图库（按文件夹浏览、分类/多选/批量标签/AI 自动打标签，点击文件夹进入图片浏览）。
- **视频位全部是播放器**：主推位（大）、右侧推荐位（中）、下方网格（小）用的是同一个播放器组件，只是尺寸不同——都带视频画面、底部叠加标题/日期/标签、时长角标、进度条/播放/静音/全屏控制条。主推位进页面自动静音播放；其余位置**悬停约 0.4 秒才开始静音预览**（同一时刻只加载一个视频，避免几百个视频同时解码卡死），点击画面进入全屏沉浸播放层。卡片右上角是收藏爱心，多选勾选也在右上角（与爱心自动错位避让）。
- **经典界面（旧版）**：保留可用，但已**冻结维护**（不再是默认界面，新功能不保证同步，只做关键修复）。可在「设置 → 默认界面模式」切回经典。
- 首次打开（浏览器没有本地界面偏好）默认进入抖音版；已保存过界面选择的用户保持原选择。
- **搜索（视频 Tab）是「全库搜索」**：搜索时不叠加当前类别绑定标签、标签筛选与「收藏」视图的隐式过滤（避免明明在库里的视频被这些条件挡掉、看起来像搜不到）；结果一律以网格展示（不再只出主推播放器）。匹配文件名 / 完整路径 / 标签，搜索词会自动去首尾空格与引号、全角空格转半角、反斜杠转正斜杠，所以可以直接粘贴 Windows 路径（如 `G:\mediatube\欧洲\Chloe faye`）。点击类别栏会退出搜索、回到类别筛选。

## 播放器（点开视频后的全屏播放层）

视频页签里点开视频（点主推 / 侧栏 / 网格卡片的画面）进入的全屏播放层，已**移植 JavBoss 的网页播放器（video.js）**：

- **底部控制条**（进度条 / 播放暂停 / 当前时间 / 时长 / 音量 / 全屏）：默认隐藏，**只有鼠标移到播放器底部热区（约 96px）才显示**，移到别处立即收起；**按快捷键不会把控制条唤出来**。
- **进度条悬浮帧预览**：鼠标在进度条上移动时，上方显示该时间点的抽帧图（走本项目的 `/api/frame`）。
- **快捷键（JavBoss 默认键位）**：空格 暂停/继续、←/→ ±5s、↑/↓ 上一个/下一个、A/Z ±1s、S/X ±5s、D/C ±30s、F/V ±5min、Q/W 音量、M 静音、E 截图、O 用默认播放器打开、ESC 关闭；打开 / 切歌时左上角显示 5 秒热键提示。
- **播放列表**：顶栏「播放列表」按钮打开右侧列表（当前项高亮、点击切歌），播完自动下一个。
- **进度记忆**：接着上次进度播放（设置里可关）；播放中约每 3 秒落库一次，切歌 / 关闭时立即落库。
- **转码**：浏览器直解不了的视频按设置走 `/api/stream/transcode` 边转边播；此时进度条/时间显示原视频的绝对时间，拖动或快进会从新位置重新拉转码流。
- 播放器（video.js）按需懒加载（只有点开视频才加载），不拖慢主页首屏；主页网格里的静音悬停预览仍用轻量 `<video>`，经典界面 `Watch` 页仍用旧播放器（经典界面冻结维护）。


## JAV 页签（内嵌 JavBoss）

主页顶部的「视频 / 图片 / JAV」三个页签里，**JAV 页签内嵌 [JavBoss](https://github.com/Solr159/JavBoss) 自己的 Web UI**（推荐流与经典界面都有）：

- `javboss/` 是 JavBoss 源码的**原封不动副本**（从 `C:\Users\Administrator\Desktop\JavBoss-main` 完整搬入），不参与本仓库的构建与启动，只作归档/源码查看用；升级 JavBoss 时整目录替换即可。
- 页签用 iframe 加载 JavBoss 独立进程的网页（默认 `http://localhost:8655`），**不复制、不改写** JavBoss 的任何页面或接口；目录扫描、JAV 刮削、MPV 播放、登录态都还是 JavBoss 自己的。
- 使用前先启动 JavBoss（Windows 托盘里的 `javboss.exe`，默认端口 `8655`，默认密码 `admin`）。页签会自动探测：未启动时显示提示与「重新检测 / 在新窗口打开」，之后每 5 秒自动重试，启动后自动加载。
- 切到别的页签再切回 JAV，JavBoss 页面不会重载（浏览位置、登录态保留）。
- 首次在页签里打开需要登录（JavBoss 自己的登录页）；如果浏览器里已经登录过 `localhost:8655`，会复用同一个 Cookie，无需重复登录。
- 改了 JavBoss 的 `config.toml` 端口时，在 `client/.env` 里设 `VITE_JAVBOSS_URL=http://localhost:新端口`（或改 `client/src/config.ts` 的默认值）即可。
- **播放器控制条补丁**：`javboss-player-patch/` 里放了一个**不改 JavBoss 源码**的补丁（CSS + JS），让 JavBoss 网页播放器的底部控制条/进度条**只有鼠标移到播放器底部时才显示，按快捷键不会唤出**。已应用到当前安装的 `D:\JavBoss\web\dist`（部署脚本 `apply.ps1` 会备份原 `index.html`）；升级 / 重装 JavBoss 后重新执行一次脚本即可，回滚用 `-Revert`。仓库里的 `javboss/` 源码仍是原封不动的上游副本，补丁只作用于构建产物目录。

![JAV 页签](docs/jav-tab/jav-tab.png)
![JavBoss 未启动时的提示](docs/jav-tab/jav-offline.png)


## JAV 元数据（自动识别番号 / 抓取信息 / 自动打标签）

MediaTube 不需要 JavBoss 在运行也能做 JAV 归类：扫描媒体库后，会从**文件名识别番号**，再用 JavBoss 的抓取器（编译器 helper）去 JavBus 等站点拉取信息，存进自己的数据库并自动打标签。

- **番号识别**：沿用 JavBoss 的规则（`javboss/internal/util/jav_util.go` 的移植版），支持 `MIDV-232`、`SSNI-142-U`、`FC2-PPV-1234567`、无码番号等写法；识别结果写到 `video_files.jav_code`。
- **抓取器**：`npm run build:jav-helper` 从 `javboss/` 源码编译出 `server/bin/javprovider.exe`（未改动 javboss 源码）；不需要单独配置代理——helper 会自动读取 Windows 系统代理（Clash / v2ray 等）。helper 不存在时 JAV 功能自动禁用并打日志，不影响媒体库。
- **抓取内容**：标题、演员、厂商、系列、发行日期、时长、类型标签、封面 URL、样例图 URL、是否无码、数据源。按番号缓存在 `jav_metadata` 表（多部视频共用一个番号）。
- **自动打标签**：抓取成功后给该番号下所有视频追加层级标签（`JAV`、`女优-深田えいみ`、`厂商-MOODYZ DIVA`、`系列-...`、`类型-...`），直接复用现有的标签筛选 / 搜索 / 收藏体系，不会覆盖你手动加的标签。
- **自动排队**：启动或手动扫描（`POST /api/scan`）后自动识别新视频并排队抓取；后台单并发、按「抓取间隔」限速（默认 5 秒），失败记录到 `jav_metadata.error`，可在设置里重试。
- **设置面板**：「设置 → JAV 元数据」可以看进度（已识别 / 已抓取 / 待抓取 / 失败 / 当前番号）、开关自动抓取、调抓取间隔、立即识别排队、重试失败。
- **单个视频**：视频卡片右键 →「JAV 信息」查看封面 / 标题 / 演员 / 厂商 / 系列 / 发行日期，也可以单独「重新拉取」。
- **接口**：`GET /api/jav/status`、`POST /api/jav/scan`、`POST /api/jav/retry`、`POST /api/jav/rescrape`、`GET /api/jav/info?path=`；设置项 `javAutoScrape` / `javScrapeInterval` 走 `PUT /api/settings`。
- **注意**：首次全库抓取会持续一段时间（每个番号间隔数秒），站点风控下少量失败属正常，设置里点「重试失败」即可；不想自动抓取可在设置里关掉。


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

## 多选 / 右键打标签 / 标签管理 / AI 自动打标签

**多选**（视频与图片文件夹规则一致）：两种方式 —— `Ctrl`（macOS 为 `⌘`）+ 左键点击卡片切换选中；或在网格空白处按住左键拖出选框批量选中（框选）。框选时按住 `Ctrl/⌘` 为叠加，普通框选为替换，空白处单击清空。**没有单独的「多选」按钮**；选中后底部悬浮条显示数量，并提供「全选筛选 / 清空 / 退出」。

**右键打标签（批量加标签）**：视频卡片与图片文件夹卡片使用**完全相同**的右键菜单 —— 打标签 / **收藏 / 取消收藏** / **AI 自动打标签** / 打开所在位置 / 删除。多选状态下在任意选中卡片上右键，「打标签」里的标签添加/移除、收藏与「AI 自动打标签」都会作用于全部选中项（菜单顶部提示「打标签 / 收藏 / AI 将作用于已选的 N 项」），已添加标签展示的是所有选中项的公共标签；未多选时只作用于当前卡片。视频标签写入 `video_files`、图片文件夹标签写入 `image_folders`，两套标签互相独立。「打开所在位置」「删除」始终针对当前卡片（删除为危险色 + 二次确认）。

**标签管理**（右上角图标入口，视频 / 图片公共模块，且是标签管理的主界面）：
- 左侧标签列表（含使用次数）与「未标注」入口，**标签行右键可「重命名 / 删除标签」**；右侧查看该标签下的条目及每个条目的全部标签，可单独移除某个标签、点击条目打开。
- **未标注 / 已标注列表中的条目都可直接右键标注**；列表里 `Ctrl/⌘+点击` 可多选（选中行高亮），在任意选中行右键 →「打标签」即对这批条目批量增删标签（也含「AI 自动打标签」）。
- 右栏顶部有**条目搜索**：按名称 / 路径 / 标签搜索视频或图片文件夹，结果列表支持勾选、全选 / 全不选；勾选后同样右键「打标签」批量标注。
- 右上角「AI 自动打标签」也是弹窗内置功能。

**新版界面点视频**：在抖音版（默认界面）里，无论从网格、主推播放器还是标签管理的条目点击视频，都会打开新版沉浸式全屏播放层（不再跳转旧版 Watch 页）；经典界面保持原来的 Watch 页行为。

**AI 自动打标签**：
1. 打开「设置 → AI 自动打标签」，填写 OpenAI 兼容接口的 **API 地址**（如 `https://api.deepseek.com` 或 `https://api.openai.com/v1`）、**模型**（如 `deepseek-chat`、`gpt-4o-mini`）与 **API Key**，可「测试连接」。API Key 只保存在服务端 `server/data/settings.json`，不会下发到浏览器。
2. 入口有两种：右上角「标签管理」→「AI 自动打标签」；或选中条目后在卡片上右键 →「AI 自动打标签」（会以右键作用域作为分析范围）。视频 Tab 分析视频，图片 Tab 分析图片文件夹。
3. 分析完成后进入审核：可勾选要应用的条目、增删每条的标签、查看推荐理由；确认后点「应用标签」写库。之后可在卡片、标签筛选和「标签管理」中看到结果。

模型只看得到文件路径与文件名（含目录名），prompt 会要求忽略「电报搜@xxx」「#stripchat」这类推广噪声；输出经过严格解析与候选标签校验，模型漏掉或多出的内容不会直接落库。

## 收藏（视频 / 图片文件夹）

收藏粒度与标签一致：**视频按单个文件、图片按文件夹**（图片 Tab 里的单张图片不单独收藏）。收藏数据存数据库，刷新 / 重启不丢。

- **卡片爱心**：视频网格卡片右上角、图片文件夹卡片左下角的爱心按钮，单击即收藏 / 取消收藏（不打开视频、不进入文件夹、不切换多选）；已收藏常显红色，未收藏在桌面端悬停显示。
- **右键批量**：卡片右键菜单「收藏 / 取消收藏」与「打标签」同一作用域——多选时作用于全部选中项（菜单显示「收藏（N 项）」，作用域内全部已收藏时显示「取消收藏」）。
- **推荐流「收藏」类别**：类别栏最左侧固定「收藏」类别（带收藏数量角标），点击只看已收藏视频，按收藏时间倒序；它不属于用户类别（不写入本地类别配置、不可删改，改标签类别配置不受影响）。
- **图库「只看收藏」**：图片 Tab 图库工具栏（`≥N 张` 左侧）的开关，只显示已收藏的图片文件夹；多选 / 全选筛选范围跟随当前收藏筛选。
- **全屏播放层**：顶栏爱心可收藏 / 取消收藏当前正在播放的视频。

收藏与标签互不影响：取消收藏不会删标签；文件 / 文件夹从媒体库消失（删除记录或磁盘离线清理）时对应收藏记录随行一起删除。

## 图库（图片）

图库在抖音版与经典界面都能使用：**抖音版顶部切到「图片」**，经典界面点「图片」Tab。它是按文件夹浏览的图库，交互与视频网格一致：

- **文件夹卡片**：16:9 封面 + 图片数量角标 + 文件夹名/路径 + 标签 chips；点击卡片进入该文件夹，沿用旧版图片浏览（图片网格 + 灯箱：←/→ 切换、R 旋转、C 压缩图/原图、Esc 关闭）。
- **多选与右键打标签**：`Ctrl/⌘`+点击或鼠标框选多选（与视频一致，无多选按钮）；右键「打标签」批量给文件夹加标签，菜单结构与视频完全相同（打标签 / 收藏 / AI 自动打标签 / 打开所在位置 / 删除）。标签写入 `image_folders`，与视频标签互相独立。
- **收藏**：文件夹卡片封面左下角爱心，或右键「收藏 / 取消收藏」（多选批量）；工具栏「只看收藏」开关只显示已收藏文件夹。详见上文「收藏」。
- **标签管理 / AI**：右上角「标签管理」在图片 Tab 下自动切到文件夹标签视图；支持条目搜索 + 勾选 + 右键批量标注、标签重命名/删除，内置「AI 自动打标签」。
- 过滤入口按界面：抖音版在顶部「标签筛选」下拉里选文件夹标签、图库工具栏右侧选「≥N 张」；经典界面用顶部标签 chips + 图库工具栏的「≥N 张」。多选范围 = 当前筛选结果（搜索 + 标签 + 最少图片数）。

界面截图见 [`docs/gallery-ui/`](docs/gallery-ui/) 与 [`docs/interaction-ui/`](docs/interaction-ui/) 与 [`docs/tag-manager-ui/`](docs/tag-manager-ui/) 与 [`docs/feed-gallery/`](docs/feed-gallery/)。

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
├── javboss/              # 原封不动搬入的 JavBoss 源码（独立进程，JAV 页签内嵌其 Web UI）
├── javboss-player-patch/ # JavBoss 网页播放器控制条补丁（CSS/JS + 部署脚本，不影响 javboss/ 源码）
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
        └── components/   # VideoPlayer（旧播放器）、player/（移植自 JavBoss 的 video.js 播放器）、feed/、home/、gallery/
```

## 数据模型（SQLite / better-sqlite3，WAL 模式）

- `video_files`：视频（路径、大小、时长、分辨率、缩略图、预览帧）+ `tags` + 收藏（`is_favorite` / `favorited_at`）
- `image_files`：图片（路径、大小、`dir_path` 所属目录）
- `image_folders`：图片文件夹元数据（`tags` + 收藏，首次打标签或收藏时自动创建）

标签是记录在行的 JSON 数组，元素为字符串（仅一级标签，无层级前缀匹配）。标签按媒体类型拆分：视频标签只动 `video_files`，图片标签只动 `image_folders`，同名互不影响。

## API 概览

- 视频：`GET /api/videos`（全量）、`GET /api/videos/:path/tags`、`POST|DELETE /api/videos/:path/tags/:tag`、`POST /api/videos/tags/batch-add`（批量追加标签，单事务）、`PUT /api/videos/favorite`（设置收藏，body `{ paths, favorite }`，单事务批量）、`POST /api/video-metadata/batch`、`GET /api/video-folders/summary`
- 图片：`GET /api/image-folders`、`GET /api/image-folders/:dir/images`、`GET /api/image-folders/:dir/tags`、`POST|DELETE /api/image-folders/:dir/tags/:tag`、`POST /api/image-folders/tags/batch-add`（批量追加文件夹标签，单事务）、`PUT /api/image-folders/favorite`（设置文件夹收藏，body 同视频收藏）
- 标签（按类型，`type=video|image`）：`GET /api/tags?type=`、`POST /api/tags/rename`、`DELETE /api/tags/:tagName?type=`
- AI 自动打标签：`POST /api/auto-tag/suggest`（body 含 `paths`、`tags`、`allowNewTags`、`type`；`type='video'`（缺省）按视频路径，`type='image'` 按图片文件夹路径，其他值返回 400；返回标签建议不落库）、`POST /api/auto-tag/test`（测试 LLM 连通性）
- 其他：`GET /api/stream?path=`（支持 Range）、`GET /api/thumbnail?path=&size=`、`GET /api/frame?path=&t=`、`POST /api/scan`

设置（`GET|PUT /api/settings`）新增 LLM 配置：`llmBaseUrl`（OpenAI 兼容 API 根地址，如 `https://api.deepseek.com`）、`llmModel`、`llmApiKey`。**API Key 只保存在服务端**（`server/data/settings.json`），接口与日志都不下发明文，只返回 `llmApiKeySet` 表示是否已配置；PUT 时不传 `llmApiKey` 表示保持原值，传 `''` 表示清除。

## 备注

- `media.db-wal` / `media.db-shm` 是 SQLite WAL 模式的正常产物，请勿删除
- `server/data/media.db.bak-before-refactor` 是数据模型重构前的备份，确认稳定后可自行删除
- `.env` 与个人媒体索引（`server/data/`）不纳入版本管理
