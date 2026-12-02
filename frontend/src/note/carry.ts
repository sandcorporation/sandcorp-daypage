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
 * 세는 단위는 끊긴 동안 쌓인 편집의 묶음이다: 한 글 상자를 여러 번 고쳐도 하나. 서버가 장 교체 때 늦게 닿은 갱신을 세는 규칙(boundary.lost_count,
 * 갱신 하나 = 1개, #298)과 다르다: 끊긴 동안의 여러 동작은 서버에 갱신 하나(sync)로 닿아 서버가 동작별로 쪼갤 수 없지만, 서버가 받지
 * 못한 편집은 여기서 무엇이 저장되지 않았는지 묶음으로 센다.
 */
export type Carry = {
  /** 맞춰진 연결 없이 한 내 편집의 묶음(아직 어느 연결도 서버에 넘기지 못했다) */
  pending: ReadonlySet<string>
  /** 서버가 이 장의 교체를 이 장 연결로 알렸다: 그 뒤의 셈은 서버(106)와 rollover.ts가 한다 */
  handed: boolean
  /** 세대 교체로 물러나는 중이라 아직 100·106이 올 수 있는 옛 연결 수 */
  retiring: number
  /** 다시 붙은 연결이 맞추기 전에 4409로 거절됐다 */
  refused: boolean
}

export const CARRY_START: Carry = { pending: new Set(), handed: false, retiring: 0, refused: false }

export type CarryEvent =
  /** 내가 이 장 문서를 고쳤다. live: 그때 맞춰진 연결이 있었다(그 연결이 바로 보냈다) */
  | { type: 'edit'; groups: readonly string[]; live: boolean }
  /** 연결이 서버와 맞춰졌다: 남은 편집은 그 연결이 sync로 보냈다 */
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
    next.refused && !next.handed && next.retiring === 0 && next.pending.size > 0
      ? { state: { ...next, pending: new Set() }, lost: next.pending.size }
      : keep(next)
  switch (event.type) {
    case 'edit':
      // 맞춰진 연결로 바로 간 편집은 서버가 맡는다. 교체를 들었거나 셈이 끝난 뒤의 옛 문서 편집은 rollover.ts가 센다.
      if (event.live || state.handed || event.groups.length === 0) return keep()
      if (state.refused && state.retiring === 0) return keep()
      return keep({ ...state, pending: new Set([...state.pending, ...event.groups]) })
    case 'synced':
      return keep({ ...state, pending: new Set() })
    case 'rolled':
      return keep({ ...state, handed: true, pending: new Set() })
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
/** 사진 겹침 순서: 한 번에 다시 매긴 order는 하나로 센다 */
const PHOTO_ORDER = 'order'

/** 끊긴 동안 쌓인 편집을 셀 묶음. fields가 null이면 항목째 또는 그 안 깊은 곳을 바꿨다. */
export function lostGroup(map: string, key: string, fields: ReadonlySet<string> | null): string {
  if (map === 'photos' && fields !== null && fields.size > 0 && [...fields].every((f) => f === PHOTO_ORDER)) return 'photos\u0000order'
  // 지우개가 자른 조각은 원래 획 id의 앞 16자를 잇는다(page/doc.ts pieceId)
  if (map === 'strokes') return `strokes\u0000${key.slice(0, 16)}`
  if (map !== 'textboxes' && map !== 'photos') return `${map}\u0000${key.split('/', 1)[0]}`
  return `${map}\u0000${key}`
}

/** yjs가 transaction.changed에 담는 공유 타입 */
type Shared = Y.Transaction['changed'] extends Map<infer T, unknown> ? T : never

/** 한 transaction이 건드린 묶음. 맨 위 맵의 항목(맵 키)마다, 그 안 어디를 바꿨든 항목 하나로 본다. */
export function editGroups(tr: Y.Transaction): string[] {
  const names = new Map<Shared, string>()
  tr.doc.share.forEach((type, name) => names.set(type, name))
  const groups = new Set<string>()
  tr.changed.forEach((keys, type) => {
    if (type._item === null) {
      // 맨 위 맵의 키를 쓰거나 지웠다(항목째 만들기·바꾸기·지우기)
      const name = names.get(type)
      if (name === undefined || IGNORED.has(name) || !(type instanceof Y.Map)) return
      for (const key of keys) if (key !== null) groups.add(lostGroup(name, key, null))
      return
    }
    // 항목 안을 바꿨다: 맨 위 맵 바로 아래 항목까지 올라간다
    let child: Shared = type
    let deep = false
    while (child._item !== null && child._item.parent instanceof Y.AbstractType && child._item.parent._item !== null) {
      child = child._item.parent
      deep = true
    }
    const item = child._item
    const top = item?.parent
    if (!item || !(top instanceof Y.AbstractType) || item.parentSub === null) return
    const name = names.get(top)
    if (name === undefined || IGNORED.has(name) || !(top instanceof Y.Map)) return
    const fields = deep || !(type instanceof Y.Map) ? null : new Set([...keys].filter((k): k is string => k !== null))
    groups.add(lostGroup(name, item.parentSub, fields))
  })
  return [...groups]
}
