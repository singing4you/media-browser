# JAV 资源来源评估（2026-12-13）

目标：给「资源」页签加一个 JAV 来源。先按用户给的站点 `https://ltxlib.dpdns.org/` 做了只读探测，结论是**磁力链接无法通过爬取获得**，下面是依据。之后又看了几个常见 JAV 站的 robots 规则作为备选。

## ltxlib.dpdns.org（Jasna-LTX 资源库）

| 项目 | 实测结果 |
|---|---|
| 直连 | Cloudflare 403（`Attention Required!`），约 28 秒才返回 |
| 走本机代理 | 200，约 1 秒 |
| 规模 | 首页显示 8401 部；`sitemap.xml` 10226 条（首页、片单广场、约 1800 个 `/?actor=` 页、约 8400 个 `/movie/<番号>` 页） |
| 网页里有没有磁力 | **没有**。首页与 `/movie/MIAB-473` 的 SSR HTML 里 `magnet:` 出现 0 次 |
| 页面能拿到什么 | 番号、标题、女优、日期、评分、标签、封面（`c0.jdbstatic.com`）。页面自带一份初始数据 `<script id="__LTX_INIT__">`（作品页 1 部、演员页 4 部、首页 72 部），里面 `link` 字段是空的；完整列表和链接靠接口分页 |
| 无头浏览器 | 作品页对 `HeadlessChrome` 的 User-Agent 返回 403（普通 Chrome 的 UA 返回 200），所以无法用无头浏览器代替用户验证书签脚本 |
| 页面 CSP | `default-src 'none'; … connect-src 'self' https://challenges.cloudflare.com; form-action 'self'; frame-src 'self' …`——页面上运行的脚本不能 `fetch` / 表单 / iframe 到本机，只有「新开窗口导航到本机」不被限制，书签脚本据此用桥接页 + `postMessage` 送数据 |

### 为什么磁力拿不到

1. **robots.txt 明确禁止**：`User-agent: *` → `Allow: /` + `Disallow: /api/`。网页可抓，接口不可抓。
2. **链接只在接口里**，而接口有加密传输：
   - 浏览器先 `POST /api/crypto/session`（ECDH P-256 换会话密钥，HKDF-SHA256 派生 AES-GCM-256），
     之后请求带 `X-LTX-Session` / `X-LTX-Request` 签名，响应体是加密的（`Invalid encrypted response` 那套）。
     要用普通 HTTP 请求拿数据，就得把站点的这套加密协议逆向出来自己实现——这属于绕过它的防爬措施，没有做。
   - 人机验证是**有条件触发**的：前端只有在数据请求返回 `reason: 'verify'` 时才渲染 Turnstile 门槛。
     正常浏览不会遇到（之前把它说成「必经的人机验证」不准确）。
   - 页面里那个 `export` 链接是隐藏的（`left:-9999px`、`rel="nofollow"`），`GET /api/export` 返回 404，
     `/api/export/` 返回 428「请重新建立安全会话」——不是给用户用的导出功能。
3. 网页结构也说明它只给首屏样例：列表分页、搜索、磁力全走接口。

可行的合规路径：只抓网页目录（没有磁力），或由用户在自己已打开的浏览器里把看到的链接保存到本地。
后者已实现，见 [ltxlib-assistant.md](ltxlib-assistant.md)（书签脚本）与「资源 → JAV」资源库。

## 备选站点（只读了 robots.txt）

| 站点 | robots 规则 | 可行性 |
|---|---|---|
| javdb.com | `Crawl-delay: 20`；禁止 `/search`、`/tags`、`/recent_videos`；详情页 `/v/<id>` 允许 | 详情页 HTML 里有磁力和 ed2k，但 20 秒才能抓一页，且不能按番号搜索 |
| javbus.com | `Disallow: /` | 不可抓 |
| avmoo.cyou | `Disallow: /` | 不可抓 |
| missav.com | robots 返回的是 HTML（验证页），读不到规则 | 不确定，未继续 |
| javlibrary.com | 403 | 不可抓 |

## 本机已装的 JavBoss

JavBoss（JAV 页签内嵌）只做元数据刮削，它的下载功能只接受手动输入的磁力，不提供磁力检索，所以不能当 JAV 磁力来源。

## 2026-12-13 更新：浏览器自动化可以拿到链接（不是 HTTP 爬取）

上面的结论只针对「用 HTTP 请求爬」。实测**驱动真实 Chrome 有头窗口点页面自己的按钮可以拿到链接**：

| 项目 | 实测结果 |
|---|---|
| 女优列表 | 左侧 `nav.actors button.actor`，全量 1824 个（页面加载约 3 秒后从 50 个补全到 1824 个） |
| 批量复制 | 每个女优页顶部「批量操作 N」→ 面板里「复制全部链接」：拿到该女优**全部**作品的链接（只加载了首页 60 张卡片也能拿全），一行一条 |
| 链接类型 | **多数是 ed2k、少数是磁力**：新ありな 110 部全是 ed2k；三上悠亞 96 部里 4 条磁力；「（未知女优）」249 部里 120 条磁力 |
| 翻页 | 无限滚动（`main` 末尾的 `div.sentinel`，60 部一页）；批量复制不需要先翻页 |
| 年龄确认 | 首次进入要点「已满 18 岁，同意进入」，状态存在浏览器资料目录里 |

实现：`scripts/jav-collect.mjs`（CDP 驱动真实 Chrome，挂钩 `navigator.clipboard.writeText` / `write` / `execCommand('copy')` 拿复制出来的文本）。
边界：只点「批量操作」和「复制全部链接」，不点「全部添加到下载」「批量设为已下载」；不访问站点接口、不解密、不伪装 UA、不做反检测；遇验证即停。
这仍然是自动化访问一个 `robots.txt` 禁止抓 `/api/`、整站拒绝 AI 代理的站点，是用户自己决定承担的风险。
