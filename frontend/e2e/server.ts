// 서버 멈춤 칸(*.serial.spec.ts)이 stack.mjs의 제어 HTTP로 이 프로젝트 백엔드의 postgres·redis 길을 끊고 잇는다(#344).
import { test } from '@playwright/test'

const ctl = `http://127.0.0.1:${Number(process.env.E2E_SRV_CTL_PORT ?? 8012)}`

async function act(path: string) {
  const res = await fetch(ctl + path, { method: 'POST' })
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`)
}

export const server = {
  redisDown: () => act('/redis/down'),
  redisUp: () => act('/redis/up'),
  dbDown: () => act('/db/down'),
  dbUp: () => act('/db/up'),
  capacityOne: () => act('/capacity/one'),
  capacityFree: () => act('/capacity/free'),
  backendStop: () => act('/backend/stop'),
  backendStart: () => act('/backend/start'),
}

/** 시험이 어떻게 끝나든 끊은 길을 다시 잇고 백엔드를 띄워 둔다(다음 칸이 멀쩡한 서버에서 시작한다). */
export function restoreServerAfterEach() {
  const restore = async () => {
    await Promise.all([server.redisUp(), server.dbUp(), server.capacityFree()])
    await server.backendStart()
  }
  // 시작 때도 같은 일을 한다: 앞서 돈 파일이 어떤 상태로 끝났든(정원 1, 끊긴 길) 이 칸은 멀쩡한 서버에서 시작한다
  test.beforeEach(restore)
  test.afterEach(restore)
}
