import { GUARD_START, guardTarget, isFirstEntry, next, BACK_TARGET, type EntryFacts, type GuardEffect, type GuardEvent, type GuardMode, type GuardState } from './leaveGuard'

// #416 #417 #418 #420-1 떠나기 가드의 전이표. 모든 (상태 × 사건) 칸을 적는다.

const s = (mode: GuardMode, on: boolean, link: string | null = null): GuardState => ({ mode, on, link })
const PUSH: GuardEffect = { type: 'pushGuard' }
const DROP: GuardEffect = { type: 'dropGuard' }
const SUPPRESS: GuardEffect = { type: 'suppressBeforeUnload' }

const idle = s('idle', false)
const armed = s('armed', true)
const askBack = s('askingBack', true)
const askBackOff = s('askingBack', false)
const askLink = s('askingLink', true, '/x')
const askLinkOff = s('askingLink', false, '/x')
const leaving = s('leaving', true)

const ON: GuardEvent = { type: 'on' }
const OFF: GuardEvent = { type: 'off' }
const LINK: GuardEvent = { type: 'link', to: '/x' }
const POP: GuardEvent = { type: 'userPop' }
const STAY: GuardEvent = { type: 'stay' }
/** 앱 안에서 앞 화면을 지나 온 노트 */
const WITH_PREV: EntryFacts = { routerIndex: 1, navigationIndex: 2, length: 3, fromSameOrigin: false }
/** 탭의 첫 항목으로 연 노트(가드·노트 두 항목) */
const FIRST: EntryFacts = { routerIndex: 0, navigationIndex: 1, length: 2, fromSameOrigin: false }
const LEAVE: GuardEvent = { type: 'leave', entry: WITH_PREV }
const LEAVE_FIRST: GuardEvent = { type: 'leave', entry: FIRST }
const MOUNT: GuardEvent = { type: 'mountWithGuard' }
const RESUME: GuardEvent = { type: 'resume' }
const APP_LEAVE: GuardEvent = { type: 'appLeave' }
/** 두 칸 뒤로 떠날 때: 아래 노트 항목이 남아 가드로 되돌려 쓸 수 있다 */
const UNMARK: GuardEffect = { type: 'unmarkGuard', reusable: true }
/** 첫 항목: 노트 항목이 첫 화면으로 바뀌니 되돌려 쓰지 않는다 */
const UNMARK_FIRST: GuardEffect = { type: 'unmarkGuard', reusable: false }
const ALLOW: GuardEffect = { type: 'allowBeforeUnload' }

// [이름, 상태, 사건, 다음 상태, effects]
const TABLE: [string, GuardState, GuardEvent, GuardState, GuardEffect[]][] = [
  // on
  ['idle + on → armed, 가드를 얹는다', idle, ON, armed, [PUSH]],
  ['armed + on → 그대로', armed, ON, armed, []],
  ['askingBack(보낼 것 없음) + on → 창은 그대로, on 만 켠다', askBackOff, ON, askBack, []],
  ['askingLink(보낼 것 없음) + on → 창은 그대로, on 만 켠다', askLinkOff, ON, askLink, []],
  ['leaving + on → 그대로', leaving, ON, leaving, []],
  // off
  ['idle + off → 그대로', idle, OFF, idle, []],
  ['armed + off → idle, 가드를 걷는다', armed, OFF, idle, [DROP]],
  ['askingBack + off → 창은 그대로(그사이 모두 보냈어요), 가드도 그대로', askBack, OFF, askBackOff, []],
  ['askingLink + off → 창은 그대로', askLink, OFF, askLinkOff, []],
  ['leaving + off → 그대로', { ...leaving, on: false }, OFF, { ...leaving, on: false }, []],
  // link
  ['idle + link → 무시', idle, LINK, idle, []],
  ['armed + link → askingLink(경로를 쥔다)', armed, LINK, askLink, []],
  ['askingBack + link → 무시', askBack, LINK, askBack, []],
  ['askingLink + link → 무시', askLink, LINK, askLink, []],
  ['leaving + link → 무시', leaving, LINK, leaving, []],
  // userPop
  ['idle + userPop → 무시', idle, POP, idle, []],
  ['armed + userPop → askingBack, 가드를 다시 얹는다', armed, POP, askBack, [PUSH]],
  ['askingBack + userPop → 창을 둔 채 가드를 다시 얹는다(#417)', askBack, POP, askBack, [PUSH]],
  ['askingBack(보낼 것 없음) + userPop → 창을 둔 채 가드를 다시 얹는다', askBackOff, POP, askBackOff, [PUSH]],
  ['askingLink + userPop → 창을 둔 채 가드를 다시 얹는다', askLink, POP, askLink, [PUSH]],
  ['leaving + userPop → 무시(떠나는 중의 popstate)', leaving, POP, leaving, []],
  // stay
  ['idle + stay → 무시', idle, STAY, idle, []],
  ['armed + stay → 무시', armed, STAY, armed, []],
  ['askingBack + stay → armed, 아무것도 얹지 않는다(#417)', askBack, STAY, armed, []],
  ['askingBack + off + stay → idle, 가드를 걷는다(#416)', askBackOff, STAY, idle, [DROP]],
  ['askingLink + stay → armed', askLink, STAY, armed, []],
  ['askingLink + off + stay → idle, 가드를 걷는다', askLinkOff, STAY, idle, [DROP]],
  ['leaving + stay → 무시', leaving, STAY, leaving, []],
  // leave
  ['idle + leave → 무시', idle, LEAVE, idle, []],
  ['armed + leave → 무시', armed, LEAVE, armed, []],
  ['askingBack + leave → leaving, 확인을 끄고 가드와 노트 두 칸 뒤로(#417)', askBack, LEAVE, leaving, [SUPPRESS, UNMARK, { type: 'back', n: 2 }]],
  ['askingBack + off + leave → 같다', askBackOff, LEAVE, { ...leaving, on: false }, [SUPPRESS, UNMARK, { type: 'back', n: 2 }]],
  ['askingBack + leave(첫 항목) → 표시를 지우고 노트 항목으로 돌아가 첫 화면으로 바꿔 간다(#418 #424)', askBack, LEAVE_FIRST, leaving, [UNMARK_FIRST, { type: 'back', n: 1 }, { type: 'navigate', to: '/', replace: true }]],
  ['askingLink + leave → 가드를 걷고 그 경로로', askLink, LEAVE, { ...leaving, link: '/x' }, [DROP, { type: 'navigate', to: '/x', replace: false }]],
  ['askingLink + leave(첫 항목) → 첫 항목이어도 링크 경로로', askLink, LEAVE_FIRST, { ...leaving, link: '/x' }, [DROP, { type: 'navigate', to: '/x', replace: false }]],
  ['leaving + leave → 무시', leaving, LEAVE, leaving, []],
  // mountWithGuard
  ['idle(on=false) + mountWithGuard → 남은 가드를 걷는다(#416)', idle, MOUNT, idle, [DROP]],
  ['armed + mountWithGuard → 그대로', armed, MOUNT, armed, []],
  ['askingBack + mountWithGuard → 그대로', askBack, MOUNT, askBack, []],
  ['askingLink + mountWithGuard → 그대로', askLink, MOUNT, askLink, []],
  ['leaving + mountWithGuard → 그대로', leaving, MOUNT, leaving, []],
  // resume(bfcache 복귀)
  ['idle + resume → idle, 확인을 켠다', idle, RESUME, idle, [ALLOW]],
  ['armed + resume → armed, 가드를 확인해 얹는다', armed, RESUME, armed, [ALLOW, PUSH]],
  ['askingBack + resume → 창을 닫고 armed 로', askBack, RESUME, armed, [ALLOW, PUSH]],
  ['askingLink(보낼 것 없음) + resume → idle', askLinkOff, RESUME, idle, [ALLOW]],
  ['leaving(보낼 것 있음) + resume → 다시 무장한다(#424)', leaving, RESUME, armed, [ALLOW, PUSH]],
  // appLeave
  ['idle + appLeave → leaving, 남은 가드를 걷는다', idle, APP_LEAVE, { ...idle, mode: 'leaving' }, [DROP]],
  ['armed + appLeave → leaving, 가드를 걷는다(#425-1)', armed, APP_LEAVE, leaving, [DROP]],
  ['askingBack + appLeave → leaving, 가드를 걷는다', askBack, APP_LEAVE, leaving, [DROP]],
  ['askingLink + appLeave → leaving, 가드를 걷는다', askLink, APP_LEAVE, { ...leaving, link: '/x' }, [DROP]],
  ['leaving + appLeave → 그대로', leaving, APP_LEAVE, leaving, []],
]

test.each(TABLE)('전이표: %s', (_, state, event, want, effects) => {
  const step = next(state, event)
  expect(step.state).toEqual(want)
  expect(step.effects).toEqual(effects)
})

test('전이표가 모든 (상태 × 사건) 칸을 적었다', () => {
  const modes: GuardMode[] = ['idle', 'armed', 'askingBack', 'askingLink', 'leaving']
  const events = ['on', 'off', 'link', 'userPop', 'stay', 'leave', 'mountWithGuard', 'resume', 'appLeave']
  const have = new Set(TABLE.map(([, st, ev]) => `${st.mode}/${ev.type}`))
  for (const m of modes) for (const e of events) expect(have, `${m}/${e}`).toContain(`${m}/${e}`)
})

test('창에 띄울 목적: 뒤로는 BACK_TARGET, 링크는 경로, 나머지는 없음', () => {
  expect(guardTarget(askBack)).toBe(BACK_TARGET)
  expect(guardTarget(askLink)).toBe('/x')
  expect([idle, armed, leaving].map(guardTarget)).toEqual([null, null, null])
})

test('흐름: 창을 띄운 채 온라인이 돼도(보낼 것 0) 머무르면 가드가 남지 않는다(#416)', () => {
  const steps: GuardEvent[] = [ON, POP, OFF, STAY]
  let state = GUARD_START
  const all: GuardEffect[][] = []
  for (const e of steps) {
    const r = next(state, e)
    state = r.state
    all.push(r.effects)
  }
  expect(state.mode).toBe('idle')
  expect(all).toEqual([[PUSH], [PUSH], [], [DROP]])
})

test('흐름: 창이 뜬 채 뒤로를 거듭 눌러도 창이 남고 가드가 다시 얹힌다(#417)', () => {
  let state = next(next(GUARD_START, ON).state, POP).state
  for (let i = 0; i < 3; i++) {
    const r = next(state, POP)
    expect(r.state.mode).toBe('askingBack')
    expect(r.effects).toEqual([PUSH])
    state = r.state
  }
})

test('흐름: 떠난 뒤 bfcache 로 되살아나면 다시 무장해, 뒤로에 또 묻는다(#424)', () => {
  let state = next(next(next(GUARD_START, ON).state, POP).state, LEAVE).state
  expect(state.mode).toBe('leaving')
  const resumed = next(state, RESUME)
  expect(resumed.state.mode).toBe('armed')
  expect(resumed.effects).toContainEqual(PUSH)
  state = next(resumed.state, POP).state
  expect(guardTarget(state)).toBe(BACK_TARGET)
})

test('흐름: 떠난 뒤 남은 mountWithGuard 는 아무것도 걷지 않는다(#424)', () => {
  const left = next(next(next(GUARD_START, ON).state, POP).state, LEAVE_FIRST).state
  expect(next(left, MOUNT).effects).toEqual([])
})

// #426 앞 문서가 있는지: Navigation API 가 없거나 currentEntry 가 null 이면(navigationIndex null) 앱이 아는 진입 정보로 본다
const ENTRY: [string, EntryFacts, boolean][] = [
  ['라우터 번호가 0보다 크면 앞 화면이 있다', { routerIndex: 1, navigationIndex: null, length: 2, fromSameOrigin: false }, false],
  ['API: 위치 2 이상이면 같은 출처 앞 문서가 있다(#424)', { routerIndex: 0, navigationIndex: 2, length: 3, fromSameOrigin: false }, false],
  ['API: 위치 1이면 첫 항목(앞이 다른 출처·빈 문서여도)', { routerIndex: 0, navigationIndex: 1, length: 3, fromSameOrigin: true }, true],
  ['API 없음: 같은 출처 문서에서 들어왔고 앞 항목이 있으면 거기로 간다', { routerIndex: 0, navigationIndex: null, length: 3, fromSameOrigin: true }, false],
  ['API 없음: 새 탭으로 연 것(앞 항목 없음)은 첫 항목', { routerIndex: 0, navigationIndex: null, length: 2, fromSameOrigin: true }, true],
  ['API 없음: 같은 출처에서 온 것이 아니면 첫 항목', { routerIndex: 0, navigationIndex: null, length: 3, fromSameOrigin: false }, true],
  ['라우터 번호를 모르면 같은 규칙', { routerIndex: null, navigationIndex: null, length: 3, fromSameOrigin: true }, false],
]

test.each(ENTRY)('첫 항목 판단: %s(#426)', (_, entry, first) => {
  expect(isFirstEntry(entry)).toBe(first)
  const asking = next(next(GUARD_START, ON).state, POP).state
  expect(next(asking, { type: 'leave', entry }).effects).toContainEqual({ type: 'back', n: first ? 1 : 2 })
})
