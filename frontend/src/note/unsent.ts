import * as decoding from 'lib0/decoding'
import * as encoding from 'lib0/encoding'
import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import type { WebsocketProvider } from 'y-websocket'
import * as syncProtocol from 'y-protocols/sync'
import type * as Y from 'yjs'
import { BACK_TARGET, GUARD_START, guardTarget, next, type EntryFacts, type GuardEvent, type GuardState } from './leaveGuard'

export { BACK_TARGET }

/**
 * 서버에 닿지 않은 내 변경(#250, #258). y-websocket은 받았다는 답을 주지 않고, 말없이 죽은 소켓은 한참 뒤에야
 * 끊김으로 바뀐다. 그래서 연결이 맞춰진(live) 동안 낸 갱신도 서버가 받았다고 확인될 때까지 남은 것으로 센다.
 * `edits`는 이 장에서 낸 내 갱신 수, `confirmed`는 그중 서버에 닿았다고 확인된 수다.
 */
export type Unsent = { live: boolean; edits: number; confirmed: number }

export type UnsentEvent =
  /** 연결이 맞춰졌는지(연결됨 + 서버와 sync)가 바뀌었다 */
  | { type: 'live'; live: boolean }
  /** 내가 문서를 고쳤다 */
  | { type: 'local' }
  /** 서버가 보낸 남의 갱신 */
  | { type: 'remote' }
  /** 서버가 내 갱신 `upTo`개째까지를 받았다(그 뒤에 보낸 sync step1에 답했다) */
  | { type: 'confirmed'; upTo: number }

/**
 * 화면이 지금 문서를 쓰는 노트인지. 읽기 전용·막힘(오류·대기열) 화면에서는 경고하지 않는다.
 * 장 교체(#212 `switching`) 중에는 연결 표시만 가리고, 새 장 문서에는 이미 쓸 수 있으니 센다(#463).
 */
export type UnsentScreen = { readOnly: boolean; blocked: boolean }

export const UNSENT_START: Unsent = { live: false, edits: 0, confirmed: 0 }

/**
 * 사건 하나를 받은 뒤의 상태. 다시 맞추면(live가 참이 되면) 남은 변경은 서버에 닿은 것이다(다시 맞출 때 y sync가
 * 빠진 갱신을 보낸다). 맞춰진 동안의 갱신은 `confirmed`가 와야 빠진다.
 */
export function unsentAfter(state: Unsent, event: UnsentEvent): Unsent {
  switch (event.type) {
    case 'live':
      return event.live ? { live: true, edits: state.edits, confirmed: state.edits } : { ...state, live: false }
    case 'local':
      return { ...state, edits: state.edits + 1 }
    case 'remote':
      return state
    case 'confirmed':
      return { ...state, confirmed: Math.max(state.confirmed, Math.min(event.upTo, state.edits)) }
  }
}

/** 서버에 닿았다고 확인되지 않은 내 변경 수. 화면이 노트를 쓰는 중이 아니면 0 */
export function unsentCount(state: Unsent, screen: UnsentScreen): number {
  return !screen.readOnly && !screen.blocked ? Math.max(0, state.edits - state.confirmed) : 0
}

/** 탭을 떠나려 할 때 확인을 받을지 */
export function warnOnLeave(state: Unsent, screen: UnsentScreen): boolean {
  return unsentCount(state, screen) > 0
}

/**
 * 맞춰진 동안 그린 뒤 이만큼 지나면 서버에 확인을 묻는다(서버가 모은 편집을 저장하는 주기 hub.FLUSH_EVERY와 같다).
 * 서버는 확인을 받아도 저장을 앞당기지 않고, 예정된 주기 저장(또는 진행 중 저장)이 끝나기를 기다려 답한다(#260).
 */
export const CHECK_AFTER_MS = 300

/** y-websocket의 messageSync(시험이 y-websocket을 갈아 끼워도 같은 값을 쓰게 옮겨 둔다) */
const MESSAGE_SYNC = 0

/** 서버가 지금까지 받은 것을 확인하는 메시지: sync step1(서버는 그때까지 받은 편집이 DB에 커밋된 뒤에 step2로 답한다) */
export function checkMessage(doc: Y.Doc): Uint8Array<ArrayBuffer> {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, MESSAGE_SYNC)
  syncProtocol.writeSyncStep1(encoder, doc)
  return new Uint8Array(encoding.toUint8Array(encoder))
}

/** 서버가 sync step2를 보낼 때마다 부른다(받은 것 확인의 답). 돌려준 함수로 그만 듣는다. */
export function listenForAnswers(provider: WebsocketProvider, onAnswer: () => void): () => void {
  const handle = provider.messageHandlers[MESSAGE_SYNC]
  provider.messageHandlers[MESSAGE_SYNC] = (encoder, decoder, p, emitSynced, messageType) => {
    const kind = decoding.peekVarUint(decoder)
    handle?.(encoder, decoder, p, emitSynced, messageType)
    if (kind === syncProtocol.messageYjsSyncStep2) onAnswer()
  }
  return () => void (provider.messageHandlers[MESSAGE_SYNC] = handle)
}

/**
 * 서버에 닿지 않은 내 변경이 있는지. 남이 보낸 갱신(origin이 provider)은 세지 않고, 커서(awareness)는 문서를 바꾸지
 * 않으니 처음부터 들어오지 않는다. 장(문서)이 바뀌면 새로 센다.
 *
 * 확인 근거(#258, #260): 소켓이 맞춰진 동안 그리면 잠시 뒤 같은 연결로 sync step1을 보낸다. 서버는 한 연결의 메시지를 받은
 * 차례대로 처리하고, 그때까지 받은 편집이 커밋된 뒤에 받은 차례대로 답(step2)을 보내므로, 답이 오면 step1보다 먼저
 * 보낸 내 갱신은 모두 저장됐다.
 */
/** 저장을 확인하지 못한 변경을 두고 떠날 때의 경고. 확인이 없을 뿐 서버에 닿았을 수 있어 「사라진다」고 단언하지 않는다(#426) */
/** 수는 Yjs 갱신 수라(글자 하나가 하나) 사람이 아는 단위가 아니어서 말하지 않는다(#443) */
export const UNSENT_WARNING = '아직 저장을 확인하지 못한 변경이 있어요. 떠나면 사라질 수 있어요'
/** 떠나기 창 본문: 무엇이 남았는지는 제목(UNSENT_TITLE)이 말한다(#452-27) */
export const UNSENT_RISK = '떠나면 사라질 수 있어요'

/** 떠나기 창 제목 */
export const UNSENT_TITLE = '저장을 확인하지 못한 변경이 있어요'
/** 창이 뜬 사이에 모두 저장됐을 때의 제목 */
export const SAVED_TITLE = '모두 저장됐어요'

/**
 * 보내지 못한 변경 수(없으면 0).
 *
 * 확인은 화면의 연결 상태(`live`)가 아니라 소켓이 연결·맞춤 상태이면 묻는다(#443-5): 브라우저가 offline 사건을 내도
 * 소켓이 살아 있으면 내 갱신은 그 소켓으로 나가고 답이 온다. 말없이 죽은 소켓은 답이 없어 그대로 남는다. 즉 상태를
 * 낙관해 빼지 않고 서버의 답만 근거로 뺀다. `onAllConfirmed`는 이 장에서 낸 갱신이 모두 확인됐을 때 부른다.
 */
export function useUnsentChanges(
  doc: Y.Doc,
  provider: WebsocketProvider | null,
  live: boolean,
  screen: UnsentScreen,
  onAllConfirmed?: () => void,
): number {
  const [state, dispatch] = useReducer(
    (s: { doc: Y.Doc; unsent: Unsent }, e: UnsentEvent | { type: 'doc'; doc: Y.Doc }) =>
      e.type === 'doc' ? { doc: e.doc, unsent: UNSENT_START } : { ...s, unsent: unsentAfter(s.unsent, e) },
    { doc, unsent: UNSENT_START },
  )
  const providerRef = useRef(provider)
  const allConfirmed = useRef(onAllConfirmed)
  /** 이 장에서 낸 내 갱신 수(reducer의 edits와 같은 수) */
  const edits = useRef(0)
  /** 답을 기다리는 확인마다 보낼 때까지의 내 갱신 수, 보낸 차례대로 */
  const waiting = useRef<number[]>([])
  const checkTimer = useRef<number | undefined>(undefined)
  useEffect(() => {
    providerRef.current = provider
    allConfirmed.current = onAllConfirmed
  }, [provider, onAllConfirmed])

  useEffect(() => {
    if (!provider) return
    // 연결이 바뀌면 옛 연결로 보낸 확인의 답은 오지 않는다
    const forget = () => void (waiting.current = [])
    const stop = listenForAnswers(provider, () => {
      const upTo = waiting.current.shift()
      if (upTo === undefined) return
      dispatch({ type: 'confirmed', upTo })
      if (upTo === edits.current) allConfirmed.current?.()
    })
    provider.on('status', forget)
    return () => {
      stop()
      provider.off('status', forget)
      forget()
    }
  }, [provider])

  useEffect(() => {
    dispatch({ type: 'doc', doc })
    edits.current = 0
    waiting.current = []
    const check = () => {
      checkTimer.current = undefined
      const p = providerRef.current
      // 맞추기 전에 보내면 첫 맞춤의 step2를 이 확인의 답으로 읽는다
      if (!p?.wsconnected || !p.synced || !p.ws) return
      p.ws.send(checkMessage(doc))
      waiting.current.push(edits.current)
    }
    const onUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin !== null && origin === providerRef.current) return dispatch({ type: 'remote' })
      edits.current += 1
      dispatch({ type: 'local' })
      if (providerRef.current?.wsconnected && checkTimer.current === undefined) checkTimer.current = window.setTimeout(check, CHECK_AFTER_MS)
    }
    doc.on('update', onUpdate)
    return () => {
      doc.off('update', onUpdate)
      window.clearTimeout(checkTimer.current)
      checkTimer.current = undefined
    }
  }, [doc])
  // 문서를 바꾼 effect 뒤에 돌아야 새 문서의 첫 상태를 지금 연결 상태로 잇는다
  useEffect(() => dispatch({ type: 'live', live }), [live, doc])

  return state.doc === doc ? unsentCount(state.unsent, screen) : 0
}

/** 떠나기를 골랐다: 이 탭을 떠나는 동안 브라우저 확인을 다시 띄우지 않는다(`suppressBeforeUnload`, #420-1). 가드 훅이 내려가면 푼다. */
let suppressUnload = false

/** 참인 동안만 브라우저의 「떠나시겠어요?」 확인을 건다. 거짓이면 리스너가 없다. */
export function useLeaveWarning(on: boolean) {
  useEffect(() => {
    if (!on) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      // 떠나기를 이미 골랐다(#420-1)
      if (suppressUnload) return
      e.preventDefault()
      // 옛 브라우저(Chrome 119 아래 등)는 returnValue가 있어야 확인을 띄운다
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [on])
}

/**
 * 누른 링크가 이 앱 안의 다른 화면으로 가는 평범한 이동이면 그 경로(#252). 새 탭·내려받기·다른 사이트·
 * 수정 키를 누른 클릭은 노트를 떠나지 않으므로 null.
 */
export function inAppLeaveTarget(e: MouseEvent, here: Location): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null
  const a = e.target instanceof Element ? e.target.closest('a[href]') : null
  if (!(a instanceof HTMLAnchorElement)) return null
  if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return null
  const url = new URL(a.getAttribute('href')!, here.href)
  if (url.origin !== here.origin) return null
  if (url.pathname === here.pathname && url.search === here.search) return null
  return url.pathname + url.search + url.hash
}

/** history 항목에 붙이는 표시. 이 표시가 붙은 항목이 맨 위면 가드가 서 있는 것이다. */
const GUARD_MARK = 'daypageLeaveGuard'
/** 떠나며 표시를 지운 가드 항목. 바로 아래가 노트 항목이라, 여기서 다시 무장하면 가드로 되돌려 쓴다(#426) */
const GUARD_SPENT = 'daypageLeaveGuardSpent'
const historyState = () => window.history.state as Record<string, unknown> | null
const isGuard = () => historyState()?.[GUARD_MARK] === true

/** 같은 항목 상태를 이어받아 주소·라우터의 위치 키가 그대로다(뒤로 와도 라우터는 같은 화면으로 읽는다) */
function pushGuard() {
  const state: Record<string, unknown> = { ...historyState(), [GUARD_MARK]: true }
  if (historyState()?.[GUARD_SPENT] === true) {
    delete state[GUARD_SPENT]
    window.history.replaceState(state, '')
  } else window.history.pushState(state, '')
}

/** 지금 history 에서 읽은 떠나기 판단 재료 */
function entryFacts(): EntryFacts {
  const idx = historyState()?.idx
  const { navigation } = window as { navigation?: { currentEntry: { index: number } | null } }
  return {
    routerIndex: typeof idx === 'number' ? idx : null,
    navigationIndex: navigation?.currentEntry?.index ?? null,
    length: window.history.length,
    // 주소가 아닌 referrer(빈 값)는 같은 출처가 아니다
    fromSameOrigin: document.referrer.startsWith(`${window.location.origin}/`),
  }
}

/** 가드 항목을 걷으려고 보낸 뒤로가 아직 끝나지 않았다(그 popstate 는 사용자의 뒤로가 아니다) */
let popping: Promise<void> | null = null

/** 가드를 걷는 뒤로의 popstate 를 이만큼 기다려도 안 오면 끝난 것으로 친다 */
const DROP_TIMEOUT_MS = 1000

/** 시험용: 끝나지 않은 가드 걷기를 잊는다(가짜 시계 아래에서 보낸 뒤로는 popstate 가 오지 않아 다음 시험을 막는다) */
export function forgetPendingGuardDrop() {
  popping = null
}

/** `n` 칸 뒤로 가서 그 popstate 가 올 때까지 기다린다 */
function goBack(n: number): Promise<void> {
  return new Promise<void>((done) => {
    // popstate 가 끝내 오지 않아도(history 가 이미 처음이었던 때, 다른 문서로 간 때 등) 이동·가드를 영영 막지 않는다
    const giveUp = window.setTimeout(finish, DROP_TIMEOUT_MS)
    function finish() {
      window.clearTimeout(giveUp)
      window.removeEventListener('popstate', finish)
      done()
    }
    window.addEventListener('popstate', finish, { once: true })
    window.history.go(-n)
  })
}

/** 맨 위 가드 항목의 표시를 지운다. 같은 상태를 이어받아 라우터의 위치 키는 그대로다 */
function unmarkGuard(reusable: boolean) {
  if (!isGuard()) return
  const rest = { ...historyState() }
  delete rest[GUARD_MARK]
  if (reusable) rest[GUARD_SPENT] = true
  window.history.replaceState(rest, '')
}

/** 맨 위 가드 항목을 걷는다. 가드가 없으면 바로 끝난다. 이 일이 일으키는 popstate 는 가드가 무시한다. */
export function dropLeaveGuard(): Promise<void> {
  if (popping) return popping
  if (!isGuard()) return Promise.resolve()
  popping = goBack(1).then(() => {
    // 같은 popstate 를 받는 다른 가드(막 다시 붙은 것)가 이것을 사용자의 뒤로로 읽지 않게, 그 사건이 다 돈 뒤에 푼다
    setTimeout(() => (popping = null), 0)
  })
  return popping
}

/**
 * 참인 동안 노트를 떠나려 하면(앱 안 링크, 브라우저 뒤로) 멈추고 묻는다(#252, #413). 앱이 스스로 하는 이동(navigate)은 막지 않는다. 사람이 누르는 앱 안 이동은 `go` 로 건넨다(#460).
 * BrowserRouter라 useBlocker를 쓸 수 없다. 링크는 누르기를 먼저 받아 기본 동작을 막고(Link는 막힌 누르기를 따르지 않는다),
 * 뒤로는 같은 주소의 가드 항목을 history 맨 위에 하나 얹어 두었다가 그것이 걷히는 popstate 를 받아 같은 창을 띄운다.
 * 상태가 어떻게 바뀌고 history 에 무엇을 할지는 순수 함수 `next`(leaveGuard.ts)가 정하고, 여기서는 그 effects 만 실행한다(#416).
 */
export function useInAppLeaveGuard(on: boolean) {
  const navigate = useNavigate()
  const navigateRef = useRef(navigate)
  const stateRef = useRef<GuardState>(GUARD_START)
  const [state, setState] = useState<GuardState>(GUARD_START)
  useEffect(() => {
    navigateRef.current = navigate
  }, [navigate])

  const dispatch = useCallback((event: GuardEvent): Promise<void> => {
    const step = next(stateRef.current, event)
    stateRef.current = step.state
    setState(step.state)
    return (async () => {
      for (const effect of step.effects) {
        switch (effect.type) {
          case 'pushGuard': {
            // 걷는 중인 뒤로가 끝난 뒤에 얹는다. 그사이 가드가 필요 없어졌으면 얹지 않는다
            if (popping) await popping
            const { mode } = stateRef.current
            if ((mode === 'armed' || mode === 'askingBack' || mode === 'askingLink') && !isGuard()) pushGuard()
            break
          }
          case 'dropGuard':
            await dropLeaveGuard()
            break
          case 'unmarkGuard':
            unmarkGuard(effect.reusable)
            break
          case 'back':
            await goBack(effect.n)
            break
          case 'navigate':
            void navigateRef.current(effect.to, { replace: effect.replace })
            break
          case 'suppressBeforeUnload':
            suppressUnload = true
            break
          case 'allowBeforeUnload':
            suppressUnload = false
            break
        }
      }
    })()
  }, [])

  useEffect(() => {
    const here = window.location.pathname + window.location.search
    if (isGuard()) void dispatch({ type: 'mountWithGuard' })
    const onClick = (e: MouseEvent) => {
      if (stateRef.current.mode !== 'armed') return
      const to = inAppLeaveTarget(e, window.location)
      if (to === null) return
      e.preventDefault()
      void dispatch({ type: 'link', to })
    }
    const onPop = () => {
      if (popping || isGuard()) return
      // 다른 화면으로 건너뛴 뒤로(여러 칸)는 라우터가 노트를 내린다. 여기서 가드를 얹지 않는다
      if (window.location.pathname + window.location.search !== here) return
      void dispatch({ type: 'userPop' })
    }
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) void dispatch({ type: 'resume' })
    }
    document.addEventListener('click', onClick, true)
    window.addEventListener('popstate', onPop)
    window.addEventListener('pageshow', onPageShow)
    return () => {
      document.removeEventListener('click', onClick, true)
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('pageshow', onPageShow)
      suppressUnload = false
      if (stateRef.current.mode !== 'leaving') void dropLeaveGuard()
    }
  }, [dispatch])
  useEffect(() => {
    void dispatch({ type: on ? 'on' : 'off' })
  }, [on, dispatch])

  const stay = useCallback(() => void dispatch({ type: 'stay' }), [dispatch])
  const leave = useCallback(() => void dispatch({ type: 'leave', entry: entryFacts() }), [dispatch])
  /** 사람이 누르는 앱 안 이동(알림 단추 등). 가드가 서 있으면 링크를 누른 것과 같은 떠나기 창을 띄우고, 아니면 바로 간다(#460) */
  const go = useCallback(
    (to: string) => {
      const { mode } = stateRef.current
      if (mode === 'armed') void dispatch({ type: 'link', to })
      // 창이 이미 떠 있으면 그 창에서 고른다
      else if (mode !== 'askingBack' && mode !== 'askingLink') void navigateRef.current(to)
    },
    [dispatch],
  )
  /** 앱이 스스로 노트를 떠나기 전에 부른다. 가드가 걷힌 뒤에 끝난다(떠난 뒤 뒤로 가기가 가드 항목에 걸리지 않게) */
  const leaveApp = useCallback(() => dispatch({ type: 'appLeave' }), [dispatch])
  return { target: guardTarget(state), stay, leave, leaveApp, go }
}

export const SAVED_AFTER_DROP = '끊긴 동안 쓴 것을 저장했어요'

/** 끊긴 동안 남은 변경이 있었던 장이 다시 맞춰져 다 닿으면 한 번 알린다(#452). 그새 장이 바뀌면 잊는다 */
export function useSavedAfterDrop(doc: Y.Doc, live: boolean, down: boolean, unsent: number, notify: () => void) {
  const dropped = useRef<Y.Doc | null>(null)
  useEffect(() => {
    if (down && unsent > 0) dropped.current = doc
    else if (live && unsent === 0 && dropped.current) {
      const same = dropped.current === doc
      dropped.current = null
      if (same) notify()
    }
  }, [doc, live, down, unsent, notify])
}
