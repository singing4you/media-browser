# JAV 资源来源评估（2026-12-13）

目标：给「资源」页签加一个 JAV 来源。先按用户给的站点 `https://ltxlib.dpdns.org/` 做了只读探测，结论是**磁力链接无法通过爬取获得**，下面是依据。之后又看了几个常见 JAV 站的 robots 规则作为备选。

## ltxlib.dpdns.org（Jasna-LTX 资源库）

| 项目 | 实测结果 |
|---|---|
| 直连 | Cloudflare 403（`Attention Required!`），约 28 秒才返回 |
| 走本机代理 | 200，约 1 秒 |
| 规模 | 首页显示 8401 部；`sitemap.xml` 10226 条（首页、片单广场、约 1800 个 `/?actor=` 页、约 8400 个 `/movie/<番号>` 页） |
| 网页里有没有磁力 | **没有**。首页与 `/movie/MIAB-473` 的 SSR HTML 里 `magnet:` 出现 0 次 |
| 页面能拿到什么 | 番号、标题、女优、日期、评分、标签、封面（`c0.jdbstatic.com`）；首页只有 72 部，演员页只有 4 部，其余靠接口分页 |

### 为什么磁力拿不到

1. **robots.txt 明确禁止**：`User-agent: *` → `Allow: /` + `Disallow: /api/`。网页可抓，接口不可抓。
2. **链接只在接口里**，而接口有三层防护：
   - Cloudflare Turnstile 人机验证（`/api/verify`，页面启动时的 `human-check` 门槛）
   - 加密传输：`/api/crypto/session` 换会话密钥，请求带 `X-LTX-Session` / `X-LTX-Request` 签名，响应体加密
   - 页面里那个 `export` 链接是隐藏的（`left:-9999px`、`rel="nofollow"`），`GET /api/export` 返回 404，`/api/export/` 返回 428「请重新建立安全会话」——不是给用户用的导出功能
3. 网页结构也说明它只给首屏样例：列表分页、搜索、磁力全走接口。

绕过 Turnstile 或逆向它的加密传输属于规避站点的技术保护措施，没有做。可行的合规路径只有：只抓网页目录（没有磁力），或由用户在自己已验证的浏览器里把看到的链接保存到本地。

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
