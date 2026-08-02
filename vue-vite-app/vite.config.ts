import path from "path"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: 'http://localhost:3002',
        changeOrigin: true
      },
      '/thumbnails': 'http://localhost:3002',
      '/static0': 'http://localhost:3002',
      '/static1': 'http://localhost:3002',
      '/static2': 'http://localhost:3002',
      '/minio': 'http://localhost:3002',
    }
  }
});
