import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { BrowserRouter } from 'react-router'
import type { WebsocketProvider } from 'y-websocket'
import { applyAwarenessUpdate, Awareness, encodeAwarenessUpdate } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { addStroke } from '../page/doc'
import { FakeProvider } from '../test/fakeProvider'
import { BACK_TARGET, CHECK_AFTER_MS, dropLeaveGuard, inAppLeaveTarget, useInAppLeaveGuard, UNSENT_START, unsentAfter, unsentCount, useLeaveWarning, useUnsentChanges, warnOnLeave, type Unsent, type UnsentEvent } from './unsent'

// #250 끊긴 채 쓴 것이 있으면 탭을 떠나기 전에 묻는다. 서버에 닿으면(다시 맞추면) 묻지 않는다.
// #258 맞춰진 동안 그린 것도 서버가 받았다고 확인될 때까지는 남은 것이다(소켓이 말없이 죽었을 수 있다).

const LIVE: UnsentEvent = { type: 'live', live: true }
const DOWN: UnsentEvent = { type: 'live', live: false }
const LOCAL: UnsentEvent = { type: 'local' }
const REMOTE: UnsentEvent = { type: 'remote' }
const ack = (upTo: number): UnsentEvent => ({ type: 'confirmed', upTo })
const NOTE = { readOnly: false, blocked: false }

const run = (events: UnsentEvent[]): Unsent => events.reduce(unsentAfter, UNSENT_START)

const TABLE: [string, UnsentEvent[], boolean][] = [
  ['온라인에서 그리고 서버가 받음', [LIVE, LOCAL, ack(1)], false],
  ['온라인에서 그리고 아직 확인 전', [LIVE, LOCAL], true],
  ['온라인에서 그리고 확인 없이 끊김(말없이 죽은 소켓)', [LIVE, LOCAL, DOWN], true],
  ['온라인에서 그리고 서버가 받은 뒤 끊김', [LIVE, LOCAL, ack(1), DOWN], false],
  ['확인을 보낸 뒤 더 그린 것은 남는다', [LIVE, LOCAL, LOCAL, ack(1), DOWN], true],
  ['늦게 온 옛 확인은 앞선 확인을 되돌리지 않는다', [LIVE, LOCAL, LOCAL, ack(2), ack(1)], false],
  ['온라인에서 그리고 확인 없이 끊겼다 다시 맞춤', [LIVE, LOCAL, DOWN, LIVE], false],
  ['오프라인에서 그리기', [LIVE, DOWN, LOCAL], true],
  ['처음 붙기 전에 그리기', [LOCAL], true],
  ['오프라인에서 그리고 다시 연결·맞춤', [LIVE, DOWN, LOCAL, LIVE], false],
  ['다시 맞춘 뒤 온라인에서 더 그리고 서버가 받음', [LIVE, DOWN, LOCAL, LIVE, LOCAL, ack(2)], false],
  ['다시 맞춘 뒤 또 끊기면 남은 것이 없다', [LIVE, DOWN, LOCAL, LIVE, DOWN], false],
  ['오프라인에서 그리고 끊김이 거듭돼도 남는다', [LIVE, DOWN, LOCAL, DOWN], true],
  ['오프라인에서 남의 갱신만', [LIVE, DOWN, REMOTE], false],
  ['온라인에서 남의 갱신만 받고 끊김', [LIVE, REMOTE, DOWN], false],
  ['오프라인에서 그린 뒤 남의 갱신이 와도 남는다', [LIVE, DOWN, LOCAL, REMOTE], true],
]
test.each(TABLE.map(([name, events, warn]) => [name, warn, events] as const))('상태표: %s → 경고 %s', (_, warn, events) => {
  expect(warnOnLeave(run(events), NOTE)).toBe(warn)
})

test('보내지 못한 변경은 개수로 센다: 끊긴 채 낸 갱신 수, 다시 맞추면 0(#415-6)', () => {
  expect(unsentCount(run([LIVE, DOWN, LOCAL, LOCAL, LOCAL]), NOTE)).toBe(3)
  expect(unsentCount(run([LIVE, DOWN, LOCAL, LIVE]), NOTE)).toBe(0)
  expect(unsentCount(run([LIVE, DOWN, LOCAL, LOCAL]), { ...NOTE, readOnly: true })).toBe(0)
})

test('장 교체 중이어도 새 장 문서의 보내지 못한 변경을 센다(#463): 화면 사실에 switching 이 없다', () => {
  expect(Object.keys(NOTE)).not.toContain('switching')
  expect(unsentCount(run([LIVE, DOWN, LOCAL]), NOTE)).toBe(1)
})

test.each<[string, Partial<typeof NOTE>]>([
  ['읽기 전용', { readOnly: true }],
  ['막힘 화면', { blocked: true }],
])('남은 변경이 있어도 %s이면 경고하지 않는다', (_, screen) => {
  expect(warnOnLeave(run([LIVE, DOWN, LOCAL]), { ...NOTE, ...screen })).toBe(false)
})

const docs: Y.Doc[] = []
afterEach(() => {
  docs.splice(0).forEach((d) => d.destroy())
  vi.useRealTimers()
})

function setup(onAllConfirmed?: () => void) {
  vi.useFakeTimers()
  const doc = new Y.Doc()
  docs.push(doc)
  const fake = new FakeProvider('', '', doc)
  fake.synced = true
  const provider = fake as unknown as WebsocketProvider
  const hook = renderHook(
    ({ doc, live }: { doc: Y.Doc; live: boolean }) => {
      const unsent = useUnsentChanges(doc, provider, live, NOTE, onAllConfirmed)
      useLeaveWarning(unsent > 0)
      return unsent > 0
    },
    { initialProps: { doc, live: true } },
  )
  return { doc, fake, provider, hook }
}

const draw = (doc: Y.Doc) =>
  act(() => addStroke(doc, { id: crypto.randomUUID(), tool: 'pen', color: '#000000', width: 2, points: [0, 0, 0.5], author: '나', createdAt: 0 }))
/** 확인을 보낼 때까지 기다린다 */
const checkSent = () => act(() => void vi.advanceTimersByTime(CHECK_AFTER_MS))
/** 브라우저가 떠나기 전에 보내는 사건. 확인을 띄우려면 기본 동작을 막는다 */
const leaving = () => {
  const e = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
}

test('온라인에서 그리면 서버가 받았다고 답할 때까지만 묻는다', () => {
  const { doc, fake, hook } = setup()
  draw(doc)
  expect(hook.result.current).toBe(true)
  checkSent()
  expect(fake.sent).toHaveLength(1)
  act(() => fake.answerChecks())
  expect(hook.result.current).toBe(false)
  expect(leaving()).toBe(false)
})

test('온라인에서 그린 뒤 답 없이 끊기면 묻는다', () => {
  const { doc, hook } = setup()
  draw(doc)
  checkSent()
  hook.rerender({ doc, live: false })
  expect(hook.result.current).toBe(true)
  expect(leaving()).toBe(true)
})

test('끊긴 연결로 보낸 확인의 답은 새 연결의 답으로 치지 않는다', () => {
  const { doc, fake, hook } = setup()
  draw(doc)
  checkSent()
  act(() => fake.emit('status', [{ status: 'disconnected' }]))
  act(() => fake.answerChecks())
  expect(hook.result.current).toBe(true)
})

test.each([
  ['소켓이 닫힘', { wsconnected: false, synced: false }],
  ['아직 맞추기 전', { wsconnected: true, synced: false }],
])('소켓이 맞춰지지 않은 동안에는 확인을 보내지 않는다: %s', (_, socket) => {
  const { doc, fake, hook } = setup()
  Object.assign(fake, socket)
  hook.rerender({ doc, live: false })
  draw(doc)
  checkSent()
  expect(fake.sent).toHaveLength(0)
})

// #443-5 확인 근거는 소켓이지 화면의 연결 상태가 아니다. 브라우저가 offline 사건을 냈어도(화면 live 거짓) 소켓이 맞춰져
// 있으면 묻는다. 말없이 죽은 소켓은 답이 없어 남은 것으로 있고, 산 소켓은 답이 와 확인된다.
test('화면이 끊겼다고 해도 소켓이 맞춰져 있으면 확인을 묻고, 답이 와야만 빠진다', () => {
  const onAllConfirmed = vi.fn()
  const { doc, fake, hook } = setup(onAllConfirmed)
  hook.rerender({ doc, live: false })
  draw(doc)
  checkSent()
  expect(fake.sent).toHaveLength(1)
  expect(hook.result.current).toBe(true)
  expect(onAllConfirmed).not.toHaveBeenCalled()
  act(() => fake.answerChecks())
  expect(hook.result.current).toBe(false)
  expect(onAllConfirmed).toHaveBeenCalledTimes(1)
})

test('확인을 보낸 뒤에 더 그렸으면 그 답으로는 「모두 확인」이 아니다', () => {
  const onAllConfirmed = vi.fn()
  const { doc, fake, hook } = setup(onAllConfirmed)
  draw(doc)
  checkSent()
  draw(doc)
  act(() => fake.answerChecks())
  expect(hook.result.current).toBe(true)
  expect(onAllConfirmed).not.toHaveBeenCalled()
})

test('오프라인에서 그리면 묻고, 다시 연결해 맞추면 묻지 않는다', () => {
  const { doc, hook } = setup()
  hook.rerender({ doc, live: false })
  draw(doc)
  expect(hook.result.current).toBe(true)
  expect(leaving()).toBe(true)
  hook.rerender({ doc, live: true })
  expect(hook.result.current).toBe(false)
  expect(leaving()).toBe(false)
})

test('남의 갱신·커서만 오면 온라인이든 오프라인이든 묻지 않는다', () => {
  const { doc, provider, hook } = setup()
  act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(new Y.Doc()), provider))
  expect(hook.result.current).toBe(false)
  hook.rerender({ doc, live: false })
  const other = new Y.Doc()
  docs.push(other)
  addStroke(other, { id: 's9', tool: 'pen', color: '#000000', width: 2, points: [0, 0, 0.5], author: '남', createdAt: 0 })
  act(() => Y.applyUpdate(doc, Y.encodeStateAsUpdate(other), provider))
  const theirs = new Awareness(other)
  theirs.setLocalState({ nickname: '남', cursor: { x: 1, y: 2 } })
  act(() => applyAwarenessUpdate(provider.awareness, encodeAwarenessUpdate(theirs, [other.clientID]), provider))
  theirs.destroy()
  expect(hook.result.current).toBe(false)
  expect(leaving()).toBe(false)
})

test('장(문서)이 바뀌면 옛 장의 남은 변경은 세지 않는다', () => {
  const { doc, hook } = setup()
  hook.rerender({ doc, live: false })
  draw(doc)
  const next = new Y.Doc()
  docs.push(next)
  hook.rerender({ doc: next, live: false })
  expect(hook.result.current).toBe(false)
  draw(next)
  expect(hook.result.current).toBe(true)
})

describe('inAppLeaveTarget', () => {
  const here = new URL('http://localhost/note/n1') as unknown as Location
  const click = (attrs: Record<string, string>, init: MouseEventInit = {}) => {
    const a = document.createElement('a')
    Object.entries(attrs).forEach(([k, v]) => a.setAttribute(k, v))
    const span = document.createElement('span')
    a.append(span)
    document.body.append(a)
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init })
    Object.defineProperty(e, 'target', { value: span })
    a.remove()
    return inAppLeaveTarget(e, here)
  }
  test.each<[string, Record<string, string>, MouseEventInit, string | null]>([
    ['앱 안 다른 화면', { href: '/note/n1/history' }, {}, '/note/n1/history'],
    ['홈', { href: '/' }, {}, '/'],
    ['같은 화면', { href: '/note/n1#x' }, {}, null],
    ['다른 사이트', { href: 'https://example.com/' }, {}, null],
    ['새 탭', { href: '/x', target: '_blank' }, {}, null],
    ['내려받기', { href: '/x', download: '' }, {}, null],
    ['수정 키', { href: '/x' }, { metaKey: true }, null],
    ['가운데 단추', { href: '/x' }, { button: 1 }, null],
  ])('%s', (_, attrs, init, want) => {
    expect(click(attrs, init)).toBe(want)
  })
})


// #413 브라우저 뒤로도 앱 안 링크처럼 묻는다: 가드 항목을 얹어 두고, 그것이 걷히는 popstate 에서 target 을 BACK_TARGET 으로 둔다.
// #416 #417 #418 창이 떠 있는 동안에도 가드가 맨 위에 있고, 머무르면 보낼 것이 없을 때 가드를 걷고, 첫 항목은 첫 화면으로 간다.
describe('useInAppLeaveGuard 의 뒤로 가드', () => {
  const wrapper = ({ children }: { children: ReactNode }) => createElement(BrowserRouter, null, children)
  const guarded = () => (window.history.state as Record<string, unknown> | null)?.daypageLeaveGuard === true
  const back = () => act(async () => { window.history.back() })
  /** 앞 화면(/prev) 위에 노트(idx 1)가 있는 history 로 맞춘다 */
  const withPrev = () => {
    window.history.replaceState({ idx: 0, key: 'p', usr: null }, '', '/prev')
    window.history.pushState({ idx: 1, key: 'n', usr: null }, '', '/note/n1')
  }
  const renderGuard = (on: boolean) => renderHook(({ on }) => useInAppLeaveGuard(on), { wrapper, initialProps: { on } })

  beforeEach(() => {
    vi.useRealTimers()
    window.history.replaceState(null, '', '/note/n1')
  })
  // 내릴 때 걷는 가드의 뒤로가 다음 시험의 history 를 건드리지 않게 끝나기를 기다린다
  afterEach(async () => {
    cleanup()
    await dropLeaveGuard()
  })

  test('변경이 있는 동안 가드가 서고, 뒤로를 누르면 묻고(가드는 다시 맨 위), 머무르면 그대로다', async () => {
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    expect(guarded()).toBe(true)
    act(() => result.current.stay())
    expect(result.current.target).toBeNull()
    expect(guarded()).toBe(true)
  })

  test('창이 뜬 채 뒤로를 거듭 눌러도 창이 남고 노트를 떠나지 않는다(#417)', async () => {
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    for (let i = 0; i < 3; i++) {
      await back()
      await waitFor(() => expect(guarded()).toBe(true))
      expect(result.current.target).toBe(BACK_TARGET)
      expect(window.location.pathname).toBe('/note/n1')
    }
  })

  test('창을 띄운 채 모두 보냈다면 머무르기 뒤 가드가 없고 뒤로 한 번에 앞 화면이다(#416)', async () => {
    withPrev()
    const { result, rerender } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    rerender({ on: false })
    expect(result.current.target).toBe(BACK_TARGET)
    act(() => result.current.stay())
    expect(result.current.target).toBeNull()
    await waitFor(() => expect(guarded()).toBe(false))
    await back()
    await waitFor(() => expect(window.location.pathname).toBe('/prev'))
  })

  test('새로고침으로 가드 표시가 남은 채 보낼 것 없이 열리면 가드를 걷는다(#416)', async () => {
    withPrev()
    window.history.pushState({ idx: 1, key: 'n', usr: null, daypageLeaveGuard: true }, '')
    const { result } = renderGuard(false)
    await waitFor(() => expect(guarded()).toBe(false))
    expect(result.current.target).toBeNull()
    await back()
    await waitFor(() => expect(window.location.pathname).toBe('/prev'))
  })

  test('떠나기: 앞 화면이 있으면 가드와 노트를 지나 앞 화면으로 간다(#417)', async () => {
    withPrev()
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    act(() => result.current.leave())
    await waitFor(() => expect(window.location.pathname).toBe('/prev'))
  })

  test('떠나기: 첫 항목이면 가드를 걷고 첫 화면(/)으로 바꿔 간다(#418)', async () => {
    window.history.replaceState({ idx: 0, key: 'n', usr: null }, '', '/note/n1')
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    act(() => result.current.leave())
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    expect(guarded()).toBe(false)
  })

  test('떠나기를 고르면 브라우저의 떠나기 확인을 다시 띄우지 않는다(#420-1)', async () => {
    withPrev()
    const { result, unmount } = renderHook(
      ({ on }) => {
        useLeaveWarning(on)
        return useInAppLeaveGuard(on)
      },
      { wrapper, initialProps: { on: true } },
    )
    await waitFor(() => expect(guarded()).toBe(true))
    expect(leaving()).toBe(true)
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    expect(leaving()).toBe(true)
    act(() => result.current.leave())
    expect(leaving()).toBe(false)
    unmount()
  })

  test('떠나기: 첫 항목이면 앞으로 닿는 가드 항목이 남지 않는다(#424)', async () => {
    window.history.replaceState({ idx: 0, key: 'n', usr: null }, '', '/note/n1')
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    act(() => result.current.leave())
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    await act(async () => { window.history.forward() })
    await waitFor(() => expect(window.location.pathname).toBe('/note/n1'))
    expect(guarded()).toBe(false)
  })

  test('떠난 화면이 bfcache 에서 되살아나면 확인을 다시 켜고 가드를 얹는다(#424)', async () => {
    withPrev()
    const { result } = renderHook(
      ({ on }) => {
        useLeaveWarning(on)
        return useInAppLeaveGuard(on)
      },
      { wrapper, initialProps: { on: true } },
    )
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    act(() => result.current.leave())
    await waitFor(() => expect(window.location.pathname).toBe('/prev'))
    expect(leaving()).toBe(false)
    await act(async () => { window.history.forward() })
    await waitFor(() => expect(window.location.pathname).toBe('/note/n1'))
    const restored = new Event('pageshow')
    Object.defineProperty(restored, 'persisted', { value: true })
    act(() => void window.dispatchEvent(restored))
    expect(leaving()).toBe(true)
    await waitFor(() => expect(guarded()).toBe(true))
    expect(result.current.target).toBeNull()
  })

  // 위 시험이 실패해도 전역 가짜(navigation·referrer)가 다음 시험으로 새지 않는다
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  test.each([
    ['Navigation API 가 없을 때', undefined],
    ['currentEntry 가 null 일 때', { currentEntry: null }],
  ])('떠나기: %s 같은 출처 앞 문서에서 들어왔으면 첫 화면이 아니라 그 문서로 간다(#426)', async (_, navigation) => {
    vi.stubGlobal('navigation', navigation)
    vi.spyOn(document, 'referrer', 'get').mockReturnValue(`${window.location.origin}/admin/`)
    window.history.replaceState(null, '', '/admin/')
    window.history.pushState({ idx: 0, key: 'n', usr: null }, '', '/note/n1')
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    act(() => result.current.leave())
    await waitFor(() => expect(window.location.pathname).toBe('/admin/'))
  })

  test('걷힌 가드 항목으로 되살아나면 그 항목을 가드로 되돌려 쓴다: 다시 「떠나기」가 앞 화면에 닿는다(#426)', async () => {
    withPrev()
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    act(() => result.current.leave())
    await waitFor(() => expect(window.location.pathname).toBe('/prev'))
    // 앞으로 두 칸: 떠날 때 맨 위였던(표시를 지운) 가드 항목. 브라우저가 이 문서를 되살린다
    await act(async () => { window.history.go(2) })
    await waitFor(() => expect(window.location.pathname).toBe('/note/n1'))
    const length = window.history.length
    const restored = new Event('pageshow')
    Object.defineProperty(restored, 'persisted', { value: true })
    act(() => void window.dispatchEvent(restored))
    await waitFor(() => expect(guarded()).toBe(true))
    expect(window.history.length).toBe(length)
    await back()
    await waitFor(() => expect(result.current.target).toBe(BACK_TARGET))
    act(() => result.current.leave())
    await waitFor(() => expect(window.location.pathname).toBe('/prev'))
  })

  test('앱이 스스로 떠날 때(노트 지우기·나가기)는 가드를 걷은 뒤에 끝난다(#425-1)', async () => {
    withPrev()
    const { result } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    await act(() => result.current.leaveApp())
    expect(guarded()).toBe(false)
    expect(window.location.pathname).toBe('/note/n1')
  })

  test('변경이 사라지면 가드를 걷고 묻지 않는다', async () => {
    const { result, rerender } = renderGuard(true)
    await waitFor(() => expect(guarded()).toBe(true))
    rerender({ on: false })
    await waitFor(() => expect(guarded()).toBe(false))
    expect(result.current.target).toBeNull()
  })

  test('변경이 없으면 가드를 얹지 않는다', async () => {
    renderGuard(false)
    expect(guarded()).toBe(false)
  })
})
