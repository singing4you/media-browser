import { fileURLToPath } from 'node:url'

// 显式指定 tailwind 配置路径：tailwind 默认按进程 cwd 找 tailwind.config.js，
// 从仓库根目录启动 vite 时 cwd 不在本目录会找不到配置（border-border 等自定义类报错）
export default {
  plugins: {
    tailwindcss: { config: fileURLToPath(new URL('./tailwind.config.js', import.meta.url)) },
    autoprefixer: {},
  },
}
