# JavBoss 网页播放器补丁（控制条只在鼠标到下方时显示）

## 它解决什么

JavBoss 的网页播放器（video.js）底部控制条（进度条 / 播放 / 音量等）默认一直显示，按键操作时也会出现。
本补丁把规则改成：

- **默认隐藏**底部控制条；
- 只有**鼠标移动到播放器底部热区（96px）**时才显示；
- **按快捷键（a/z/s/x/d/c/f/v、空格、方向键等）永远不会唤出控制条**。

实现方式是不改 JavBoss 源码，而是往它构建出来的 `web/dist` 里加一个 CSS + 一个 JS：

- `player-controls.css`（部署后名为 `javboss-player-controls.css`）：覆盖 video.js 的 `.vjs-control-bar` 显隐（`!important` 压过 video.js 的 user-active/inactive 样式）；
- `player-controls.js`（部署后名为 `javboss-player-controls.js`）：监听鼠标位置，在 `.video-js` 元素上维护 `javboss-bottom-hover` class；窗口模式按 `.player-shell` 计算热区，全屏模式按全屏元素计算。

这样 JavBoss 从仓库里那份源码重新构建后，仍然可以一键重新应用。

## 部署（Windows / 已安装的 JavBoss）

默认目标是 `D:\JavBoss\web\dist`（`javboss.exe` 同目录下的 `web/dist`，JavBoss 服务从这里读静态文件）：

```powershell
# 在 image-viewer 仓库根目录执行
powershell -ExecutionPolicy Bypass -File .\javboss-player-patch\apply.ps1
```

脚本会：

1. 把 `player-controls.css` / `player-controls.js` 复制到目标目录；
2. 备份 `index.html` 为 `index.html.javboss-patch-backup`（已存在则不覆盖），再在 `</head>` / `</body>` 前插入两处引用（已插入则跳过，重复执行安全）。

不需要重启 JavBoss（静态文件按请求读取）；浏览器**硬刷新**（Ctrl+F5）即可。

## 回滚

```powershell
powershell -ExecutionPolicy Bypass -File .\javboss-player-patch\apply.ps1 -Revert
```

会优先从 `index.html.javboss-patch-backup` 还原 `index.html`，并删除补丁文件。

## 注意事项

- 升级 / 重装 JavBoss 会覆盖 `web/dist`，升级后重新执行一次 `apply.ps1` 即可。
- 补丁只影响「网页播放器」；JavBoss 的 MPV / 系统播放器不受影响。
- 仓库里的 `javboss/` 目录仍是上游源码的原封不动副本（不包含本补丁）；如果你以后从 `javboss/web` 重新构建，请把这两个文件一并放进 `web/public`（或构建后手动执行 `apply.ps1`）。
