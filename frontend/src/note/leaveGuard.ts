/**
 * 노트를 떠나려 할 때 묻는 가드의 상태 전이(#416 #417 #418 #420-1). history 를 만지는 일은 모두 effects 로 돌려주고,
 * 훅(`useInAppLeaveGuard`)은 그 effects 만 실행한다. 이 파일은 history·DOM 을 모른다.
 *
 * history 모양: 가드가 서 있으면 `[… 앞 화면, 노트, 가드]` 로 맨 위가 가드(같은 주소·같은 위치 번호의 항목)다.
 * 뒤로를 누르면 가드가 걷히고 노트에 머문다. 묻는 동안에는 가드가 늘 맨 위여야 해서 `askingBack` 에 들어가며 다시 얹는다.
 * 뒤로 떠날 때는 먼저 가드 항목의 표시를 지운다(#424). 걷힌 가드 항목은 앞쪽(앞으로)에 남는데, 표시가 남아 있으면
 * 앞으로로 돌아온 노트가 그것을 새로고침 흔적으로 읽고 다시 걷어 되튕긴다.
 * 두 칸 뒤로 떠난 가드 항목은 바로 아래가 노트 항목 그대로라, 그 항목에서 다시 무장할 때는 새로 얹지 않고 가드로 되돌려 쓴다(#426).
 * 얹으면 한 칸이 늘어 다음 「떠나기」의 두 칸이 노트 항목에 닿는다.
 */

export type GuardMode =
  /** 가드가 없다(보낼 것이 없다) */
  | 'idle'
  /** 가드가 맨 위에 서 있다 */
  | 'armed'
  /** 브라우저 뒤로로 창이 떠 있다. 가드가 다시 맨 위에 얹혀 있다 */
  | 'askingBack'
  /** 앱 안 링크를 눌러 창이 떠 있다. 가드는 그대로 맨 위다 */
  | 'askingLink'
  /** 떠나기를 골라 이동 중이다. 더는 묻지 않는다 */
  | 'leaving'

export type GuardState = {
  mode: GuardMode
  /** 보낼 것이 있는지(창의 문구와 머무른 뒤의 가드를 정한다) */
  on: boolean
  /** askingLink 일 때 가려던 경로 */
  link: string | null
}

export const GUARD_START: GuardState = { mode: 'idle', on: false, link: null }

export type GuardEvent =
  /** 보낼 것이 생겼다 */
  | { type: 'on' }
  /** 보낼 것이 없어졌다 */
  | { type: 'off' }
  /** 앱 안 링크를 눌렀다 */
  | { type: 'link'; to: string }
  /** 사용자가 뒤로를 눌러 가드가 걷혔다(우리가 일으킨 popstate 는 오지 않는다) */
  | { type: 'userPop' }
  /** 창에서 「머무르기」 */
  | { type: 'stay' }
  /** 창에서 「떠나기」. `entry` 로 뒤로 갈 앞 화면이 있는지 정한다(isFirstEntry) */
  | { type: 'leave'; entry: EntryFacts }
  /** 노트가 열릴 때 history 맨 위에 가드 표시가 이미 있다(새로고침으로 남은 것) */
  | { type: 'mountWithGuard' }
  /** 떠난 화면이 bfcache 에서 되살아났다(pageshow `persisted`). 내려가지도 올라오지도 않아 상태가 떠난 때에 멈춰 있다(#424) */
  | { type: 'resume' }
  /** 앱이 스스로 노트를 떠난다(노트 지우기·나가기). 묻지 않고 가드를 걷는다(#425-1) */
  | { type: 'appLeave' }

export type GuardEffect =
  /** 가드를 맨 위에 얹는다(이미 있으면 얹지 않는다) */
  | { type: 'pushGuard' }
  /** 맨 위 가드를 걷는다(없으면 아무것도 안 한다). 끝난 뒤에 다음 effect 를 실행한다 */
  | { type: 'dropGuard' }
  /** 맨 위 가드 항목의 표시를 지운다(주소·라우터 상태는 그대로). `reusable` 은 바로 아래 노트 항목이 남아 가드로 되돌려 쓸 수 있는 것 */
  | { type: 'unmarkGuard'; reusable: boolean }
  /** history 에서 `n` 칸 뒤로 간다. 도착한 뒤에 다음 effect 를 실행한다 */
  | { type: 'back'; n: number }
  | { type: 'navigate'; to: string; replace: boolean }
  /** 이 탭을 떠날 때 브라우저의 「떠나시겠어요?」 확인을 다시 띄우지 않는다 */
  | { type: 'suppressBeforeUnload' }
  /** 꺼 둔 확인을 다시 켠다 */
  | { type: 'allowBeforeUnload' }

export type GuardStep = { state: GuardState; effects: GuardEffect[] }

/** 떠나기를 고른 순간의 history 사정. 읽는 일은 훅이 하고 판단만 여기서 한다 */
export type EntryFacts = {
  /** 라우터 위치 번호(history.state 의 idx). 이 문서의 첫 화면이면 0 */
  routerIndex: number | null
  /** Navigation API 의 현재 항목 번호(같은 출처만 이어 센다). API 가 없거나 currentEntry 가 null 이면 null */
  navigationIndex: number | null
  /** history.length. 가드가 맨 위라 노트·가드 말고 더 있으면 앞 항목이 있다 */
  length: number
  /** 이 문서에 같은 출처의 문서에서 들어왔다(document.referrer) */
  fromSameOrigin: boolean
}

/**
 * 노트 앞에 뒤로 갈 화면이 없는가(가드가 맨 위일 때). 라우터 번호가 0이어도 같은 출처의 다른 문서(운영자 화면 등)가 앞에 있으면
 * 거기로 간다(#424): API 가 있으면 가드·노트·앞 화면이라 위치가 2 이상이다. API 로 알 수 없으면 이 문서에 같은 출처에서 들어왔고
 * 앞 항목이 있는지로 본다(#426). 새 탭으로 열었으면 referrer 가 있어도 노트·가드 두 항목뿐이라 첫 항목이다.
 */
export function isFirstEntry({ routerIndex, navigationIndex, length, fromSameOrigin }: EntryFacts): boolean {
  if (routerIndex !== null && routerIndex > 0) return false
  if (navigationIndex !== null) return navigationIndex < 2
  return !(fromSameOrigin && length > 2)
}

const PUSH: GuardEffect = { type: 'pushGuard' }
const DROP: GuardEffect = { type: 'dropGuard' }

const stay = (state: GuardState, effects: GuardEffect[] = []): GuardStep => ({ state, effects })

/** 사건 하나를 받은 뒤의 상태와 실행할 일. 순수 함수다. */
export function next(state: GuardState, event: GuardEvent): GuardStep {
  const { mode } = state
  switch (event.type) {
    case 'on':
      if (mode === 'idle') return { state: { mode: 'armed', on: true, link: null }, effects: [PUSH] }
      return stay({ ...state, on: true })
    case 'off':
      // 창이 떠 있으면 창은 그대로 둔다(그사이 모두 보냈어요). 가드는 고르는 순간에 걷는다
      if (mode === 'armed') return { state: { mode: 'idle', on: false, link: null }, effects: [DROP] }
      return stay({ ...state, on: false })
    case 'link':
      return mode === 'armed' ? stay({ ...state, mode: 'askingLink', link: event.to }) : stay(state)
    case 'userPop':
      // 가드가 걷혔다. 묻는 동안 뒤로는 노트를 떠나지 못하게 가드를 다시 얹는다
      if (mode === 'armed' || mode === 'askingBack' || mode === 'askingLink') {
        return { state: { ...state, mode: mode === 'armed' ? 'askingBack' : mode }, effects: [PUSH] }
      }
      return stay(state)
    case 'stay':
      if (mode !== 'askingBack' && mode !== 'askingLink') return stay(state)
      // 가드는 맨 위에 그대로 서 있다. 그사이 보낼 것이 없어졌으면 걷는다
      return state.on
        ? stay({ ...state, mode: 'armed', link: null })
        : { state: { ...state, mode: 'idle', link: null }, effects: [DROP] }
    case 'leave':
      if (mode === 'askingLink' && state.link !== null) {
        return {
          state: { ...state, mode: 'leaving' },
          effects: [DROP, { type: 'navigate', to: state.link, replace: false }],
        }
      }
      if (mode === 'askingBack') {
        // 가드와 노트 항목을 지나 앞 화면으로. 앞 화면이 없으면(첫 항목) 노트 항목으로 돌아간 뒤 첫 화면으로 바꿔 간다
        const effects: GuardEffect[] = isFirstEntry(event.entry)
          ? [{ type: 'unmarkGuard', reusable: false }, { type: 'back', n: 1 }, { type: 'navigate', to: '/', replace: true }]
          : [{ type: 'suppressBeforeUnload' }, { type: 'unmarkGuard', reusable: true }, { type: 'back', n: 2 }]
        return { state: { ...state, mode: 'leaving' }, effects }
      }
      return stay(state)
    case 'mountWithGuard':
      // 보낼 것이 없는데 가드가 남아 있으면(새로고침) 걷는다. 있으면 그대로 맨 위에 선 가드다
      if (mode === 'idle' && !state.on) return stay(state, [DROP])
      return stay(state)
    case 'resume': {
      // 상태를 처음으로 돌리고 지금 `on` 으로 다시 무장한다. 꺼 둔 떠나기 확인도 켠다(#424)
      const allow: GuardEffect = { type: 'allowBeforeUnload' }
      return state.on
        ? { state: { mode: 'armed', on: true, link: null }, effects: [allow, PUSH] }
        : { state: GUARD_START, effects: [allow] }
    }
    case 'appLeave':
      if (mode === 'leaving') return stay(state)
      return { state: { ...state, mode: 'leaving' }, effects: [DROP] }
  }
}

/** 창에 띄울 목적: 뒤로 / 링크 경로 / 창 없음 */
export const BACK_TARGET = ':back'
export const guardTarget = (state: GuardState): string | null =>
  state.mode === 'askingBack' ? BACK_TARGET : state.mode === 'askingLink' ? state.link : null
