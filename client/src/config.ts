// Media Gallery Configuration
// 媒体画廊配置

// API Configuration
// 一律走同源相对路径，由 vite 代理 /api → :3002。
// 不写绝对地址（http://host:3002）——预览端口被映射、外部设备访问等场景下绝对地址会失效
export const API_BASE = ''

// Number of images to preload before and after current image in lightbox
export const IMAGE_PRELOAD_COUNT = 20

// JavBoss 页签内嵌的地址：JavBoss 是独立进程（默认 http://localhost:8655），
// 页签只做 iframe 容器，不复用它的 API。
// 用 localhost 而不是 127.0.0.1：JavBoss 的登录 Cookie 按 host 存，
// 用户在浏览器里已登录的 localhost:8655 会话会被这个 iframe 直接复用。
// 改了 JavBoss 的 config.toml 端口时，用 client/.env 里的 VITE_JAVBOSS_URL 覆盖即可，不用改代码。
export const JAVBOSS_URL =
  (import.meta.env.VITE_JAVBOSS_URL as string | undefined)?.trim() || 'http://localhost:8655'

