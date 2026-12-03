import fs from 'node:fs'
import path from 'node:path'
import { test, type BrowserContext } from './fixtures'

/**
 * 사람·역할별 로그인 상태(#437). 전역 준비(global-setup.ts)가 사람마다 한 번 개발 로그인하고 그 쿠키를 `e2e/.auth/<kakaoId>.json` 에 적어 두면,
 * 시험은 그 쿠키를 문맥에 얹기만 한다(`/auth/dev-login` 서버 왕복·세션 만들기를 칸마다 되풀이하지 않는다).
 * 로그인 자체를 보는 칸·이름 없는 사람(freshKakaoId)·서버 멈춤 스택(다른 백엔드)은 파일이 없거나 주소가 달라 그대로 개발 로그인으로 들어간다.
 */
export const AUTH_DIR = path.join(import.meta.dirname, '.auth')
/** 시험이 쓰는 고정 사람: 9001 주인(기본), 9002 손님, 8999 운영자(backend.sh 가 is_staff 로 올려 둔다) */
export const AUTH_IDS = [9001, 9002, 8999] as const

type Saved = { baseURL: string; cookies: Parameters<BrowserContext['addCookies']>[0] }
const loaded = new Map<number, Saved | null>()

function saved(kakaoId: number): Saved | null {
  if (!loaded.has(kakaoId)) {
    try {
      loaded.set(kakaoId, JSON.parse(fs.readFileSync(path.join(AUTH_DIR, `${kakaoId}.json`), 'utf8')) as Saved)
    } catch {
      loaded.set(kakaoId, null)
    }
  }
  return loaded.get(kakaoId) ?? null
}

/** 이 문맥을 kakaoId 로 로그인시킨다: 적어 둔 쿠키가 이 프로젝트의 서버 것이면 얹고, 아니면 개발 로그인 */
export async function loginAs(context: BrowserContext, kakaoId: number) {
  const state = saved(kakaoId)
  if (state && state.baseURL === test.info().project.use.baseURL) await context.addCookies(state.cookies)
  else await context.request.get(`/auth/dev-login?kakao_id=${kakaoId}&next=/api/me`)
}
