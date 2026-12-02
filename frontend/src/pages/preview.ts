import { api, ApiError } from '../api/client'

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
