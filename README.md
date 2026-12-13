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

```bash
# 1. 安装依赖（npm workspaces，根目录一次装完前后端）
npm install

# 2. 配置媒体目录：编辑 server/.env（见下文）

# 3. 启动后端（:3002）
npm run server

# 4. 启动前端（:5173），浏览器打开 http://localhost:5173
npm run client
```

Windows 下直接双击根目录的 `start_app.bat`（或 `启动 MediaTube.bat`）即可一键启动后端 + 前端，前端端口就绪后自动打开 http://localhost:5173：

- 首次运行会自动 `npm install`，之后秒开；如果检测到**已经在运行**，只打开浏览器、不会重复起进程
- `start_app.bat /hidden`：后台启动（无窗口，日志与开机自启同一份 `logs\dev-autostart.log`）；`/nobrowser`：不自动打开浏览器（可组合，如 `start_app.bat /hidden /nobrowser`）
- 前台模式下**关掉命令行窗口 = 停止服务**（也可以 `taskkill` 掉 3002 / 5173 端口的进程）
- 脚本会把 `C:\Program Files (x86)\ffmpeg\bin` 补进 PATH（没有的话缩略图/转码会自动降级，不影响浏览）

> **JAV 页签需要一个内置 JavBoss 运行时**：`javboss-runtime/`（约 180MB，含 exe / web / 播放器资源）作为外部资源**不进 git**。新机器 / 新 clone 从 [Releases](https://github.com/singing4you/media-browser/releases/tag/javboss-runtime-2026.11.30) 下载 `javboss-runtime-win64.zip`（约 70MB，不含个人 data/logs/temp），解压成项目根目录的 `javboss-runtime/` 即可；没有它 JAV 页签会提示未连接，其他功能不受影响。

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

主页顶部的「视频 / 图片 / JAV / 资源」四个页签里，**JAV 页签内嵌 [JavBoss](https://github.com/Solr159/JavBoss) 自己的 Web UI**（推荐流与经典界面都有）：

- `javboss/` 是 JavBoss 源码的**原封不动副本**（从 `C:\Users\Administrator\Desktop\JavBoss-main` 完整搬入），不参与本仓库的构建与启动，只作归档/源码查看用；升级 JavBoss 时整目录替换即可。
- `javboss-runtime/` 是**内置的 JavBoss 运行时**（从已安装的 `D:\JavBoss` 完整复制过来：`javboss.exe` + `web/dist` + `internal`（mpv/ffmpeg）+ `data`（配置/缓存）+ `config.toml`）。后端启动时会自动拉起它（先探测 `http://127.0.0.1:8655/healthz`，已有 JavBoss 在跑就直接复用），日志写到 `logs/javboss.log`；后端退出时如果 JavBoss 是它拉起的会一起关掉。约 230MB，作为外部资源不纳入 git（`.gitignore` 已忽略）。
  - 换机器 / 新 clone：从 [Releases](https://github.com/singing4you/media-browser/releases/tag/javboss-runtime-2026.11.30) 下载 `javboss-runtime-win64.zip`（约 70MB，只含运行时本体，**不含 data/logs/temp**），解压成项目根目录的 `javboss-runtime/` 即可；首次启动会自动生成 `data/`（JavBoss 数据库/封面）、`logs/`、`temp/`。
  - 如果要迁移自己原来的 JavBoss 数据，把原 `D:\JavBoss\data` 覆盖到 `javboss-runtime/data` 即可（这个目录含个人浏览记录，不要上传到公开仓库）。
  - 环境变量覆盖：`JAVBOSS_RUNTIME_DIR`（运行时目录）、`JAVBOSS_PORT`（默认 8655）、`JAVBOSS_AUTO_START=0`（关闭自动启动）。
  - JavBoss 的 MPV 播放会话目录固定使用 `javboss-runtime/temp`（后端启动时创建；每次拉起前清理上次强杀残留的 `javboss-mpv-*`），避免某些受限环境系统 `%TEMP%` 不可写导致「播放文件失败」。MPV 窗口由 JavBoss 自己拉起，和 JavBoss 原来的播放行为一致。
  - 页签里未连接时也有「启动 JavBoss」按钮（调用后端 `POST /api/javboss/start`），不用去托盘找程序。
- 页签用 iframe 加载 JavBoss 独立进程的网页（默认 `http://localhost:8655`），**不复制、不改写** JavBoss 的任何页面或接口；目录扫描、JAV 刮削、MPV 播放、登录态都还是 JavBoss 自己的。
- 使用前不用手动启动 JavBoss（默认自动启动；默认端口 `8655`，默认密码 `admin`）。页签会自动探测：未启动时显示提示与「启动 JavBoss / 重新检测 / 在新窗口打开」，之后每 5 秒自动重试，启动后自动加载。
- 切到别的页签再切回 JAV，JavBoss 页面不会重载（浏览位置、登录态保留）。
- 首次在页签里打开需要登录（JavBoss 自己的登录页）；如果浏览器里已经登录过 `localhost:8655`，会复用同一个 Cookie，无需重复登录。
- 改了 JavBoss 的 `config.toml` 端口时，在 `client/.env` 里设 `VITE_JAVBOSS_URL=http://localhost:新端口`（或改 `client/src/config.ts` 的默认值）即可。
- **播放器控制条补丁**：`javboss-player-patch/` 里放了一个**不改 JavBoss 源码**的补丁（CSS + JS），让 JavBoss 网页播放器的底部控制条/进度条**只有鼠标移到播放器底部时才显示，按快捷键不会唤出**。已应用到当前安装的 `D:\JavBoss\web\dist` 以及随项目内置的 `javboss-runtime/web/dist`（部署脚本 `apply.ps1` 会备份原 `index.html`）；升级 / 重装 JavBoss 后重新执行一次脚本即可，回滚用 `-Revert`。仓库里的 `javboss/` 源码仍是原封不动的上游副本，补丁只作用于构建产物目录。

![JAV 页签](docs/jav-tab/jav-tab.png)
![JavBoss 未启动时的提示](docs/jav-tab/jav-offline.png)

### 麻豆视频 / 麻豆模特（JAV 页签内的两栏）

JAV 页签顶部多了三个子页签：**JavBoss / 麻豆视频 / 麻豆模特**（JavBoss 的 iframe 常驻，切到另外两栏只是隐藏，不重新加载）。

- **麻豆模特**：按资源站的角色（模特）分组，卡片显示封面、作品数、本地已匹配到的视频数；点进去是该模特的作品列表，每部作品带封面、日期、分类、资源站链接和本地已匹配到的文件名。
- **麻豆视频**：本地扫描到的视频逐条列出，显示匹配到的资源站作品 / 模特 / 置信度；可以按「已匹配 / 未匹配」筛选、按文件名 / 标题 / 模特搜索；右上角「重新削刮」重新跑一遍匹配。
- 削刮是**纯本地字符串匹配**：把 `video_files` 的文件名 + 上级目录，和已抓取的资源站作品标题做字符二元组（bigram）倒排 + Dice 相似度；模特优先取路径里出现的角色名，否则用命中作品的角色名。**不访问资源站**。
- 结果存 `server/data/madou-matches.json`（和数据库同目录，不进仓库）；接口：`GET /api/madou/models`、`GET /api/madou/works?role=`、`GET /api/madou/matches?filter=`、`POST /api/madou/scan`。
- 验证：`node scripts/verify-madou.mjs`（临时 DB + 临时资源站缓存，不碰真实数据）。

![JAV 页签里的麻豆模特](docs/crawl-tab/10-jav-madou-models.png)
![模特的作品与本地匹配](docs/crawl-tab/11-jav-madou-model-works.png)
![麻豆视频：本地视频的削刮结果](docs/crawl-tab/12-jav-madou-videos.png)


## 资源页签（国产资源磁力链接）

「资源」页签是资源挑选与获取界面，落地页是**左边角色栏 + 右边作品网格**：一个搜索框同时搜角色和片名；点角色进入该角色的作品页；每部作品都带封面与磁力链接，可挑选、单条 / 批量复制、导出 CSV。只记录磁力链接，不下载任何视频文件。

- **来源分类**：左侧来源栏「国产」= 从源站抓取（麻豆区 / 糖心 / JVID 等，源站默认 `madouqu4.shop`）；「JAV」= 本地 JAV 资源库（书签脚本 / 粘贴导入，见下文）；以后接新来源只需在来源栏加一项。
- **源站地址随时可换**：来源栏底部「源站」→ 输入新地址 →「测试连接」（返回角色数量、延迟、示例）→「保存并切换」，保存即生效不用重启（存 `server/data/settings.json` 的 `crawlSourceUrl`）。角色列表与抓取结果按源站分别缓存，切换后重新抓即可。高级项里可手填「额外封面域名」（图片 CDN 换域名且还没抓到新封面时才需要）。
- **角色栏**：按作品数倒序的**热门角色前 300 个**（源站共 2392 个标签，全量拉要一分多钟），第 1 页先返回、其余自动补齐；列表缓存 12 小时，过期时先显示旧数据并后台刷新。搜索框里输入角色名会过滤这一栏；找不到的角色**回车直接抓取**（或粘贴源站标签页地址），后端按 slug 精确查标签。窄屏（<1024px）没有侧栏，用一个角色下拉框代替。
- **全部作品（落地页）**：右侧网格展示**本地已抓取的全部作品**（约 1.06 万部，同一部作品挂在多个角色标签下时按视频 id 去重），按发布日期倒序；卡片左上角标出所属角色。这是本地数据，打开页面就能看，不用回源站。
- **一键爬取全部角色**：右上角「一键爬取全部角色」不用先选角色——会按列表逐个抓取全部 300 个角色（已抓过的自动跳过），**每个角色之间随机等 4~8 秒**避免源站封 IP，页面上有进度条（已处理角色 / 当前角色 / 已抓作品与磁力 / 预计剩余时间），可随时停止、继续；抓完自动写入仓库的 `crawl-library/`。
- **结果缓存**：每个角色的结果缓存在 `server/data/crawl-cache/tag-<源站hash>-<tagId>.json`。选中角色时命中缓存直接秒出（标「本地缓存」）；「重新抓取」忽略缓存回源站。
- **封面**：抓取结果里带每部作品的封面地址，统一走后端代理（源站图片有防盗链）并落盘缓存到 `server/data/crawl-cache/covers/`；抓取完成后后台批量预缓存（页面可见的封面优先），之后源站图片失效也能显示。老域名 `md.hm1225.cyou` 的封面会自动改走 `img.madouqu4.shop` 同路径镜像。
- **挑选体验**：封面网格（完整显示封面，不裁切）/ 列表两种视图；点击卡片看大图详情（Esc 关闭），`Ctrl/⌘`+点击或勾选框多选，底部多选条可复制 / 导出所选；工具栏支持筛选标题/女优、「只看有磁力」、按最新 / 最早 / 标题排序、「复制全部磁力」（一行一条）与「导出 CSV」（UTF-8 BOM，Excel 直接打开）。滚动到底自动追加，一次只渲染 60 张。
- **一个搜索框同时搜角色和片名**：输入关键词后，左边角色栏只留名字匹配的角色、右边网格只留匹配的作品（标题优先，也匹配女优 / 分类 / 角色名；多个关键词空格分隔、全部命中）。数据在浏览器内存里，**边输边过滤、完全不访问网络**；点卡片看详情，详情里的角色可以一键跳到该角色的全部作品。
- **抓取过程**：在后端异步任务里跑，前端轮询拿**增量结果** —— 第一页 100 条抓完就立刻显示；进度条分「正在连接源站 / 正在抓取」两段并显示已等待秒数；同一角色同时只跑一个任务。抓取失败时若有旧缓存就回退显示旧结果并提示。
- **网络代理（重要）**：源站经 Cloudflare + 跨境链路，直连时 TLS 握手动辄几秒甚至超时，丢包时单次请求可能卡 8~10 秒。资源页的「源站」设置里有「网络代理」：默认 **自动**——先读 `HTTPS_PROXY` 环境变量，再读 **Windows 系统代理**（Internet 设置里「使用代理服务器」的地址，比如本机 127.0.0.1:7890）；也可改成「直连」或手填 HTTP 代理地址。实测同一台机器：直连抓 139 个作品要 13~50 秒，走本机代理 3~4 秒。当前生效的代理会显示在角色页源站信息旁（`代理 127.0.0.1:7890`）。
- **为什么快**：除了代理，后端还做了：① 两条独立的 HTTP/2 长连接（keep-alive 60s），页面打开期间每 30 秒「保温」一次，点「开始爬取」不用重新握手；② 各页并行、跨连接分配，单页超过 5 秒没回来就在另一条连接上对冲重发；③ 分类名映射与第 1 页并行拉；④ 选中角色时只查本地缓存、不回源站。
- **数据来源走源站 WordPress REST API**：`/wp-json/wp/v2/tags` 取角色、`/wp-json/wp/v2/posts?tags=<id>` 取该角色的作品（一次 100 条），磁力链接 / 封面 / 女优都从文章内容里解析，不逐页爬 HTML。
- 资源页签下顶栏的搜索 / 标签筛选 / 洗牌等媒体库入口隐藏；**切到别的页签再切回来，面板常驻、结果不丢**（不会重新抓取）。

### 仓库数据（crawl-library/）

「资源」页的「一键爬取」和「导出数据」会把已抓取的角色与磁力链接导出到仓库根目录的 **`crawl-library/`**（**只提交文字数据，不提交图片**；封面是 NSFW 图片，既不下载进仓库，也不写图片地址）：

| 文件 | 内容 |
| --- | --- |
| `roles.json` | 角色列表：id、名字、源站作品数、已抓作品数、磁力条数、抓取时间 |
| `magnets.csv` | 一行一个磁力链接（UTF-8 BOM，Excel 直接打开）：角色、标题、日期、分类、女优、InfoHash、磁力链接、详情页 |
| `README.md` | 数据说明与重新生成方法 |

手动导出：`curl -X POST http://127.0.0.1:3002/api/crawl/library/export`；批量爬取每完成 20 个角色、以及结束时都会自动导出一次。

接口：`GET /api/crawl/roles`（热门角色第 1 页，`?refresh=1` 强制刷新）、`GET /api/crawl/roles/more`（补齐其余页）、`GET /api/crawl/videos`（本地已抓取的全部作品，落地页用它做本地搜索）、`GET /api/crawl/search?q=&limit=`（服务端按片名搜索，脚本 / 外部调用用）、`POST /api/crawl/start`（body `{ tagId }` 或 `{ name }`，可选 `refresh` 忽略缓存、`cacheOnly` 只查缓存）、`GET /api/crawl/jobs/:id?offset=N`（轮询进度与增量结果）、`GET /api/crawl/cover?url=`（封面代理，仅源站图片域名）、`POST /api/crawl/warm`（连接保温）、`POST /api/crawl/source/test`（测试源站地址）、`POST /api/crawl/bulk/start` / `GET /api/crawl/bulk/status` / `POST /api/crawl/bulk/stop`（一键爬取全部角色）、`POST /api/crawl/library/export`（导出 crawl-library/）。

### JAV 资源库（书签脚本 / 粘贴导入）

左侧来源栏的「JAV」是本地保存的 JAV 作品（番号 / 标题 / 女优 / 封面 / 磁力或 ed2k 链接），与「国产」共用同一套网格、详情、多选、复制与导出。

- 链接来源只有两种：在浏览器里运行书签脚本（把 ltxlib 等站点页面上**已经显示出来**的链接存进来），或在界面里粘贴文本。**后端不访问任何 JAV 站点**——ltxlib 的链接只在它自己的加密接口里，`robots.txt` 禁止抓 `/api/`，评估见 [docs/crawl-tab/jav-sources.md](docs/crawl-tab/jav-sources.md)。
- 书签脚本：资源页「JAV」→「怎么从 ltxlib 保存」里复制代码，做成书签；打开作品页点一下书签，再点页面上的「复制 ed2k / 复制链接」，链接就存进来了。在女优页之类的列表页，用页面自带的「批量操作 → 复制链接」可一次存下整页，脚本会按番号拆成多部作品。每次只处理当前页面，不自动翻页。ltxlib 的 CSP 不允许页面向本机发请求，脚本会自动开一个小窗口（本机桥接页 `/api/jav/bridge`）把数据交给后端；弹窗也被拦时改为复制到剪贴板。用法与边界见 [docs/crawl-tab/ltxlib-assistant.md](docs/crawl-tab/ltxlib-assistant.md)。
- 粘贴导入：把链接文本（每行一条或整段复制的内容）贴进去，按链接名里的番号自动归类；同一番号多次导入会合并、链接不重复。
- 封面：作品封面走共用的图片代理，库里封面用到的图床域名会自动放行（本机 / 内网地址不放行）。
- 存储：`server/data/jav-library.json`（原子写）。接口：`GET /api/jav/videos?q=`（列表 / 搜索）、`POST /api/jav/import`（`{ items }` 或 `{ text }`，文本请求体上限 5MB）、`DELETE /api/jav/videos/:key`、`DELETE /api/jav/videos`（清空）、`GET /api/jav/bookmarklet`（书签脚本源码）。
- 导入来源白名单：`server/data/settings.json` 的 `javImportOrigins`（默认 `https://ltxlib.dpdns.org`）。本机前端（localhost）与无 Origin 的本机请求始终放行，其他网站发来的导入一律 403。
- 验证：`node scripts/verify-jav-library.mjs`（解析 / 归类 / 去重 / 接口）、`node scripts/verify-jav-bookmarklet.mjs`（在本地假作品页上跑书签脚本）。

![落地页：左侧角色栏 + 右侧全部作品](docs/crawl-tab/01-browse.png)
![一个搜索框同时搜角色和片名](docs/crawl-tab/09-title-search.png)
![作品封面网格：勾选、单条复制、多选条](docs/crawl-tab/02-results-grid.png)
![作品详情：大图 + 磁力链接](docs/crawl-tab/04-detail-modal.png)
![源站设置：换地址、测试连接](docs/crawl-tab/06-source-dialog.png)
![JAV 资源库：粘贴导入的作品](docs/crawl-tab/09-jav-library.png)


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
| `node scripts/verify-crawl-backend.mjs` | 资源抓取后端验证（本地 mock 源站，不依赖外网、不碰真实数据） |
| `node scripts/verify-crawl-tab.mjs` | 资源页签交互验证（headless Chrome，含一次真实抓取，顺带更新 docs/crawl-tab 截图） |
| `node scripts/verify-jav-library.mjs` | JAV 资源库验证（解析 / 归类 / 去重 / 导入接口；临时数据目录） |
| `node scripts/verify-jav-bookmarklet.mjs` | 书签脚本验证（本地假作品页 + 无头 Chrome，不访问真实站点） |

## 目录结构

```
image-viewer/
├── package.json          # npm workspaces 根（统一依赖与启动命令）
├── start_app.bat         # Windows 一键启动
├── AGENTS.md             # 项目约定（供开发者与 AI 助手遵守）
├── javboss/              # 原封不动搬入的 JavBoss 源码（独立进程，JAV 页签内嵌其 Web UI）
├── javboss-player-patch/ # JavBoss 网页播放器控制条补丁（CSS/JS + 部署脚本，不影响 javboss/ 源码）
├── crawl-library/        # 资源页导出的角色 + 磁力数据（只有文字，不含图片，提交进仓库）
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
│       │                 #   scanner（媒体库扫描同步 + 扫描后后台增强）、
│       │                 #   madouqu（源站 REST 抓取：角色/视频/磁力 + 代理 + 缓存 + 封面代理）、
│       │                 #   crawl-bulk（一键慢速爬取全部角色）、crawl-export（导出 crawl-library/）
│       ├── routes/       # videos / images / files / tags / thumbnail / crawl（资源页签）
│       └── data/         # 运行时数据（数据库 / 缩略图 / 转码缓存 / crawl-cache 抓取缓存）
└── client/               # React 19 + Vite + TypeScript + Tailwind 前端
    └── src/
        ├── api/          # 对后端所有请求的封装（组件不直接 fetch）
        ├── lib/          # mappers、媒体工具、MediaContext（全局 store）
        │   └── store/    # useVideoLibrary / useImageLibrary / useTags / useFeedConfig / useCrawl（资源爬取状态）
        ├── pages/        # Home（媒体库）、Watch（播放页）
        └── components/   # home/（经典界面）、feed/（推荐流）、gallery/、player/、jav/（JavBoss 面板）、crawl/（资源爬取面板）
```

文档截图：`docs/crawl-tab/`（资源页签）、`docs/jav-tab/`、`docs/feed-gallery/`、`docs/tag-manager-ui/` 等。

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
- 资源爬取（国产资源磁力）：`GET /api/crawl/roles`（热门角色第 1 页，`?refresh=1` 强制刷新）、`GET /api/crawl/roles/more`（补齐其余页）、`POST /api/crawl/start`（启动抓取任务，body `{ tagId }` 或 `{ name }`，可选 `refresh` / `cacheOnly`）、`GET /api/crawl/jobs/:id?offset=N`（轮询进度与增量结果）、`GET /api/crawl/cover?url=`（封面代理，仅源站图片域名）、`POST /api/crawl/warm`（连接保温）、`POST /api/crawl/source/test`（测试源站地址）
- JAV 资源库：`GET /api/jav/videos?q=`、`POST /api/jav/import`、`DELETE /api/jav/videos/:key`、`DELETE /api/jav/videos`、`GET /api/jav/bookmarklet`
- 其他：`GET /api/stream?path=`（支持 Range）、`GET /api/thumbnail?path=&size=`、`GET /api/frame?path=&t=`、`POST /api/scan`

设置（`GET|PUT /api/settings`）新增 LLM 配置：`llmBaseUrl`（OpenAI 兼容 API 根地址，如 `https://api.deepseek.com`）、`llmModel`、`llmApiKey`。**API Key 只保存在服务端**（`server/data/settings.json`），接口与日志都不下发明文，只返回 `llmApiKeySet` 表示是否已配置；PUT 时不传 `llmApiKey` 表示保持原值，传 `''` 表示清除。资源页签的源站地址 `crawlSourceUrl`（默认 `https://madouqu4.shop`）、额外封面域名 `crawlCoverHosts`、网络代理 `crawlProxyUrl`（`auto` / `direct` / `http://127.0.0.1:7890`，默认 `auto`）也存在这里，在资源页的「源站」设置里改。

## 备注

- `media.db-wal` / `media.db-shm` 是 SQLite WAL 模式的正常产物，请勿删除
- `server/data/media.db.bak-before-refactor` 是数据模型重构前的备份，确认稳定后可自行删除
- `server/data/crawl-cache/` 是资源页签的抓取缓存（`meta-<源站hash>.json` 角色列表、`tag-<源站hash>-<id>.json` 每个角色的结果、`covers/` 封面图），可以随时整个删掉，删后下次抓取会重新生成
- `crawl-library/` 是提交进仓库的导出数据（角色 + 磁力链接 CSV），**不含图片**；`server/data/crawl-cache/covers/` 里的封面图不进仓库
- `.env` 与个人媒体索引（`server/data/`）不纳入版本管理
