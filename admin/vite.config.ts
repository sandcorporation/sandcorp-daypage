/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:8000'

// 운영자 페이지: 같은 도메인의 /admin/ 아래에서 열린다(로그인 쿠키를 함께 쓴다).
export default defineConfig({
  base: '/admin/',
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/api': { target: backend, changeOrigin: false },
      '/auth': { target: backend, changeOrigin: false },
    },
  },
  test: {
    environment: 'jsdom',
    // CI 시험 잡은 병렬 일꾼 1(#446). 로컬은 도구 기본값
    maxWorkers: process.env.CI ? 1 : undefined,
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
  },
})
