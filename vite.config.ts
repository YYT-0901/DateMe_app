import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const target = process.env.DATEME_BACKEND_URL || 'http://127.0.0.1:8080'
const proxy = {
  '/api': { target, ws: true },
  '/healthz': { target },
  '/readyz': { target },
}

export default defineConfig({
  base: '/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
  },
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    proxy,
  },
  preview: {
    host: '127.0.0.1',
    port: 4174,
    strictPort: true,
    proxy,
  },
})
