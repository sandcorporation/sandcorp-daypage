import { availableParallelism } from 'node:os'
import { defineConfig, devices } from '@playwright/test'

// 펜·터치 경로 e2e(#87). 실기기 없이 iPad 프리셋 + CDP 입력으로 실제 Chromium에서 돈다. 띄우는 법은 e2e/README.md.
const backendPort = Number(process.env.E2E_BACKEND_PORT ?? 8010)
const frontPort = Number(process.env.E2E_FRONT_PORT ?? 5183)
const db = process.env.E2E_POSTGRES_DB ?? 'daypage_e2e'
// 서버 멈춤 칸(serial 프로젝트)은 따로 띄운 백엔드를 쓴다(e2e/stack.mjs): 그 백엔드의 postgres·redis 길만 끊어 다른 칸에 번지지 않는다.
const srvBackendPort = Number(process.env.E2E_SRV_BACKEND_PORT ?? 8011)
const srvFrontPort = Number(process.env.E2E_SRV_FRONT_PORT ?? 5184)
const srvCtlPort = Number(process.env.E2E_SRV_CTL_PORT ?? 8012)
const ci = !!process.env.CI
// 동시 작업자: CI는 러너 코어 절반(브라우저·백엔드·번들 서버가 같은 러너에서 돈다), 로컬은 2(다른 일과 기계를 나눠 쓴다).
// 12코어 공용 기계에서 잰 값(#344): 1·2는 한도 초과 없음, 4·6은 다른 일이 붐빌 때 3초 한도를 넘는 칸이 20~40개. E2E_WORKERS로 바꾼다.
const workers = Number(process.env.E2E_WORKERS ?? (ci ? Math.max(1, Math.floor(availableParallelism() / 2)) : 2))

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  // 시험 하나 3초(앞뒤 걸이 포함), 재시도 없음. 넘으면 한도를 올리지 않고 원인을 줄인다(test-speed-budget).
  timeout: 3_000,
  retries: 0,
  workers,
  fullyParallel: true,
  reporter: [['list'], ['json', { outputFile: 'test-results/report.json' }]],
  use: {
    baseURL: `http://127.0.0.1:${frontPort}`,
    browserName: 'chromium',
    // 실패한 칸만 trace·스크린샷을 남긴다(CI가 artifact로 올린다). DOM 스냅숏·화면 녹화를 켜면 칸마다 수백 ms가 늘어 3초 한도를 먹으므로
    // trace에는 동작·콘솔·네트워크만 담고, 화면은 실패한 순간의 스크린샷으로 본다.
    trace: { mode: 'retain-on-failure', snapshots: false, screenshots: false, sources: false },
    screenshot: 'only-on-failure',
    actionTimeout: 2_000,
    // 127.0.0.1 말고는 이름 풀이를 바로 실패시킨다(#421): index.html의 구글 글꼴 스타일시트가 load 이벤트를 시험마다 0.3초 넘게 붙잡고,
    // CI에서는 바깥 망 상태에도 기댄다. 글꼴은 대체 글꼴로 보이며 시험은 그 상태로 도는 것이 기준이다.
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'] },
  },
  projects: [
    { name: 'ipad', use: { ...devices['iPad Pro 11'], browserName: 'chromium', deviceScaleFactor: 1 }, testIgnore: /(desktop|serial)\.spec/ },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testMatch: /desktop\.spec/ },
    {
      // 맨 뒤에 둔다(#421): 앞에 두면 다른 칸과 겹쳐 돌면서 백엔드를 껐다 켜는 CPU가 다른 칸을 3초 한도 밖으로 민다(실측 3건 실패, 단계 168→193초).
      // 서버를 끊고 잇는 칸: 한 번에 하나씩. 웹소켓이 다시 붙고(뒤로 물러나며 재시도) 백엔드가 다시 뜨는 데 몇 초가 들어 한도를 20초로 연다.
      name: 'serial',
      use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${srvFrontPort}` },
      testMatch: /serial\.spec/,
      workers: 1,
      timeout: 20_000,
    },
  ],
  webServer: [
    {
      command: 'bash e2e/backend.sh',
      url: `http://127.0.0.1:${backendPort}/api/client-config`,
      reuseExistingServer: true,
      timeout: 120_000,
      env: { E2E_POSTGRES_DB: db, E2E_BACKEND_PORT: String(backendPort), E2E_FRONT_PORT: String(frontPort) },
    },
    {
      // 운영과 같은 번들로 시험한다(개발 서버는 모듈을 낱낱이 받아 첫 화면이 느려 시험 한도를 먹는다). 산출물은 dist가 아니라 dist-e2e.
      // --host 127.0.0.1: 주지 않으면 localhost에 붙는데, CI 실행기에서는 localhost가 ::1로 풀려 아래 url이 끝내 응답하지 않는다(#391).
      command: `pnpm exec vite build --outDir dist-e2e --emptyOutDir && pnpm exec vite preview --outDir dist-e2e --host 127.0.0.1 --port ${frontPort} --strictPort`,
      url: `http://127.0.0.1:${frontPort}/`,
      reuseExistingServer: true,
      timeout: 180_000,
      env: { BACKEND_URL: `http://127.0.0.1:${backendPort}` },
      // 실패했을 때 미리보기가 어느 주소에 붙었는지(「Local:」 줄) 로그에 남긴다(#391)
      stdout: 'pipe',
    },
    {
      // 앞 webServer가 dist-e2e를 굽고 난 뒤에 뜬다(차례대로 띄운다)
      command: 'node e2e/stack.mjs',
      // 자식(백엔드·미리보기)을 제 손으로 내리게 SIGTERM으로 끝낸다
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      url: `http://127.0.0.1:${srvFrontPort}/`,
      reuseExistingServer: true,
      timeout: 120_000,
      env: {
        E2E_SRV_POSTGRES_DB: `${db}_srv`,
        E2E_SRV_REDIS_URL: process.env.E2E_SRV_REDIS_URL ?? 'redis://127.0.0.1:6379/10',
        E2E_SRV_BACKEND_PORT: String(srvBackendPort),
        E2E_SRV_FRONT_PORT: String(srvFrontPort),
        E2E_SRV_CTL_PORT: String(srvCtlPort),
      },
    },
  ],
})
