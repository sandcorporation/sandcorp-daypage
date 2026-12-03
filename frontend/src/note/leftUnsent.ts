/**
 * 저장을 확인하지 못한 변경을 두고 「떠나기」를 골랐다는 표시(#432). 변경 자체는 어디에도 남기지 않는다(#426): 어느 장인지만
 * 이 탭에 적어 두고, 같은 장으로 돌아오면 한 번 알린다. 그사이 서버에 닿았을 수 있어 사라졌다고 단언하지 않는다.
 * 확인하지 못한 수는 Yjs 갱신 수(글자마다 하나)라 말하지 않는다(#448).
 */
const key = (noteId: string) => `daypage:leftUnsent:${noteId}`

type Left = { pageKey: string }

const isLeft = (v: unknown): v is Left => typeof v === 'object' && v !== null && 'pageKey' in v && typeof v.pageKey === 'string'

export const leftUnsentText = '떠날 때 저장을 확인하지 못한 변경이 있었어요. 보이지 않으면 저장되지 않은 거예요'

// sessionStorage는 저장소를 막은 브라우저에서 던진다. 못 남기면 돌아온 뒤 알림만 빠진다.
export function rememberLeftUnsent(noteId: string, pageKey: string, count: number): void {
  if (count <= 0) return
  try {
    sessionStorage.setItem(key(noteId), JSON.stringify({ pageKey } satisfies Left))
  } catch {
    // 알림만 빠진다
  }
}

/** 표시를 읽고 지운다. 지금 장의 것일 때만 참이다(다른 장이면 그 변경을 찾을 자리가 없다). */
export function takeLeftUnsent(noteId: string, pageKey: string): boolean {
  try {
    const raw = sessionStorage.getItem(key(noteId))
    if (raw === null) return false
    sessionStorage.removeItem(key(noteId))
    const left: unknown = JSON.parse(raw)
    return isLeft(left) && left.pageKey === pageKey
  } catch {
    return false
  }
}
