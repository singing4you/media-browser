# 项目约定（AGENTS.md）

本文件记录本项目（及类似 Node.js 项目）的编程约定与踩过的坑，供开发者与 AI 助手共同遵守。
改动代码前请先读一遍；有新的约定就追加到对应章节。除「项目概况」外，其余章节可直接复用到其他项目。

## 项目概况（image-viewer）

- npm workspaces monorepo：`server/`（Express 后端）、`client/`（React + Vite 前端）
- 依赖只在根目录安装一次：`npm install`；不要到子目录单独安装
- 启动命令（在根目录执行）：`npm run server`（后端 :3002）、`npm run client`（前端 :5173）
- Windows 一键启动：根目录 `start_app.bat`（双击即可；`/hidden` 后台启动、`/nobrowser` 不开浏览器，可组合；中文名 `启动 MediaTube.bat` 等价转发；检测到已运行只开浏览器）。**`.bat` 内容必须纯 ASCII**：cmd 按 OEM 代码页解析 .bat，UTF-8 中文会切断行（实测 `chcp 65001` + 中文注释会让注释片段被当命令执行、甚至打印 `AT` 帮助这类怪输出），中文说明放 README，脚本里只用英文提示
- 主页顶部三页签：视频 / 图片 / JAV。**JAV 页签内嵌 JavBoss 自己的 Web UI**（独立进程，默认 `http://localhost:8655`），不是把 JavBoss 页面搬进本仓库重写：
  - `javboss/` 是 JavBoss 上游源码的**原封不动副本**（不参与本仓库构建与启动；升级时整目录替换，不要在里面做本地修改）。`JAV` 页签的完整说明见 README「JAV 页签（内嵌 JavBoss）」
  - 实现：`client/src/components/jav/JavBossPanel.tsx`——在 `pages/Home.tsx` 顶层常驻渲染，用 `fixed` 覆盖在头部下方；切走页签只是 `display:none`，**iframe 不卸载**（保留 JavBoss 内的浏览位置与登录态）。`TabSwitch` / `MediaContext` 的页签类型是 `MediaTab = 'videos' | 'images' | 'jav' | 'crawl'`（`crawl` 见下面「资源页签」条目）；JAV 页签下头部隐藏媒体库搜索 / 标签筛选 / 洗牌等入口
  - 是否可达用跨域 `fetch(..., { mode: 'no-cors' })` 探测 `JAVBOSS_URL/healthz`（只看能否连上）：未启动时显示提示，并每 5 秒自动重试；恢复在线后需 remount iframe 才能离开浏览器错误页
  - **麻豆视频 / 麻豆模特两栏**（`components/jav/JavBossPanel.tsx` 的子导航 + `components/jav/MadouPanel.tsx`）：
    - JAV 页签顶部三个子页签 JavBoss / 麻豆视频 / 麻豆模特；JavBoss iframe 常驻，切到另外两栏只隐藏（别改成卸载重载）
    - 数据全在本地：`server/src/lib/madou-library.js` 把 `video_files`（文件名 + 上级目录）和已抓取的资源站作品（`listLibraryVideos()`）做匹配——标题归一化后字符二元组倒排 + Dice 相似度，文件名包含完整标题直接给 0.95；模特优先取路径里出现的角色名，否则用命中作品的角色名。**削刮不访问资源站**（只是本地字符串匹配）
    - 结果存 `server/data/madou-matches.json`（和 DB 同目录、原子写、不进仓库）；接口 `GET /api/madou/models|works|matches`、`POST /api/madou/scan`（路由 `routes/madou.js`）
    - 改匹配算法 / 归一化后跑 `node scripts/verify-madou.mjs`（临时 DB + 临时资源站缓存）
  - 地址默认在 `client/src/config.ts` 的 `JAVBOSS_URL`，可用 `client/.env` 的 `VITE_JAVBOSS_URL` 覆盖；用 `localhost` 而不是 `127.0.0.1`，以便复用浏览器里已登录 `localhost:8655` 的 Cookie
  - JavBoss 网页播放器的「控制条只在鼠标到播放器底部时显示」是通过 `javboss-player-patch/`（独立 CSS + JS）注入到它构建产物 `D:\JavBoss\web\dist`（以及内置运行时 `javboss-runtime/web/dist`）的，不改 `javboss/` 源码；JavBoss 升级/重装后重跑 `apply.ps1`（备份/回滚见该目录 README）
  - **内置 JavBoss 运行时**：`javboss-runtime/` 是从已安装的 `D:\JavBoss` 复制过来的外部资源（exe + web/dist + internal + data，约 230MB，`.gitignore` 忽略、不进 git）。运行时本体另外通过 GitHub Release 分发（tag `javboss-runtime-2026.11.30` 的 `javboss-runtime-win64.zip`，约 70MB，不含 data/logs/temp；本地构建产物放 `release-assets/`，同样忽略）。`server/src/lib/javboss.js` 在后端启动时自动拉起它（先探测 `http://127.0.0.1:8655/healthz`，已有实例则复用；进程日志写 `logs/javboss.log`；后端退出时只关自己拉起的实例）；路由 `routes/javboss.js`（`GET /api/javboss/status`、`POST /api/javboss/start`），供 JAV 页签离线时的「启动 JavBoss」按钮使用。环境变量可覆盖 `JAVBOSS_RUNTIME_DIR` / `JAVBOSS_PORT` / `JAVBOSS_AUTO_START=0`
  - JavBoss 的 MPV 会话目录用 `os.MkdirTemp("", "javboss-mpv-<pid>-")`，依赖 `%TEMP%`；后端拉起 JavBoss 时把子进程的 `TEMP`/`TMP` 指到 `javboss-runtime/temp`（启动时创建、每次拉起前清掉残留的 `javboss-mpv-*`），否则受限环境（如某些沙箱/受限令牌）下系统 %TEMP% 不可写，JavBoss 会报「播放文件失败：create mpv session dir: Access is denied」。排查 JavBoss 自身问题看 `javboss-runtime/logs/javboss.log`，stdout/stderr 看 `logs/javboss.log`
- 主页顶部第四个页签「资源」= 国产资源（默认源站麻豆区 madouqu4.shop）磁力链接 + 封面的挑选与获取界面：
  - 界面结构（参考 JavBoss 的侧边导航 + 卡片网格）：`components/crawl/` —— `CrawlPanel.tsx`（壳：左侧来源栏 + 内容区，按来源切换国产 / JAV）、`CrawlSourceRail.tsx`（来源：国产 / JAV / 源站设置）、`CrawlBrowse.tsx`（落地页：一个搜索框 + 左侧角色栏 + 右侧「全部作品」网格，本地过滤）、`CrawlResults.tsx`（点角色后的作品页：角色头部 + 抓取进度 + `CrawlWorksGrid`）、`CrawlWorksGrid.tsx`（工具栏 / 封面网格 / 列表 / 多选条 / 详情，落地页、角色页与 JAV 库共用；`linkLabel` / `onDeleteSelected` 是给 JAV 库用的）、`CrawlCards.tsx`（`CrawlCard` / `CrawlVideoRow` / `SelectBox`）、`CrawlBulkBar.tsx`（一键爬取进度条）、`CrawlDetailModal.tsx`（大图详情）、`CrawlSourceDialog.tsx`（换源站地址 / 代理）、`CrawlJavLibrary.tsx`（JAV 资源库：搜索框 + 横向女优栏 + 作品列表；点女优只原地筛列表、不跳页；卡片走 `coverFit='cover'` / `coverAspectClass` / `gridClassName`，国产页签保持默认的完整封面与列数）、`CrawlCover.tsx`（封面加载重试 + 占位）、`crawl-utils.ts`。加新来源只在来源栏加一项
  - 抓取全部在**后端**做，前端只发请求/轮询：`server/src/lib/madouqu.js`（走源站 WordPress REST：`/wp-json/wp/v2/tags` 取角色、`/wp-json/wp/v2/posts?tags=<id>` 取作品并解析 `content.rendered` 里的 `magnet:` 链接与封面）+ `server/src/routes/crawl.js`（角色 / 启动任务 / 增量轮询 / 封面代理 / 保温 / 源站探测）。**不要改成前端直接 fetch 源站**：会被 CORS 和 Cloudflare 挡住（curl / `https.request` 固定 520，只有 Node 的 `fetch`/undici 能通）
  - 面板与 JAV 同款：`Home.tsx` 顶层常驻 + `fixed` 覆盖层，切页签只是隐藏、结果不丢；`MediaTab = 'videos' | 'images' | 'jav' | 'crawl'`，资源页签下头部隐藏媒体库搜索 / 筛选 / 洗牌
  - 状态在 `client/src/lib/store/useCrawl.ts`（角色列表、任务轮询、增量结果），组件不直接发请求；轮询用 `GET /api/crawl/jobs/:id?offset=<已拿到数量>` 只取增量，`useRef` 记 offset 避免闭包旧值；**选中角色时用 `cacheOnly` 只查缓存**（命中秒出、不触发抓取），「开始爬取 / 重新抓取」才回源站
  - 源站地址在运行时设置里（`settings.js` 的 `crawlSourceUrl` / `crawlCoverHosts`），资源页「源站」弹窗可随时替换；角色 / 结果缓存按源站 hash 分文件（`server/data/crawl-cache/meta-<hash>.json`、`tag-<hash>-<id>.json`、`covers/`），旧版无 hash 的缓存文件在默认源站下仍可读
  - **网络层是性能关键**（源站跨境链路丢包，TLS 握手动辄几秒、单次请求可能卡 8~10 秒）：API 用两条互相独立的 HTTP/2 长连接（keep-alive 60s），前端每 30s 调 `/api/crawl/warm` 保温；各页并行且跨连接分配，单页超过 5s 没回来就在另一条连接对冲重发；封面走独立的 HTTP/1.1 连接池（并发 4，分高 / 低优先级：页面可见的优先于后台预缓存），落盘缓存**只增不删**（用户要求：缓存过的封面不许自动清理，别再加按数量 / 时间的清理逻辑）。**别为了「并发」把请求堆到一条连接上**（实测单连接并行两个大响应反而更慢），也别把 keep-alive 去掉
  - 自定义连接池是零依赖实现：从 `globalThis[Symbol.for('undici.globalDispatcher.1')].constructor` 取 undici 的 Agent 构造器，取不到就退回默认 `fetch`（`agentsUnavailable`）；不要改成 `https.request`（会被 Cloudflare 520）
  - 封面代理只允许白名单域名（防 SSRF）：内置两个 + 抓取结果里自动登记 + 设置里手填；老域名 `md.hm1225.cyou` 的封面自动改走 `img.madouqu4.shop` 同路径镜像
  - 验证脚本：`scripts/verify-crawl-backend.mjs`（本地 mock 源站，不依赖外网、不碰真实数据）、`scripts/verify-crawl-tab.mjs`（headless Chrome + CDP：角色网格 → 缓存结果 → 筛选 / 排序 / 多选 / 详情 / 源站弹窗 → 一次真实抓取 → 宽窄窗口布局自检，顺带更新 `docs/crawl-tab/` 截图）。**改了抓取 / 轮询逻辑后两个都要跑**（`fetchCrawlJob` 返回值形状这类问题只有真实轮询才暴露）
  - **一键爬取全部角色**（`server/src/lib/crawl-bulk.js`）：全局单例任务，串行逐个角色抓（每个角色之间随机等 4~8 秒，避免源站封 IP），已抓过的角色直接跳过；`POST /api/crawl/bulk/start|stop`、`GET /api/crawl/bulk/status`，前端在面板顶部显示进度条（角色进度 / 当前角色 / 作品与磁力数 / 预计剩余时间），可停止、继续。**不要改成并发抓多个角色**，那是被封 IP 的直接原因
  - **落地页的作品数据**（`GET /api/crawl/videos` → `madouqu.js` 的 `listLibraryVideos`）：一次把本地全部作品（约 1.06 万条、7~8MB）返回给前端，前端 `useCrawl.loadLibrary` 去重（同一部作品挂在多个角色标签下，按视频 id 只留一条）后在内存里搜索 / 过滤，**边输边过滤、不访问网络**。数据来自内存索引：首次懒构建（读 `listTagCaches()`，约 0.2~0.3 秒），`saveTagCache` 时 `searchIndexVersion += 1`、下次访问自动重建；角色抓取完成 / 一键爬取完成时会重新拉一次。**不要改成「每输入一个字就请求一次后端」**，1 万条本地过滤是 ms 级，网络往返反而卡；也不要在渲染里反复 `toLowerCase`（`CrawlBrowse` 先建一次索引）
  - **服务端片名搜索**（`madouqu.js` 的 `searchCrawlVideos`，`GET /api/crawl/search`）：与上面共用同一份内存索引，标题优先 + 女优 / 分类 / 角色名，多关键词 AND，给脚本 / 外部调用用；前端落地页不用它（本地过滤更快）
  - **仓库数据导出**（`server/src/lib/crawl-export.js`）：把 `crawl-cache` 里当前源站的角色结果导出成仓库根目录 `crawl-library/`（`roles.json` + `magnets.csv` + `README.md`）。**只导出文字数据，绝不把封面图或图片地址写进仓库**（封面是 NSFW）；批量爬取每 20 个角色和结束时自动导出，也可 `POST /api/crawl/library/export` 手动触发。导出时角色名以角色列表为准（缓存里可能是「标签 55」这种占位名）
  - **网络代理**（`madouqu.js` 的 `resolveProxy` / `createProxyConnector`）：设置项 `crawlProxyUrl`，默认 `auto`（先 `HTTPS_PROXY` 环境变量，再读 Windows 系统代理），也可 `direct` 或指定 HTTP 代理；实现方式是用 undici `Agent` 的自定义 `connect`：先连代理、发 `CONNECT` 建隧道，再对目标做 TLS（`allowH2` 时 ALPN 协商 h2）。**别改成 `NODE_USE_ENV_PROXY`/环境变量**：内置 fetch 只认启动参数 `--use-env-proxy`，运行时设置无效；也别用 `https.request`（Cloudflare 520）。代理配置变化时会销毁旧连接池重建
  - **JAV 来源 = 本地资源库 + 浏览器自动化脚本，后端不访问 JAV 站点**（`server/src/lib/jav-library.js` + `routes/jav-library.js` + `components/crawl/CrawlJavLibrary.tsx`）：数据来自①用户浏览器里的书签脚本（`server/src/assets/ltxlib-bookmarklet.js`：读 ltxlib 页面上**已显示**的链接、页面自带的 `__LTX_INIT__` 作品信息，并挂钩 `clipboard.writeText` / `clipboard.write` / `execCommand('copy')` / `copy` 事件，页面自己的复制按钮一按就把内容送过来）②界面里粘贴的文本。**后端不访问任何 JAV 站点，也不要加**——ltxlib 的链接只在它自己的加密接口里（ECDH/AES-GCM 加密传输），`robots.txt` 禁止抓 `/api/`，评估见 `docs/crawl-tab/jav-sources.md`；书签脚本用法见 `docs/crawl-tab/ltxlib-assistant.md`。站点对 `HeadlessChrome` 的 UA 返回 403，**不要靠改 UA 去绕**（那是规避它的拦截）；书签脚本只能由用户在自己的浏览器里验证
    - **逐女优采集脚本**（`scripts/jav-collect.mjs`，2026-12-13 用户决定加的）：真实 Chrome 有头窗口（独立资料目录 `server/data/jav-browser-profile`，CDP 驱动）逐个女优点页面自己的「批量操作 → 复制全部链接」，挂钩剪贴板写入拿到文本，解析后写 `jav-library/actresses/<女优>.txt`（一行一条）+ `jav-library/index.json`，并 POST `/api/jav/import` 进资源库；断点续跑状态在 `server/data/jav-collect-state.json`，日志 `logs/jav-collect.log`。**只点这两个按钮，绝不点「全部添加到下载」「批量设为已下载」**（那会改站点上的账号数据）；不访问站点接口、不解密、不伪装 UA、不做反检测，遇到 Cloudflare 验证 / 年龄确认页就停下等用户处理。默认每个女优之间随机等 4~7 秒（全量 1824 个女优约 4~5 小时）。**站点给的主链接多数是 ed2k、少数是磁力**，两种都存。书签脚本仍保留给单页 / 其它站点
    - **窗口不抢焦点**：用 `Emulation.setFocusEmulationEnabled` 让页面以为自己是焦点页，**不要在每个女优前调 `Page.bringToFront`**（那会让 Chrome 窗口每 4~7 秒跳到前台，用户没法干活）；只有复制失败兜底时才提一次前台。Chrome 启动带 `--disable-background-timer-throttling` / `--disable-renderer-backgrounding` / `--disable-backgrounding-occluded-windows`（窗口在后台或卡片被挡也不降频），窗口位置可用 `JAV_COLLECT_WINDOW_POS=1200,40` 固定，或 `-32000,-32000` 挪到屏幕外
    - 书签脚本送数据的三级回退：① `fetch` 本机接口；② 被站点 CSP（`connect-src 'self' …`）拦掉时，开小窗打开 `GET /api/jav/bridge`（桥接页，与后端同源）并用 `postMessage` 传数据，桥接页 POST 给导入接口后把结果回传并自动关窗；③ 弹窗也被拦时复制 JSON 到剪贴板，由用户在「粘贴导入」粘贴。**别把第②级删掉只留 fetch**——ltxlib 上 fetch 必然失败（实测 CSP 拦截：`blockedReason=csp`）
    - 存储 `server/data/jav-library.json`（原子写）；按番号归类（没给番号时从标题 / 链接名里认），同一番号多次导入合并、链接按 URL 去重；磁力 / ed2k 分别解析出哈希、名称、大小
    - **一条记录里的链接可以属于多部作品**（列表页「批量操作 → 复制链接」）：`normalizeItems` 按番号拆成多条——每条链接的番号依次取自 ① 链接名 ② 页面自身番号（作品页）③ 记录里的 `text`（复制出来的原文）中该链接之前最近的番号 ④ 都没有则归到来源页面这一条。页面上的标题 / 封面只属于页面自身那一部；其余作品用随记录附带的 `catalog`（页面 `__LTX_INIT__.firstPage.items`）补全。**别把列表页的标题当成作品标题**（旧版就是这么错的）
    - 封面走共用的图片代理 `/api/crawl/cover`：读取 / 导入时把库里封面用到的图床域名登记进白名单（`madouqu.js` 的 `allowJavCoverUrls`），**本机 / 内网地址一律不放行**（防 SSRF）；这些域名回源时不带国产源站的 referer
    - 导入接口有来源白名单：`settings.js` 的 `javImportOrigins`（默认 `https://ltxlib.dpdns.org`）；**本机前端（localhost / 127.0.0.1）与无 Origin 的本机请求必须放行**（前端自己的粘贴导入会带 `Origin: http://localhost:5173`，漏了会被 403 拦住），其他网站发来的导入一律 403。书签脚本用 `text/plain` 发送（简单请求、且后端对这种请求体单独放开到 5MB），`app.js` 里 `/api/jav/import` 的私有网络响应头与文本解析必须放在 `cors` / `express.json` 之前
    - 验证：`scripts/verify-jav-library.mjs`（解析 / 归类 / 去重 / 接口 / 桥接页）、`scripts/verify-jav-bookmarklet.mjs`（本地假作品页带同样的 CSP + 无头 Chrome；书签脚本里写死的 3002 端口靠测试里的转发代理指到随机端口，Chrome 用 `--proxy-bypass-list=<-loopback>` 让本机地址也走代理）
- 全屏播放层（视频页签点开视频后）已从旧 `VideoPlayer` 换成移植 JavBoss 的 video.js 播放器：
  - `components/feed/FeedWatchOverlay.tsx`（顶栏/播放列表/进度记忆/快捷键） + `components/player/BossVideoJsPlayer.tsx` + `components/player/boss-player.css`
  - 控制条显隐规则与 JavBoss 补丁一致：只在鼠标进入播放器底部 96px 热区时显示（`boss-controls-visible` class），键盘快捷键不唤出；播放器根节点常驻 `player-shell`，控制条是覆盖在视频底部的渐变层
  - 进度条悬浮帧预览走 `/api/frame`；快捷键统一在 overlay 的 document keydown 处理（JavBoss 默认键位 + ↑/↓ 切歌 + Esc），video.js 自身 hotkeys 关闭（`userActions: { hotkeys: false }`），避免双处理
  - 转码模式对 `player.duration/currentTime/buffered/scrubbing` 做了覆盖，把相对转码流映射成原视频的绝对时间轴；seek 时换 `?t=` 重新拉流转码流；拖拽期间只更新显示、松手才换流
  - video.js 体积较大：`FeedWatchOverlay` 用 `React.lazy` 按需加载 `BossVideoJsPlayer`（首屏 bundle 不变）；旧的 `components/VideoPlayer.tsx` 只给经典界面 Watch 页/经典网格用（冻结维护），不要再往它加新功能
- 后端数据库为 `server/data/media.db`（better-sqlite3，WAL 模式）
- 数据模型（3 张表）：`video_files`（视频）、`image_files`（图片，含 dir_path）、`image_folders`（文件夹元数据）。
  标签是记录在行的 JSON 数组，元素为字符串（仅一级标签，无层级前缀匹配）。`video_files` 与 `image_folders` 各含收藏字段 `is_favorite`（0/1）与 `favorited_at`（秒级时间戳，0=未收藏）——收藏粒度是「视频文件 / 图片文件夹」，单张图片不单独收藏
- `db/` 分层：`database.js`（连接/schema/事务/基础查询）→ `helpers.js`（通用行 CRUD + 按表参数化的标签操作）→ `videos.js`/`images.js`（领域薄封装）；桶文件 `index.js` 只导出领域函数和 `runTransaction`
- 视频播放两条路：`/api/stream` 原样 `sendFile`（浏览器能直解的编码）；不能直解的（HEVC、10-bit H.264、MPEG-2 等）走 `/api/stream/transcode`——spawn ffmpeg 边转边播（H.264 8-bit + AAC 的 fmp4 管道流，`?t=` 定位起始秒，客户端断开必须杀进程），判定依据是 `/api/stream/info`（ffprobe 探测 + `isBrowserPlayable` 白名单，结果按 mtime+size 做内存缓存）
  - 转码落盘缓存（默认开启）：`t=0` 的完整转码边播边写 `缓存目录/{路径hash}-{mtimeMs}-{size}.mp4`（临时文件 + 原子 rename；写流 finish 与进程退出码两个事件都到齐才结算）；命中缓存后 `t=0` 直接 `sendFile`（Range/206），`t>0` 从缓存 stream copy 切片（不重编码）。缓存统计/清量在 `media.js` 尾部，源文件 mtime/size 变化后旧版本由 `pruneStaleTranscodes` 清理
- 前端（`client/src/`，React + Vite）分层：
  - `api/`：对后端的所有 fetch 封装（`index.ts`）+ 请求/响应类型（`types.ts`）；组件不直接发请求
  - `lib/mappers.ts`：`MediaFile` → 界面类型 `VideoItem`/`ImageItem`；`lib/media-utils.ts`：路径/hash/格式化/URL 生成/`normalizeSearchQuery`（搜索词归一化）等纯函数
  - `lib/store/`：状态按领域拆成 `useVideoLibrary`（视频加载/过滤排序/洗牌/推荐/收藏）、`useImageLibrary`（图片文件夹/目录内图片/收藏）、`useTags`（标签增删改，DB 是唯一数据源，无 localStorage 副本）、`usePathSelection`（通用路径多选纯 UI 状态，视频与图片文件夹各持有一份；入口是 Ctrl/⌘+点击或网格框选，无「多选」按钮）；`lib/MediaContext.tsx` 只做组合，对外仍是单一 `useMediaStore()`
  - `components/ui/` 只保留实际使用的 shadcn 组件（当前仅 `context-menu.tsx`），需要新组件时再用 shadcn CLI 添加
- 多选与批量标签：选中集合是纯前端状态（不入库）；多选方式为 `Ctrl/⌘+点击` 或 `MarqueeSelect` 鼠标框选（视频网格与图片文件夹网格共用，无「多选」按钮）。批量加标签的唯一入口是 `MediaContextMenu` 右键「打标签」：视频与文件夹共用同一菜单组件（打标签 / 收藏 / AI 自动打标签 / 打开所在位置 / 删除，结构必须保持一致），多选时打标签、收藏与 AI 作用于全部选中项（公共标签勾选、批量接口写入），单卡时只作用当前项；不再有网格批量工具栏。菜单支持可选的 `scopePaths`（标签管理行内复用，覆盖默认网格选中作用域）。视频标签写 `POST /api/videos/tags/batch-add`、文件夹写 `POST /api/image-folders/tags/batch-add`，两者单事务且标签体系互相独立；「标签管理」与「AI 自动打标签」入口固定在头部右上角（`MediaContext.tsx` 的 `tagManagerOpen`，`pages/Home.tsx` 顶层唯一 `<TagManagerDialog>`，内部再开 `AutoTagDialog`），按 `currentTab` 自动切换视频/文件夹数据源；右键「AI 自动打标签」通过全局 `autoTagRequest/openAutoTag` 由 Home 顶层统一渲染（`initialScope='filtered'`，作用域=右键范围）
- 标签管理（`TagManagerDialog`）：条目搜索（名称/路径/标签）+ 本地勾选 + 右键批量标注（复用同一 `MediaContextMenu`，`scopePaths` 取当前视图内勾选项）；**未标注 / 已标注列表的条目行同样支持直接右键标注与 `Ctrl/⌘+点击` 多选**（本地 `itemSelection`，切换视图时清空，行显示选中高亮）；标签行右键重命名/删除；条目点击打开时，推荐流（`viewMode==='feed'`）通过 `feedWatchVideoId` 交给 FeedHome 打开新版全屏播放层，经典界面才 navigate 到 `/watch/:id`
- 图库（图片 Tab）：按文件夹浏览，文件夹卡片与视频卡片同构（16:9 封面/数量角标/标签/多选勾选），点击进入文件夹仍是旧版图片网格 + 灯箱；多选/右键打标签/标签管理/AI 与视频共用同一套组件与交互（`MediaContextMenu`、`MarqueeSelect`、头部 `TagManagerDialog`），标签仍按类型独立；图片浏览抽成 `components/gallery/ImageGallery.tsx`，经典界面（MediaGrid 图片分支）与推荐流（FeedHome 图片 tab）共用，**全站唯一 `<ImageLightbox />` 在该组件内渲染**；`components/home/TabSwitch.tsx` 为两套头部共用的视频/图片切换
- 收藏（Favorites，视频文件 / 图片文件夹粒度，与标签同粒度）：**DB 是唯一数据源**（`video_files`/`image_folders` 的 `is_favorite` + `favorited_at`，前端 state 只做镜像，无 localStorage 副本）。写入走 `PUT /api/videos/favorite`、`PUT /api/image-folders/favorite`（body `{ paths, favorite }`，单条也传数组；服务端单事务、只更新有变化的行、用 `updateRow(..., { touchUpdatedAt: false })` 不刷新 `updated_at`，避免收藏动作改写前端的「上传时间」）；两个 GET 列表项带 `isFavorite`/`favoritedAt`。db 层是 `videos.js` 的 `setVideoFavorites` 与 `images.js` 的 `setFolderFavorites`（文件夹收藏 lazy 建元数据行），store 层同名方法，api 层是 `setVideosFavorite`/`setImageFoldersFavorite`。UI 入口：推荐流视频网格卡片**右上角**爱心（经典界面 `VideoCard` 仍在左下角）、图片文件夹卡左下角爱心、`MediaContextMenu` 右键「收藏 / 取消收藏」（与打标签同一作用域，多选批量）、推荐流类别栏最左侧内置「收藏」类别（`FAVORITES_CATEGORY_ID` 在 `useFeedConfig.ts`，不在 `feedCategories` 里 → 不落 localStorage、不可删改；按 `favoritedAt` 倒序）、图库工具栏「只看收藏」开关、全屏播放层顶栏爱心。推荐流全屏层打开时播放列表用**打开那一刻的快照**（`watchTarget.playlist`），否则「收藏」视图里取消当前视频收藏会让实时列表收缩、播放层 index 错位甚至卸载；收藏状态在播放层里从 `rawVideos` 实时读取
- 推荐流视频位统一为播放器（`components/feed/HeroPlayer.tsx` 的 `variant='hero' | 'tile'`）：主推位 / 侧栏推荐位 / 网格卡片都是同一个播放器组件，尺寸由父容器决定（`FeedHome` 的 `FEED_GRID_CLASS` 与侧栏 gridTemplateRows）；`components/feed/FeedPlayerTile.tsx` 只负责网格卡片额外装饰（`MediaContextMenu` 右键菜单、多选勾选、收藏爱心、选中高亮）。行为：主推位自动静音播放；`tile` 悬停 400ms 后才挂载 `<video>` 静音预览（**同一时刻只加载一个视频**，否则 400+ 个视频同时解码会卡死浏览器），移出立即卸载；控制条/路径行随悬停显隐；点击画面（`button` / `[data-no-open]` 除外）打开全屏沉浸播放层；多选点击用 `onClickCapture` 拦截，保证按钮与控制条的可点击性。经典界面仍用旧的 `VideoCard`（冻结维护）
- 搜索（视频）：搜索词统一走 `normalizeSearchQuery`（`lib/media-utils.ts`：trim、去成对引号、全角空格转半角、反斜杠转 `/`、小写；推荐流与经典界面共用 store）。**搜索是全局的**：`useVideoLibrary` 在搜索生效时跳过 `tagFilters` 过滤，`FeedHome` 在 `searchActive` 时跳过类别锁定标签 / 用户标签 / 收藏视图过滤，并且不渲染主推/侧栏、结果全部进网格（否则 1 个结果只显示成主推播放器，或隐藏筛选条件让用户误以为“搜不到”）；点类别栏会清空搜索。匹配字段为标题 / 完整路径 / 标签。图片 Tab 的搜索同样做归一化，但仍叠加可见的标签筛选与「≥N 张」
- 界面版本：**推荐流（抖音版）为默认主界面**（`useFeedConfig` 无本地偏好 → feed，显式保存 `classic` 才用经典），后续新功能只在推荐流维护；经典界面保留可用但**冻结维护**（README「界面版本」已说明）。切换界面或切 Tab 时统一关闭灯箱（`MediaContext.setTab`），图片多选随图库卸载清理
- AI 自动打标签：运行时设置 `llmBaseUrl/llmModel/llmApiKey`（OpenAI 兼容 `/chat/completions`；**API Key 只存服务端**，读写设置走 `getPublicSettings()` 掩码，只给 `llmApiKeySet`）；`lib/llm.js`（fetch 调用 + 超时/断连 abort + Key 脱敏）→ `lib/auto-tag.js`（中文 prompt + 健壮解析：围栏/脏文本/漏文件对齐/候选外标签过滤，输出与输入等长同序）→ `routes/auto-tag.js`（suggest/test，LLM 未配置或失败统一 502 可读错误）。前端只负责分批请求 + 人工审核，确认后复用 batch-add 落库（模型建议不直接写库）

## 配置与环境变量

- `.env` 的值是纯字符串，**不会进行算术运算**：配置项只写纯数字 / 纯字符串
  - 反例：`UPLOAD_MAX_FILE_SIZE=10 * 1024 * 1024 * 1024` 会被 `parseInt` 截断成 `10`（字节）
- 解析数字配置用 `Number()` + 有效性校验，非法值告警并回退默认值；不用 `parseInt` 静默截断（见 `server/src/config.js`）
- `.env` 里的路径一律用**绝对路径**；相对路径会相对于进程 cwd 解析，启动目录不同结果就不同
- `.env` 是敏感文件：不提交、不打印内容、不让 AI 读取或修改
- 运行时偏好（前端设置面板可改）不走 .env：`server/src/lib/settings.js` 读写 `data/settings.json`（与数据库同目录，原子写），保存即生效不用重启；对应路由 `routes/settings.js`（`GET/PUT /api/settings` + `POST /api/transcode-cache/clear`）。新增可运行时修改的配置项：DEFAULTS 加默认值、`sanitize` 加校验、`updateSettings` 加白名单分支（非法值抛 Error → 路由 400）
- 设置面板还会展示**只读的扫描路径**：`GET/PUT /api/settings` 的响应里带 `mediaPaths`（即启动时读到的 `config.mediaPaths`，来源 `.env` 的 `MEDIA_PATHS`），改路径必须改 .env 并重启后端；前端类型是 `AppSettings.mediaPaths: string[]`，展示在设置面板「扫描与媒体库」页
- 设置面板（`components/settings/SettingsDialog.tsx`）是「左侧分类导航 + 右侧内容区」的桌面式布局，默认 920×700 可拖拽缩放（记忆 key `mediatube.settings.size.v2`；改默认尺寸/最小尺寸时记得升 key，否则老尺寸会一直被沿用）

## 数据库（better-sqlite3）

- 使用 `better-sqlite3`；禁止引入 `sql.js` 这类「内存库 + 手动全量导出落盘」的方案——那是在用户态重复实现 SQLite 的本职工作，慢且容易把库文件写坏
- 打开数据库后启用 WAL：`db.pragma('journal_mode = WAL')`；`media.db-wal` / `media.db-shm` 是正常产物，不要删
- 多步写操作必须包事务（`runTransaction`）：要么全部生效，要么全部回滚
- 取自增 id：`db.prepare(...).run(...).lastInsertRowid`
  （教训：sql.js 没有 `getLastInsertRowid` 方法，曾导致 INSERT 成功但接口报错、数据未落盘的隐性 bug）
- schema 用 `CREATE TABLE IF NOT EXISTS` 在启动时建表即可；新增字段（如 `video_files.last_position`）通过启动时 `PRAGMA table_info` + `ALTER TABLE ADD COLUMN` 兼容旧库，仍属一次性迁移逻辑，不要写复杂版本迁移框架
- 语义相同的表不要搞两套并行结构（曾经的 `video_tags` / `path_tags` 重复，已合并并废弃关联表模式）
- 标签的「读出-修改-写回」统一走 `helpers.js` 的 `mutateTags(table, locator, transform)`：`locator` 传 `{ where }` 改单行（自动维护 updated_at），传 `{ hasTag }` 改所有含该标签的行（包事务、不动 updated_at）；transform 结果统一去重去空。不要在业务层复制这段逻辑（`addVideoTag`/`removeVideoTag`/`addFolderTag`/`removeFolderTag`/`renameTag`/`deleteTag` 都只是它的薄封装）。`table`/`where` 的列名只传代码内硬编码常量，不接受用户输入
- 通用行 CRUD 走 `helpers.js` 的 `getRows(table, { where, query, searchColumns, limit, orderBy })`/`getRow(table, where)`（即 `getRows(table, { where, limit: 1, orderBy: null })[0]`，不带排序——并非所有表都有 created_at）/`insertRow(table, row)`（row 是 `{ 列名: 值 }`）/`updateRow(table, where, patch, options?)`/`deleteRow(table, where)`；`updateRow` 默认刷新 `updated_at`，传 `options.touchUpdatedAt === false` 可跳过（用于收藏这类「不是文件内容变化」的字段，避免改写前端用 `updated_at` 计算的「上传时间」）；表名一律传 `database.js` 的 `TABLES` 常量，helpers 入口白名单校验、非法表名直接抛错（表名拼进 SQL 无法参数化）；`where` 是定位对象（如 `{ path: '...' }`，支持多列 AND 定位），统一由内部 `whereClause` 生成 SQL 片段，空 `where` 抛错防全表误操作。`getRows` 的 `where` 做精确匹配（任意列），`query` 在 `searchColumns`（默认 `['name', 'path']`）上模糊搜。**不设字段白名单**——能否更新某列由领域层调用前自行判断，helper 只做纯执行；`updateRow` 内部自动排除定位列与 `updated_at`（后者由它统一维护）。`getRow`/`getRows` 返回**原始行**（tags 是 JSON 字符串），需要解析标签时由领域层自己 `parseTags`/`.map(parseTags)`。新增表操作先看能否复用这些 helper，发现重复就提取。`database.js` 只放连接/schema/事务/基础查询；`helpers.js` 是内部工具不通过桶文件导出。标签按媒体类型拆分、互不影响：视频标签只动 `video_files`，图片标签只动 `image_folders`；标签聚合/整表改写走 helpers 的 `getTags(table)`/`renameTag(table, from, to)`/`deleteTag(table, tag)`，对外 API 是 `videos.js`/`images.js` 的薄封装（`getVideoTags`/`getFolderTags` 等），路由按 `type=video|image` 分发

## 错误处理与日志

- 记录未知错误时打印**完整 Error 对象（含堆栈）**：`console.error('[X] Error:', err)`；不要只打印 `err.message`——只有一句话的日志在排查时等于没有日志
- 吞异常（catch 后 return null / false）只用于「预期内的失败」；意外错误要让它浮出水面
- 手动写重要文件：先写临时文件再 `rename`（原子替换），避免进程中断把目标文件写坏

## 文件与路径安全

- 所有来自请求的文件路径，服务前必须校验落在允许的根目录内（`isPathAllowed`），防目录遍历
- 用用户输入拼接目录时防 `../` 逃逸：`path.resolve` 之后必须仍位于根目录内
- 扫描同步的防御性规则：本次未扫描到的根目录（如移动硬盘未挂载）下的记录**不参与清理**，防止磁盘离线导致批量误删；跳过根目录时必须打警告日志
- 扫描遍历（`walkDirAsync`）**不要给 fast-glob 传 `stats: true`**：盘符根目录（如 `D:\`）下有 `System Volume Information` 这类无权限项时，`suppressErrors: true` + `stats: true` 会让整个遍历**静默返回空数组**（fast-glob 3.3.3 实测），扫描器会误判整盘没有文件、进而清理掉该盘已有记录。现在改为先只取路径、再对媒体文件逐个 `fs.promises.stat`（只 stat 媒体文件，耗时与 `stats: true` 相当）。另外 `scanner.js` 对「盘符根目录扫出 0 个文件但目录非空」的情况跳过清理作兜底
- 想扫整盘就把盘符根目录（`D:\`）直接写进 `MEDIA_PATHS`：注意会连盘上所有目录的媒体一起入库（如 QQ 接收目录的图片），不是只扫根目录那一层

## 代码风格

- 函数提取原则：**多次调用的才提取成函数**；只调用一次的逻辑直接内联到调用处 + 注释说明，不要为了「看起来结构化」到处建一次性小函数
  - 模块内专用函数放文件顶部区块（模块状态之后、导出函数之前），注释标「模块内专用」；单次调用内联后不留空壳函数
  - 例外：db 层领域薄封装（`videos.js`/`images.js`）是分层 API，即使某个只被调用一次也保留——它是路由/服务层调用边界，内联会破坏「数据库」章节的分层约定
- 重复实现只留一份：发现第二处复制就提取公共函数（如 ffmpeg 截图、ffprobe 元数据）
- 路由层重复的 try/catch 模板用 wrapper 统一（见 `tags.js` 的 `handle()`）
- 字段更新的 if 链改为白名单数组 + 循环（见 `updateMediaFile`）
- 能用成熟库就不手写：
  - 静态文件 / Range 流式传输 → `res.sendFile`（内置 206 / 416 / Content-Type），不手写流
  - 目录遍历 / glob → `fast-glob`，不手写递归 `readdir`
- 死代码直接删：注释掉的代码、无人调用的导出、前端已不再请求的路由。删除前先 grep 验证调用方（包括前端仓库）
- 以 `[` 开头的语句，上一行结尾必须保留分号（ASI 陷阱）：否则会被解析成对上一行表达式的下标访问，报 `Cannot access 'x' before initialization`（见 `server/src/config.js` 目录初始化处的 `;[` 写法）
- ESM（`"type": "module"`）里没有 `__dirname`/`__filename`：用 `path.dirname(fileURLToPath(import.meta.url))` 推导（见 `server/src/config.js`）。注意 `||` 短路会掩盖这类错误——env 配齐时右侧不求值、一切正常，缺配时才抛 `ReferenceError`，属于隐性 bug
- 解析配置/用户输入的数字一律用 `Number()` + 校验回退，**绝不用 `Function()`/`eval`**：任意字符串会被当代码执行，且非数字输入会直接抛异常
- 局部事件处理函数不要与同名 props 重名（遮蔽后 `onEnded?.()` 会变成自递归）：`VideoPlayer` 内 `ended` 处理函数命名为 `handleEnded` 而不是 `onEnded`（曾导致视频播完时 `Maximum call stack size exceeded`、自动下一个失效）
- 使用第三方库的 API 前先看文档 / 类型定义，不凭记忆猜
  （教训：fast-glob 的统计字段是 `entry.stats` 不是 `entry.stat`，猜错曾导致文件同步功能整体静默失效）

## 重构纪律

- 保持外部行为不变：API 路径、请求 / 响应结构、数据库 schema（除非带迁移）、目录结构
- 内部函数改名要全局改完并 grep 验证没有遗漏
- 验证一律用隔离环境：临时 `DB_PATH` + 临时媒体目录 + 空闲端口起服务做冒烟测试，**绝不碰真实数据**
- 交付前跑通关键路径：模块能加载、核心接口返回 200、写操作能落盘

## npm / workspaces

- 依赖统一在根目录 `npm install`；子目录只保留各自的 `package.json` 声明依赖
- npm 没有裸 `npm server` 这种写法，自定义命令必须是 `npm run <name>`
- 变更依赖后跑 `npm ls --depth=0` 检查有无 missing / invalid
