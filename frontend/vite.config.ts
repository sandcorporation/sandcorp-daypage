import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { configDefaults, defineConfig } from 'vitest/config'
import { fontPreload } from './fontPreload.js'
import { metricsSnippet } from './metricsSnippet.js'

const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:8000'

export default defineConfig(({ mode }) => ({
  plugins: [react(), fontPreload(), metricsSnippet(loadEnv(mode, process.cwd(), 'VITE_').VITE_METRICS_SNIPPET_URL)],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: backend, changeOrigin: false },
      '/auth': { target: backend, changeOrigin: false },
      '/ws': { target: backend.replace(/^http/, 'ws'), ws: true, changeOrigin: false },
    },
  },
  test: {
    environment: 'jsdom',
    // CI 시험 잡은 병렬 일꾼 1(#446). 로컬은 도구 기본값
    maxWorkers: process.env.CI ? 1 : undefined,
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    // e2e/는 Playwright가 돌린다(pnpm e2e)
    exclude: [...configDefaults.exclude, 'e2e/**'],
  },
}))
