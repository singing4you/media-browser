Vite 开发代理 — 学习笔记
=========================

概要
----

- 当前场景：前端在开发环境由 Vite 提供本地服务（默认 5173），后端在另一个端口（例如 3002）。
- 当前端代码使用相对路径调用后端接口（例如 `fetch('/api/users')`）时，浏览器访问的是 Vite（5173），并不会直接访问 3002。

正确关系
----

- `Vite`（5173）提供代理功能，负责将匹配的请求转发到真实后端。
- `3002` 是你的后端服务（Node/Express 等），不是代理提供者。

请求流程（简化）
----

```mermaid
sequenceDiagram
    participant Browser as 浏览器 (5173 页面)
    participant Vite as Vite 开发服务器 (5173)
    participant API as 后端服务 (3002)

    Browser->>Vite: GET /api/users
    Vite->>API: 转发 GET /api/users
    API-->>Vite: 返回 JSON
    Vite-->>Browser: 返回 JSON
```

vite.config 示例
----

```ts
// client/vite.config.ts 中的示例 proxy 配置
proxy: {
  '/api': { target: 'http://localhost:3002', changeOrigin: true }
}
```

要点
----

- 浏览器只允许同源请求（在开发时指向 5173），Vite 代为转发以解决跨域问题。
- 后端日志中看到的请求来源通常是本机（Vite 代理发起），而非浏览器直连。
- 使用代理后，前端代码可直接使用 `/api` 前缀，无需在代码中写完整后端地址。

参考：已将个人学习笔记也存入 Copilot 本地记忆以便复用。
