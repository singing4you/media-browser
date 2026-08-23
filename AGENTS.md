# 项目约定（AGENTS.md）

本文件记录本项目（及类似 Node.js 项目）的编程约定与踩过的坑，供开发者与 AI 助手共同遵守。
改动代码前请先读一遍；有新的约定就追加到对应章节。除「项目概况」外，其余章节可直接复用到其他项目。

## 项目概况（image-viewer）

- npm workspaces monorepo：`server/`（Express 后端）、`client/`（React + Vite 前端）
- 依赖只在根目录安装一次：`npm install`；不要到子目录单独安装
- 启动命令（在根目录执行）：`npm run server`（后端 :3002）、`npm run client`（前端 :5173）
- 后端数据库为 `server/data/media.db`（better-sqlite3，WAL 模式）
- 数据模型（3 张表）：`video_files`（视频）、`image_files`（图片，含 dir_path）、`image_folders`（文件夹元数据）。
  标签是记录在行的 JSON 数组，元素为字符串（仅一级标签，无层级前缀匹配）
- `db/` 分层：`database.js`（连接/schema/事务/基础查询）→ `helpers.js`（通用行 CRUD + 按表参数化的标签操作）→ `videos.js`/`images.js`（领域薄封装）；桶文件 `index.js` 只导出领域函数和 `runTransaction`
- 前端（`client/src/`，React + Vite）分层：
  - `api/`：对后端的所有 fetch 封装（`index.ts`）+ 请求/响应类型（`types.ts`）；组件不直接发请求
  - `lib/mappers.ts`：`MediaFile` → 界面类型 `VideoItem`/`ImageItem`；`lib/media-utils.ts`：路径/hash/格式化/URL 生成等纯函数
  - `lib/store/`：状态按领域拆成 `useVideoLibrary`（视频加载/过滤排序/洗牌/推荐）、`useImageLibrary`（图片文件夹/目录内图片）、`useTags`（标签增删改，DB 是唯一数据源，无 localStorage 副本）；`lib/MediaContext.tsx` 只做组合，对外仍是单一 `useMediaStore()`
  - `components/ui/` 只保留实际使用的 shadcn 组件（当前仅 `context-menu.tsx`），需要新组件时再用 shadcn CLI 添加

## 配置与环境变量

- `.env` 的值是纯字符串，**不会进行算术运算**：配置项只写纯数字 / 纯字符串
  - 反例：`UPLOAD_MAX_FILE_SIZE=10 * 1024 * 1024 * 1024` 会被 `parseInt` 截断成 `10`（字节）
- 解析数字配置用 `Number()` + 有效性校验，非法值告警并回退默认值；不用 `parseInt` 静默截断（见 `server/src/config.js`）
- `.env` 里的路径一律用**绝对路径**；相对路径会相对于进程 cwd 解析，启动目录不同结果就不同
- `.env` 是敏感文件：不提交、不打印内容、不让 AI 读取或修改

## 数据库（better-sqlite3）

- 使用 `better-sqlite3`；禁止引入 `sql.js` 这类「内存库 + 手动全量导出落盘」的方案——那是在用户态重复实现 SQLite 的本职工作，慢且容易把库文件写坏
- 打开数据库后启用 WAL：`db.pragma('journal_mode = WAL')`；`media.db-wal` / `media.db-shm` 是正常产物，不要删
- 多步写操作必须包事务（`runTransaction`）：要么全部生效，要么全部回滚
- 取自增 id：`db.prepare(...).run(...).lastInsertRowid`
  （教训：sql.js 没有 `getLastInsertRowid` 方法，曾导致 INSERT 成功但接口报错、数据未落盘的隐性 bug）
- schema 用 `CREATE TABLE IF NOT EXISTS` 在启动时建表即可；历史遗留的一次性迁移代码已删除（旧 schema 不再支持自动升级，升级前先备份旧库）
- 语义相同的表不要搞两套并行结构（曾经的 `video_tags` / `path_tags` 重复，已合并并废弃关联表模式）
- 标签的「读出-修改-写回」统一走 `helpers.js` 的 `mutateTags(table, locator, transform)`：`locator` 传 `{ where }` 改单行（自动维护 updated_at），传 `{ hasTag }` 改所有含该标签的行（包事务、不动 updated_at）；transform 结果统一去重去空。不要在业务层复制这段逻辑（`addVideoTag`/`removeVideoTag`/`addFolderTag`/`removeFolderTag`/`renameTag`/`deleteTag` 都只是它的薄封装）。`table`/`where` 的列名只传代码内硬编码常量，不接受用户输入
- 通用行 CRUD 走 `helpers.js` 的 `getRows(table, { where, query, searchColumns, limit, orderBy })`/`getRow(table, where)`（即 `getRows(table, { where, limit: 1, orderBy: null })[0]`，不带排序——并非所有表都有 created_at）/`insertRow(table, row)`（row 是 `{ 列名: 值 }`）/`updateRow(table, where, patch)`/`deleteRow(table, where)`；表名一律传 `database.js` 的 `TABLES` 常量，helpers 入口白名单校验、非法表名直接抛错（表名拼进 SQL 无法参数化）；`where` 是定位对象（如 `{ path: '...' }`，支持多列 AND 定位），统一由内部 `whereClause` 生成 SQL 片段，空 `where` 抛错防全表误操作。`getRows` 的 `where` 做精确匹配（任意列），`query` 在 `searchColumns`（默认 `['name', 'path']`）上模糊搜。**不设字段白名单**——能否更新某列由领域层调用前自行判断，helper 只做纯执行；`updateRow` 内部自动排除定位列与 `updated_at`（后者由它统一维护）。`getRow`/`getRows` 返回**原始行**（tags 是 JSON 字符串），需要解析标签时由领域层自己 `parseTags`/`.map(parseTags)`。新增表操作先看能否复用这些 helper，发现重复就提取。`database.js` 只放连接/schema/事务/基础查询；`helpers.js` 是内部工具不通过桶文件导出。标签按媒体类型拆分、互不影响：视频标签只动 `video_files`，图片标签只动 `image_folders`；标签聚合/整表改写走 helpers 的 `getTags(table)`/`renameTag(table, from, to)`/`deleteTag(table, tag)`，对外 API 是 `videos.js`/`images.js` 的薄封装（`getVideoTags`/`getFolderTags` 等），路由按 `type=video|image` 分发

## 错误处理与日志

- 记录未知错误时打印**完整 Error 对象（含堆栈）**：`console.error('[X] Error:', err)`；不要只打印 `err.message`——只有一句话的日志在排查时等于没有日志
- 吞异常（catch 后 return null / false）只用于「预期内的失败」；意外错误要让它浮出水面
- 手动写重要文件：先写临时文件再 `rename`（原子替换），避免进程中断把目标文件写坏

## 文件与路径安全

- 所有来自请求的文件路径，服务前必须校验落在允许的根目录内（`isPathAllowed`），防目录遍历
- 用用户输入拼接目录时防 `../` 逃逸：`path.resolve` 之后必须仍位于根目录内
- 扫描同步的防御性规则：本次未扫描到的根目录（如移动硬盘未挂载）下的记录**不参与清理**，防止磁盘离线导致批量误删；跳过根目录时必须打警告日志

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
