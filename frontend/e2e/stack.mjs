// 서버 멈춤 칸(serial 프로젝트)이 쓰는 따로 띄운 스택(#344).
// 백엔드 하나와 그 앞의 postgres·redis 중계, 그 백엔드를 보는 프런트 미리보기를 띄우고, 제어 HTTP로 중계를 끊고 잇거나 백엔드를 다시 띄운다.
// 공유 postgres·redis 자체는 멈추지 않는다: 이 스택의 백엔드가 보는 길(중계)만 끊는다. 다른 프로젝트의 백엔드(8010)와는 DB·redis 번호가 다르다.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const front = path.resolve(here, '..')
const backendPort = Number(process.env.E2E_SRV_BACKEND_PORT ?? 8011)
const frontPort = Number(process.env.E2E_SRV_FRONT_PORT ?? 5184)
const ctlPort = Number(process.env.E2E_SRV_CTL_PORT ?? 8012)
const db = process.env.E2E_SRV_POSTGRES_DB ?? 'daypage_e2e_srv'
const redis = new URL(process.env.E2E_SRV_REDIS_URL ?? 'redis://127.0.0.1:6379/10')

/** 끊을 수 있는 TCP 중계. down이면 열린 연결을 모두 끊고 새 연결을 받자마자 닫는다(연결 거부와 같은 꼴로 보인다). */
function relay(host, port) {
  const open = new Set()
  let up = true
  const server = net.createServer((client) => {
    if (!up) return client.destroy()
    const target = net.connect(port, host)
    const pair = [client, target]
    for (const s of pair) {
      open.add(s)
      s.on('error', () => pair.forEach((x) => x.destroy()))
      s.on('close', () => {
        open.delete(s)
        pair.forEach((x) => x.destroy())
      })
    }
    client.pipe(target)
    target.pipe(client)
  })
  return {
    listen: () => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server.address().port))),
    set(next) {
      up = next
      if (!up) for (const s of open) s.destroy()
    },
  }
}

/** 이 스택의 redis 번호만 비운다(다른 번호는 건드리지 않는다). 먼저 떠 있던 백엔드가 남긴 정원 몫이 30초 남아 정원이 무제한으로 읽히는 것을 막는다(#412). */
async function flushRedisDb() {
  const db = Number(redis.pathname.slice(1) || 0)
  const cmd = (...a) => `*${a.length}\r\n${a.map((x) => `$${Buffer.byteLength(String(x))}\r\n${x}\r\n`).join('')}`
  await new Promise((ok, fail) => {
    const sock = net.connect(Number(redis.port || 6379), redis.hostname, () => sock.write(cmd('SELECT', db) + cmd('FLUSHDB') + cmd('QUIT')))
    sock.on('error', fail)
    sock.on('close', ok)
    sock.resume()
  })
}
await flushRedisDb()

const pg = relay(process.env.POSTGRES_HOST ?? '127.0.0.1', Number(process.env.POSTGRES_PORT ?? 5432))
const rd = relay(redis.hostname, Number(redis.port || 6379))
const pgPort = await pg.listen()
const rdPort = await rd.listen()

const children = new Set()
function run(cmd, args, env) {
  // 제 프로세스 묶음으로 띄워 uv·uvicorn 자식까지 한꺼번에 내린다. 출력은 이 프로세스를 거쳐 낸다(물려주면 이 프로세스가 끝나도
  // Playwright가 출력이 닫히기를 기다린다).
  const child = spawn(cmd, args, { cwd: front, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  child.stdout.pipe(process.stdout)
  child.stderr.pipe(process.stderr)
  children.add(child)
  child.on('exit', () => children.delete(child))
  return child
}
function stop(child) {
  return new Promise((ok) => {
    if (child.exitCode !== null || child.signalCode !== null) return ok()
    child.once('exit', () => ok())
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      ok()
    }
  })
}

// 수용 인원 칸(#412): 백엔드는 CPU 제한 파일(cgroup cpu.max 꼴) × 코어당 인원을 정원으로 본다. 파일을 「1코어 × 1명」으로 바꾸면 정원 1,
// 「max」로 되돌리면 제한 없음이다(접속할 때마다 다시 읽는다). 줄에서 기다리는 순번을 2초가 아니라 0.2초마다 본다.
const cpuMax = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'daypage-e2e-')), 'cpu.max')
fs.writeFileSync(cpuMax, 'max 100000\n')

const backendEnv = {
  CGROUP_CPU_MAX_PATH: cpuMax,
  MAX_ONLINE_PER_CORE: '1',
  QUEUE_POLL_EVERY: '0.2',
  E2E_POSTGRES_DB: db,
  E2E_BACKEND_PORT: String(backendPort),
  E2E_FRONT_PORT: String(frontPort),
  E2E_REDIS_URL: `redis://127.0.0.1:${rdPort}${redis.pathname}`,
  POSTGRES_HOST: '127.0.0.1',
  POSTGRES_PORT: String(pgPort),
}
let backend = run('bash', ['e2e/backend.sh'], backendEnv)

/** 백엔드가 client-config에 답할 때까지(최대 60초) */
async function backendReady() {
  for (let i = 0; i < 600; i++) {
    const ok = await new Promise((done) => {
      const req = http.get(`http://127.0.0.1:${backendPort}/api/client-config`, (res) => {
        res.resume()
        done(res.statusCode === 200)
      })
      req.on('error', () => done(false))
    })
    if (ok) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('e2e 서버 멈춤 스택: 백엔드가 60초 안에 뜨지 않았다')
}
await backendReady()
// 한 번에 띄우는 쪽(e2e/up.mjs)에서 왔으면 프런트 빌드(dist-e2e)가 끝나길 기다린다. 백엔드는 빌드와 겹쳐 뜬다(#437).
if (process.env.E2E_DIST_READY_FILE) {
  while (!fs.existsSync(process.env.E2E_DIST_READY_FILE)) await new Promise((r) => setTimeout(r, 50))
}
run('pnpm', ['exec', 'vite', 'preview', '--outDir', 'dist-e2e', '--host', '127.0.0.1', '--port', String(frontPort), '--strictPort'], {
  BACKEND_URL: `http://127.0.0.1:${backendPort}`,
})

const actions = {
  '/redis/down': async () => rd.set(false),
  '/redis/up': async () => rd.set(true),
  '/db/down': async () => pg.set(false),
  '/db/up': async () => pg.set(true),
  // 앞 칸의 접속이 남긴 정원 몫(30초 남는다)을 비워야 정원 1 에서 이 칸의 첫 접속이 줄에 서지 않는다
  '/capacity/one': async () => {
    await flushRedisDb()
    fs.writeFileSync(cpuMax, '100000 100000\n')
  },
  '/capacity/free': async () => fs.writeFileSync(cpuMax, 'max 100000\n'),
  // 다시 띄우기: 마이그레이션은 처음에 했으니 건너뛴다
  '/backend/stop': async () => stop(backend),
  '/backend/start': async () => {
    if (backend.exitCode === null && backend.signalCode === null) return
    backend = run('bash', ['e2e/backend.sh'], { ...backendEnv, E2E_SKIP_MIGRATE: '1' })
    await backendReady()
  },
}
http
  .createServer(async (req, res) => {
    const act = req.method === 'POST' ? actions[req.url ?? ''] : undefined
    if (!act) {
      res.writeHead(404).end()
      return
    }
    try {
      await act()
      res.writeHead(204).end()
    } catch (e) {
      res.writeHead(500).end(String(e))
    }
  })
  .listen(ctlPort, '127.0.0.1')

async function shutdown() {
  await Promise.all([...children].map(stop))
  process.exit(0)
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
