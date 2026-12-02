import * as Y from 'yjs'

/**
 * 다시 연결 때 아직 어느 연결도 서버에 넘기지 못한 내 편집을 어떻게 하나(#312).
 *
 * 맞춰진 연결이 없는 동안(브라우저 오프라인, 소켓이 닫힘, 다시 붙는 중) 한 편집은 다음에 맞춰지는 연결이 sync로
 * 보낸다. 그 연결이 서버의 교체 알림(100)을 받으면 서버가 그 편집을 옛 장에 넣거나, 새 장으로 옮기거나, 버린 수(106)로
 * 알린다 — 클라이언트는 세지 않는다. 그런데 다시 붙은 연결이 맞추기도 전에 「오늘 장이 아님」(4409)으로 거절되면
 * 서버는 그 편집을 받지 못한다. 그때 클라이언트가 그 편집을 「n개는 저장되지 않았어요」로 센다.
 *
 * 다시 연결 때 옛 연결은 바로 닫지 않고 물러나게 둔다(useRealtime의 세대 교체): 소켓이 살아 있으면 끊긴 동안 쌓인 편집이
 * 그 연결로 서버에 닿고 100·106이 온다. 그래서 거절된 연결의 셈은 물러나는 옛 연결이 모두 정리된 뒤에 낸다 — 연결이
 * 몇 개였든, 어느 쪽이 먼저 붙었든 한 번만 센다.
 *
 * 세는 단위는 서버(boundary.lost_count)와 같은 동작 하나다: 한 transaction(선택 지우기·여러 개 옮기기·지우개·순서 바꾸기)이 몇 개의
 * 항목을 건드렸든 1개. 서버는 닫힌 장으로 온 갱신 하나를 1개로 센다(#298, 닫힌 뒤 연결로 편집을 보낼 때는 동작마다 갱신 하나가 간다).
 * 같은 항목을 여러 번 고친 편집은 동작마다 하나씩 센다(서버가 그 편집을 하나씩 받았다면 센 것과 같다, #409).
 */
export type Carry = {
  /** 맞춰진 연결 없이 한 내 편집(동작)의 수(아직 어느 연결도 서버에 넘기지 못했다) */
  pending: number
  /** 서버가 이 장의 교체를 이 장 연결로 알렸다: 그 뒤의 셈은 서버(106)와 rollover.ts가 한다 */
  handed: boolean
  /** 세대 교체로 물러나는 중이라 아직 100·106이 올 수 있는 옛 연결 수 */
  retiring: number
  /** 다시 붙은 연결이 맞추기 전에 4409로 거절됐다 */
  refused: boolean
}

export const CARRY_START: Carry = { pending: 0, handed: false, retiring: 0, refused: false }

export type CarryEvent =
  /** 내가 이 장 문서를 동작 하나(transaction) 고쳤다. live: 그때 맞춰진 연결이 있었다(그 연결이 바로 보냈다) */
  | { type: 'edit'; live: boolean }
  /** 연결이 서버와 맞춰졌거나 서버가 내 편집을 모두 받았다고 답했다: 남은 편집은 서버에 있다 */
  | { type: 'synced' }
  /** 이 장 연결이 교체 알림(100)을 받았거나, 맞춘 뒤 4409로 닫혔다(서버가 그 연결로 받은 편집을 셈한다) */
  | { type: 'rolled' }
  /** 다시 붙으려고 옛 연결을 물러나게 했다 */
  | { type: 'retire' }
  /** 물러나던 옛 연결이 끝났다(닫힘·새 연결이 맞춰짐·기다림 끝) */
  | { type: 'retired' }
  /** 다시 붙은 연결이 맞추기 전에 「오늘 장이 아님」(4409)으로 거절됐다 */
  | { type: 'refused' }

export type CarryStep = {
  state: Carry
  /** 「n개는 저장되지 않았어요」로 알릴 수(0이면 알리지 않는다) */
  lost: number
}

export function carryAfter(state: Carry, event: CarryEvent): CarryStep {
  const keep = (next: Carry = state): CarryStep => ({ state: next, lost: 0 })
  // 거절됐고, 서버가 셈을 맡지 않았고, 더 소식이 올 옛 연결도 없으면 남은 편집은 버려졌다
  const settle = (next: Carry): CarryStep =>
    next.refused && !next.handed && next.retiring === 0 && next.pending > 0
      ? { state: { ...next, pending: 0 }, lost: next.pending }
      : keep(next)
  switch (event.type) {
    case 'edit':
      // 맞춰진 연결로 바로 간 편집은 서버가 맡는다. 교체를 들었거나 셈이 끝난 뒤의 옛 문서 편집은 rollover.ts가 센다.
      if (event.live || state.handed) return keep()
      if (state.refused && state.retiring === 0) return keep()
      return keep({ ...state, pending: state.pending + 1 })
    case 'synced':
      return keep({ ...state, pending: 0 })
    case 'rolled':
      return keep({ ...state, handed: true, pending: 0 })
    case 'retire':
      return keep({ ...state, retiring: state.retiring + 1 })
    case 'retired':
      return settle({ ...state, retiring: Math.max(0, state.retiring - 1) })
    case 'refused':
      return settle({ ...state, refused: true })
  }
}

/** 장 문서의 맵 중 장이 정하는 것(boundary.IGNORED): 내 편집으로 세지 않는다 */
const IGNORED = new Set(['meta'])

/** yjs가 transaction.changed에 담는 공유 타입 */
type Shared = Y.Transaction['changed'] extends Map<infer T, unknown> ? T : never

/**
 * 한 transaction이 센다면 1, 아니면 0. 맨 위 맵(획·글 상자·사진·레이어 등) 어디든 바꿨으면 항목이 몇 개든 한 동작이라 1이다(#409).
 * 장이 정하는 meta나 맨 위 맵이 아닌 것만 바꿨으면 0.
 */
export function editCount(tr: Y.Transaction): 0 | 1 {
  const names = new Map<Shared, string>()
  tr.doc.share.forEach((type, name) => names.set(type, name))
  for (const type of tr.changed.keys()) {
    let top: Shared = type
    while (top._item !== null && top._item.parent instanceof Y.AbstractType) top = top._item.parent
    const name = names.get(top)
    if (name !== undefined && !IGNORED.has(name) && top instanceof Y.Map) return 1
  }
  return 0
}
