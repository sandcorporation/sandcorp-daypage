import { ApiError } from '../api/client'
import { blockedKind } from '../pages/ErrorScreen'
import type { FatalReason } from './useRealtime'

/**
 * 장 교체 뒤 노트를 다시 읽다 실패했을 때 되풀이하지 않고 멈출 화면. 네트워크 오류 등 다시 시도할 것이면 null.
 * 읽기는 참여하지 않으므로(#404) 그 사이 나감(not_member)·내보냄·닫힘·정지도 여기로 온다.
 */
export function refreshStop(e: unknown): FatalReason | null {
  if (!(e instanceof ApiError)) return null
  if (e.status === 404) return 'notFound'
  // 다른 탭에서 로그아웃했다: 몇 초마다 되풀이하지 않고 로그인으로 안내한다
  if (e.status === 401) return 'unauthorized'
  return blockedKind(e.code)
}
