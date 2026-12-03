// e2e 앱 기동을 한 번에 병렬로 한다(#437). playwright.config.ts 의 webServer 가 세 개(백엔드·프런트 빌드+미리보기·서버 멈춤 스택)를 차례로 띄우면
// 시간이 더해지는데, 이 셋은 서로를 기다릴 이유가 거의 없다: 두 백엔드는 DB 이름이 다르고, 두 미리보기는 같은 빌드 산출물(dist-e2e)만 기다린다.
//   1) e2e/backend.sh (주 백엔드)          2) vite build → vite preview (주 프런트)          3) e2e/stack.mjs (서버 멈춤 스택, 미리보기는 빌드가 끝나길 기다린다)
// 셋이 다 응답하면 준비 포트(E2E_UP_PORT)가 200 을 준다 — Playwright 는 그 주소 하나만 기다린다.
// 이미 응답하는 서버(손으로 띄워 둔 것)는 다시 띄우지 않는다(reuseExistingServer 와 같은 뜻).
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const front = path.resolve(here, '..')
const num = (name, fallback) => Number(process.env[name] ?? fallback)
const backendPort = num('E2E_BACKEND_PORT', 8010)
const frontPort = num('E2E_FRONT_PORT', 5183)
const srvFrontPort = num('E2E_SRV_FRONT_PORT', 5184)
const upPort = num('E2E_UP_PORT', 8013)
const db = process.env.E2E_POSTGRES_DB ?? 'daypage_e2e'

const urls = {
  backend: `http://127.0.0.1:${backendPort}/api/client-config`,
  front: `http://127.0.0.1:${frontPort}/`,
  srv: `http://127.0.0.1:${srvFrontPort}/`,
}

function ok(url) {
  return new Promise((done) => {
    const req = http.get(url, (res) => {
      res.resume()
      done(res.statusCode !== undefined && res.statusCode < 400)
    })
    req.on('error', () => done(false))
    req.setTimeout(1_000, () => {
      req.destroy()
      done(false)
    })
  })
}

const children = new Set()
let closing = false
function run(cmd, args, env = {}) {
  // 제 프로세스 묶음으로 띄워 uv·uvicorn 자식까지 한꺼번에 내린다. 출력은 이 프로세스를 거쳐 낸다(물려주면 이 프로세스가 끝나도 Playwright 가 출력이 닫히기를 기다린다).
  const child = spawn(cmd, args, { cwd: front, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  child.stdout.pipe(process.stdout)
  child.stderr.pipe(process.stderr)
  children.add(child)
  child.on('exit', () => children.delete(child))
  return child
}
function stop(child) {
  return new Promise((done) => {
    if (child.exitCode !== null || child.signalCode !== null) return done()
    child.once('exit', () => done())
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      done()
    }
  })
}
async function shutdown(code) {
  if (closing) return
  closing = true
  await Promise.all([...children].map(stop))
  process.exit(code)
}
process.on('SIGTERM', () => shutdown(0))
process.on('SIGINT', () => shutdown(0))
function onExit(child, what, { mustLive = false } = {}) {
  child.on('exit', (code) => {
    if (closing) return
    if (mustLive || code !== 0) {
      console.error(`e2e 기동: ${what} 이(가) 끝났다(코드 ${code})`)
      shutdown(1)
    }
  })
}

const [haveBackend, haveFront, haveSrv] = await Promise.all([ok(urls.backend), ok(urls.front), ok(urls.srv)])

// 서버 멈춤 스택의 미리보기가 기다리는 표시: 빌드가 끝나 dist-e2e 가 갖춰졌다
const distReady = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daypage-e2e-up-')), 'dist-ready')

if (!haveBackend) {
  const backend = run('bash', ['e2e/backend.sh'], {
    E2E_POSTGRES_DB: db,
    E2E_BACKEND_PORT: String(backendPort),
    E2E_FRONT_PORT: String(frontPort),
  })
  onExit(backend, '주 백엔드', { mustLive: true })
}

const previewEnv = { BACKEND_URL: `http://127.0.0.1:${backendPort}` }
if (!haveFront) {
  // 운영과 같은 번들로 시험한다(개발 서버는 모듈을 낱낱이 받아 첫 화면이 느려 시험 한도를 먹는다). 산출물은 dist가 아니라 dist-e2e.
  const build = run('pnpm', ['exec', 'vite', 'build', '--outDir', 'dist-e2e', '--emptyOutDir'], previewEnv)
  onExit(build, '프런트 빌드')
  build.on('exit', (code) => {
    if (code !== 0 || closing) return
    fs.writeFileSync(distReady, '')
    // --host 127.0.0.1: 주지 않으면 localhost에 붙는데, CI 실행기에서는 localhost가 ::1로 풀려 응답하지 않는다(#391).
    // 실패했을 때 미리보기가 어느 주소에 붙었는지(「Local:」 줄)가 로그에 남는다.
    const preview = run('pnpm', ['exec', 'vite', 'preview', '--outDir', 'dist-e2e', '--host', '127.0.0.1', '--port', String(frontPort), '--strictPort'], previewEnv)
    onExit(preview, '프런트 미리보기', { mustLive: true })
  })
} else {
  fs.writeFileSync(distReady, '')
}

if (!haveSrv) {
  const stack = run('node', ['e2e/stack.mjs'], {
    E2E_DIST_READY_FILE: distReady,
    E2E_SRV_POSTGRES_DB: `${db}_srv`,
    E2E_SRV_REDIS_URL: process.env.E2E_SRV_REDIS_URL ?? 'redis://127.0.0.1:6379/10',
    E2E_SRV_BACKEND_PORT: String(num('E2E_SRV_BACKEND_PORT', 8011)),
    E2E_SRV_FRONT_PORT: String(srvFrontPort),
    E2E_SRV_CTL_PORT: String(num('E2E_SRV_CTL_PORT', 8012)),
  })
  onExit(stack, '서버 멈춤 스택', { mustLive: true })
}

// 셋이 다 응답하면 준비 포트가 200 을 준다(응답할 때마다 다시 본다 — 한 번 올라온 서버가 죽으면 준비가 아니다)
http
  .createServer(async (_req, res) => {
    const all = await Promise.all(Object.values(urls).map(ok))
    res.writeHead(all.every(Boolean) ? 200 : 503).end()
  })
  .listen(upPort, '127.0.0.1')
