import { api, ApiError } from '../api/client'
import { blockedKind, type BlockedKind } from './ErrorScreen'

/** 로그인 전·참여 전에 보이는 노트 정보 */
export type Preview = { name: string; online: number; isFull: boolean }

export const fetchPreview = (noteId: string) => api<Preview>(`/api/notes/${noteId}/preview`)

/** 정원이 차서(note_full) 못 들어온 사람의 초대 화면에 쓸 값. 미리보기를 못 받아도 정원 참은 보인다.
 * 운영 조치로 막힌 것(닫힌 노트 등 403 code)은 정원 참으로 덮지 않고 그대로 던진다. */
export const fetchFullPreview = (noteId: string): Promise<Preview> =>
  fetchPreview(noteId).catch((e) => {
    if (e instanceof ApiError && e.status === 403 && e.code) throw e
    return { name: '노트', online: 0, isFull: true }
  })

export type FullInvite =
  | { kind: 'invite'; preview: Preview }
  | { kind: 'blocked'; reason: BlockedKind; detail: string }
  | { kind: 'error' }

/**
 * 정원이 차(note_full) 초대 화면을 띄우려고 미리보기를 읽는다. 두 요청 사이에 노트가 닫히거나 사용자가 막히면 그 까닭을,
 * 그 밖의 실패는 오류로 돌려준다(던지지 않는다: 받는 곳이 없으면 빈 화면이 된다, #406).
 */
export async function loadFullInvite(noteId: string): Promise<FullInvite> {
  try {
    return { kind: 'invite', preview: await fetchFullPreview(noteId) }
  } catch (e) {
    const reason = e instanceof ApiError ? blockedKind(e.code) : null
    return reason ? { kind: 'blocked', reason, detail: (e as ApiError).message } : { kind: 'error' }
  }
}
