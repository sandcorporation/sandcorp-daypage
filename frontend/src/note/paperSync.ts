import { normalizePaper, paperRev, type Paper, type PaperChange } from '../page/paper'

/**
 * 노트 종이의 서버 확인·화면 표시 규칙(명세 #509 「동시 변경 규칙」·「구판 알림·응답 복구」).
 *
 * 화면은 서버가 확인한 종이(confirmed, 판 번호 rev 포함)와 지금 보이는 종이(shown)를 따로 갖는다.
 * - 알림·응답은 rev가 확인 종이보다 클 때만 받는다. 받으면 보이는 종이를 확인 종이 그대로 바꾼다(내 낙관 표시는 거둔다).
 * - 내가 바꾸면 보이는 종이에만 바로 얹는다. 실패하면 그 순간의 확인 종이에서 내가 바꾼 항목만 되돌린다(새 rev를 덮지 않는다).
 * - rev 없는 알림·응답(구판 서버)은 값을 믿지 않고 재조회를 일으킨다. 재조회는 한 번에 하나고, 도중에 또 오면 끝난 뒤 한 번만 더 한다.
 *   재조회 결과는 rev가 확인 종이 이상이면 받는다.
 * - snapshot(접속·재접속 때 서버가 보내는 현재 종이)은 rev 비교 없이 받고, 그 전에 시작한 재조회 결과는 버린다.
 */
export type SyncState = {
  confirmed: Paper
  /** 확인 종이의 rev. 구판 서버라 모르면 undefined */
  rev: number | undefined
  shown: Paper
  /** 아직 응답을 못 받은 내 변경 */
  edits: { id: number; keys: (keyof PaperChange)[] }[]
  /** snapshot을 받을 때마다 커진다. 재조회는 시작할 때의 값을 들고 다닌다 */
  epoch: number
  fetching: boolean
  /** 재조회 중에 또 요청이 왔다 */
  again: boolean
}

export type SyncEvent =
  | { type: 'notice'; raw: unknown }
  | { type: 'snapshot'; raw: unknown }
  | { type: 'edit'; id: number; change: PaperChange }
  | { type: 'saved'; id: number; raw: unknown }
  | { type: 'failed'; id: number }
  | { type: 'fetched'; epoch: number; raw: unknown }
  | { type: 'fetchFailed'; epoch: number }

/** 부르는 쪽이 해야 할 일: epoch를 들고 재조회를 한 번 시작한다 */
export type SyncEffect = { type: 'fetch'; epoch: number }

export function initialSync(raw: unknown): SyncState {
  const paper = normalizePaper(raw)
  return { confirmed: paper, rev: paperRev(raw), shown: paper, edits: [], epoch: 0, fetching: false, again: false }
}

const rank = (rev: number | undefined) => rev ?? -1

function adopt(s: SyncState, raw: unknown): SyncState {
  const paper = normalizePaper(raw)
  return { ...s, confirmed: paper, rev: paperRev(raw), shown: paper }
}

/** 재조회를 하나 시작하거나(도는 게 없을 때) 한 번 더 하기로 적어 둔다 */
function wantFetch(s: SyncState): [SyncState, SyncEffect[]] {
  if (s.fetching) return [s.again ? s : { ...s, again: true }, []]
  return [{ ...s, fetching: true }, [{ type: 'fetch', epoch: s.epoch }]]
}

/** 도는 재조회가 끝났다: 한 번 더 하기로 한 게 있으면 정확히 하나만 다시 시작한다 */
function finishFetch(s: SyncState): [SyncState, SyncEffect[]] {
  const idle = { ...s, fetching: false }
  if (!s.again) return [idle, []]
  return [{ ...idle, fetching: true, again: false }, [{ type: 'fetch', epoch: s.epoch }]]
}

function receive(s: SyncState, raw: unknown): [SyncState, SyncEffect[]] {
  const rev = paperRev(raw)
  if (rev === undefined) return wantFetch(s)
  return [rev > rank(s.rev) ? adopt(s, raw) : s, []]
}

export function reduce(s: SyncState, e: SyncEvent): [SyncState, SyncEffect[]] {
  switch (e.type) {
    case 'notice':
      return receive(s, e.raw)
    case 'snapshot':
      // 그 전에 시작한 재조회 결과는 epoch가 달라 버려지고, 기다리던 한 번 더도 snapshot이 대신한다
      return [{ ...adopt(s, e.raw), epoch: s.epoch + 1, again: false }, []]
    case 'edit':
      return [
        { ...s, shown: { ...s.shown, ...e.change }, edits: [...s.edits, { id: e.id, keys: Object.keys(e.change) as (keyof PaperChange)[] }] },
        [],
      ]
    case 'saved':
      return receive({ ...s, edits: s.edits.filter((x) => x.id !== e.id) }, e.raw)
    case 'failed': {
      const edits = s.edits.filter((x) => x.id !== e.id)
      const mine = s.edits.find((x) => x.id === e.id)
      if (!mine) return [s, []]
      // 다른 내 변경이 아직 쥔 항목은 그대로 두고, 나머지는 지금 확인 종이의 값으로 되돌린다
      const held = new Set(edits.flatMap((x) => x.keys))
      const shown: Paper = { ...s.shown }
      for (const k of mine.keys) if (!held.has(k)) Object.assign(shown, { [k]: s.confirmed[k] })
      return [{ ...s, edits, shown }, []]
    }
    case 'fetched': {
      // snapshot 앞에 시작한 재조회 결과는 버린다. 결과가 확인 종이보다 옛것이어도 버린다
      const fresh = e.epoch === s.epoch && rank(paperRev(e.raw)) >= rank(s.rev)
      return finishFetch(fresh ? adopt(s, e.raw) : s)
    }
    case 'fetchFailed':
      return finishFetch(s)
  }
}

export type PaperSyncOptions = {
  initial: unknown
  /** 노트 종이를 다시 읽는다(rev 없는 알림·응답을 받았을 때) */
  fetchPaper: () => Promise<unknown>
  /** 종이 항목을 저장하고 서버가 돌려준 종이를 준다 */
  savePaper: (change: PaperChange) => Promise<unknown>
}

/** reduce를 돌리고 재조회를 실행하는 얇은 껍데기. 상태가 바뀌면 구독자에게 알린다(React는 useSyncExternalStore로 읽는다). */
export function createPaperSync({ initial, fetchPaper, savePaper }: PaperSyncOptions) {
  let state = initialSync(initial)
  let nextId = 0
  const listeners = new Set<() => void>()

  function dispatch(e: SyncEvent): void {
    const [next, effects] = reduce(state, e)
    const changed = next !== state
    state = next
    for (const fx of effects) {
      fetchPaper().then(
        (raw) => dispatch({ type: 'fetched', epoch: fx.epoch, raw }),
        () => dispatch({ type: 'fetchFailed', epoch: fx.epoch }),
      )
    }
    if (changed) for (const l of [...listeners]) l()
  }

  return {
    getState: () => state,
    subscribe(l: () => void) {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    /** 다른 사람의 종이 알림 */
    notice: (raw: unknown) => dispatch({ type: 'notice', raw }),
    /** 접속·재접속 때 받은 현재 종이 */
    snapshot: (raw: unknown) => dispatch({ type: 'snapshot', raw }),
    /** 종이 항목을 바꾼다: 화면은 바로 바꾸고 저장한다. 저장에 실패하면 false */
    async change(change: PaperChange): Promise<boolean> {
      const id = ++nextId
      dispatch({ type: 'edit', id, change })
      let raw: unknown
      try {
        raw = await savePaper(change)
      } catch {
        dispatch({ type: 'failed', id })
        return false
      }
      dispatch({ type: 'saved', id, raw })
      return true
    },
  }
}

export type PaperSync = ReturnType<typeof createPaperSync>
