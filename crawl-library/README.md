# 资源库（crawl-library）

由 MediaTube「资源」页抓取生成的数据快照，**只包含文字数据，不包含任何图片**（封面是 NSFW 图片，不提交到仓库）。

- 源站：https://madouqu4.shop
- 导出时间：2026-12-13 13:20
- 角色：300 个
- 作品：11033 个
- 磁力链接：10960 条

## 文件

| 文件 | 内容 |
| --- | --- |
| `roles.json` | 角色列表：id、名字、源站作品数、已抓作品数、磁力条数、抓取时间 |
| `magnets.csv` | 一行一个磁力链接（UTF-8 BOM，Excel 可直接打开） |

## 重新生成

在「资源」页点「一键爬取全部角色」（会逐个慢慢抓，避免源站封 IP），或在项目根目录执行：

```bash
curl -X POST http://127.0.0.1:3002/api/crawl/library/export
```

数据来自 `server/data/crawl-cache/`（该目录不进仓库），本目录是可提交的导出结果。
