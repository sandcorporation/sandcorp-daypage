// @vitest-environment node
import { describe, expect, test } from 'vitest'
import { DEFAULT_PAPER } from '../page/paper'
import { createPaperSync, initialSync, reduce, type SyncEvent, type SyncState } from './paperSync'

const IMG = 'b2'.repeat(16)
const paper = (over: object = {}, rev?: number) => ({ ...DEFAULT_PAPER, ...over, ...(rev === undefined ? {} : { rev }) })

/** 응답을 시험이 직접 풀어 주는 약속 */
function deferred<T = unknown>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}
/** 이미 풀린 약속의 뒤따르는 계단을 비운다(시각을 기다리지 않고 마이크로태스크만 돌린다) */
async function flush() {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

/** 재조회·저장 요청을 쌓아 두고 시험이 하나씩 풀어 주는 서버 */
function harness(initial: unknown) {
  const fetches: ReturnType<typeof deferred>[] = []
  const saves: { change: object; reply: ReturnType<typeof deferred> }[] = []
  const sync = createPaperSync({
    initial,
    fetchPaper: () => {
      const d = deferred()
      fetches.push(d)
      return d.promise
    },
    savePaper: (change) => {
      const d = deferred()
      saves.push({ change, reply: d })
      return d.promise
    },
  })
  return { sync, fetches, saves, shown: () => sync.getState().shown, confirmed: () => sync.getState().confirmed }
}

function run(s: SyncState, ...events: SyncEvent[]): SyncState {
  return events.reduce((state, e) => reduce(state, e)[0], s)
}

describe('rev 규칙', () => {
  test('rev가 큰 알림만 받고, 늦게 온 옛 알림·같은 rev는 버린다', () => {
    let s = initialSync(paper({ color: 'cream' }, 5))
    s = run(s, { type: 'notice', raw: paper({ color: 'gray' }, 4) })
    expect(s.shown.color).toBe('cream')
    s = run(s, { type: 'notice', raw: paper({ color: 'gray' }, 5) })
    expect(s.shown.color).toBe('cream')
    s = run(s, { type: 'notice', raw: paper({ color: 'gray' }, 6) })
    expect(s.shown.color).toBe('gray')
    expect(s.rev).toBe(6)
  })

  test('늦게 온 옛 저장 응답은 버린다', () => {
    let s = initialSync(paper({}, 5))
    s = run(s, { type: 'edit', id: 1, change: { color: 'cream' } }, { type: 'notice', raw: paper({ color: 'gray' }, 7) })
    s = run(s, { type: 'saved', id: 1, raw: paper({ color: 'cream' }, 6) })
    expect(s.shown.color).toBe('gray')
    expect(s.rev).toBe(7)
    expect(s.edits).toEqual([])
  })

  test('서버 확인이 오면 확인 종이를 그대로 보인다(내 낙관 표시는 거둔다)', () => {
    let s = initialSync(paper({}, 5))
    s = run(s, { type: 'edit', id: 1, change: { pattern: 'grid', color: 'cream' } })
    expect(s.shown).toMatchObject({ pattern: 'grid', color: 'cream' })
    s = run(s, { type: 'notice', raw: paper({ margin: false }, 6) })
    expect(s.shown).toEqual({ ...DEFAULT_PAPER, margin: false })
  })

  test('이미지 id가 바뀐 알림은 이미지를 바꾸고, 이미지가 사라진 알림은 이미지를 지운다', () => {
    let s = initialSync(paper({}, 1))
    s = run(s, { type: 'notice', raw: paper({ image: IMG }, 2) })
    expect(s.shown.image).toBe(IMG)
    s = run(s, { type: 'notice', raw: paper({}, 3) })
    expect(s.shown.image).toBeUndefined()
  })

  test('실패 되돌리기는 그 순간의 확인 종이에서 내가 바꾼 항목만 되돌린다', () => {
    let s = initialSync(paper({}, 5))
    s = run(s, { type: 'edit', id: 1, change: { color: 'cream' } }, { type: 'edit', id: 2, change: { pattern: 'dot' } })
    s = run(s, { type: 'failed', id: 1 })
    expect(s.shown).toMatchObject({ color: 'white', pattern: 'dot' }) // 두 번째 변경은 아직 응답 대기 중이라 그대로
    s = run(s, { type: 'failed', id: 2 })
    expect(s.shown).toEqual(s.confirmed)
  })

  test('실패했는데 그 사이 더 새 rev가 와 있으면 그 값이 유지된다(ⓕ)', () => {
    let s = initialSync(paper({}, 5))
    s = run(s, { type: 'edit', id: 1, change: { color: 'cream' } }, { type: 'notice', raw: paper({ color: 'gray', pattern: 'grid' }, 6) })
    s = run(s, { type: 'failed', id: 1 })
    expect(s.shown).toMatchObject({ color: 'gray', pattern: 'grid' })
    expect(s.confirmed).toEqual(s.shown)
    expect(s.rev).toBe(6)
  })

  test('재연결 때 받은 snapshot은 rev 비교 없이 적용한다(같은 rev·더 작은 rev여도)', () => {
    let s = initialSync(paper({ color: 'cream' }, 5))
    s = run(s, { type: 'snapshot', raw: paper({ color: 'gray' }, 5) })
    expect(s.shown.color).toBe('gray')
    s = run(s, { type: 'snapshot', raw: paper({ color: 'white', image: IMG }, 3) })
    expect(s.shown).toMatchObject({ color: 'white', image: IMG })
    expect(s.rev).toBe(3)
  })
})

describe('구판 서버가 섞였을 때(스레드 없이 결정적)', () => {
  test('ⓐ 구판 PATCH → rev 없는 알림 → 재조회로 화면이 바뀐다', async () => {
    const h = harness(paper({}, 5))
    h.sync.notice({ pattern: 'lined', margin: true, color: 'cream' }) // 구판의 알림: rev가 없다
    expect(h.shown().color).toBe('white') // 알림 값을 믿지 않는다
    expect(h.fetches).toHaveLength(1)
    h.fetches[0].resolve(paper({ color: 'cream' }, 5)) // 구판 서버도 응답 rev는 그대로일 수 있다(이 시험은 5)
    await flush()
    expect(h.shown().color).toBe('cream')
  })

  test('rev 없는 저장 응답도 재조회를 일으킨다', async () => {
    const h = harness(paper({}, 5))
    const done = h.sync.change({ color: 'cream' })
    h.saves[0].reply.resolve({ pattern: 'lined', margin: true, color: 'cream' })
    await done
    expect(h.fetches).toHaveLength(1)
    expect(h.shown().color).toBe('cream') // 재조회가 끝나기 전에도 내 표시는 그대로
    h.fetches[0].resolve(paper({ color: 'cream' }, 5))
    await flush()
    expect(h.shown().color).toBe('cream')
  })

  test('ⓑ 같은 rev로 재접속하면 snapshot이 끊긴 사이의 변경을 맞춘다', () => {
    const h = harness(paper({}, 5))
    h.sync.snapshot(paper({ color: 'gray' }, 5)) // 구판이 rev를 올리지 않고 바꿨다
    expect(h.shown().color).toBe('gray')
  })

  test('ⓒ 재조회는 겹치지 않는다: 도는 중에 또 오면 끝난 뒤 정확히 한 번 더 한다', async () => {
    const h = harness(paper({}, 5))
    h.sync.notice({ color: 'cream' }) // A
    h.sync.notice({ color: 'gray' }) // B (A가 도는 중)
    h.sync.notice({ color: 'gray' }) // C (여전히 도는 중)
    expect(h.fetches).toHaveLength(1)
    // A의 응답이 B 알림 뒤에 도착한다
    h.fetches[0].resolve(paper({ color: 'cream' }, 5))
    await flush()
    expect(h.shown().color).toBe('cream') // A 결과를 적용한다
    expect(h.fetches).toHaveLength(2) // 한 번 더(둘이 아니다)
    h.fetches[1].resolve(paper({ color: 'gray' }, 5))
    await flush()
    expect(h.shown().color).toBe('gray') // 최종 화면은 A 상태가 아니다
    expect(h.fetches).toHaveLength(2)
    // 다 끝나면 다음 알림은 새 재조회를 시작한다
    h.sync.notice({ color: 'white' })
    expect(h.fetches).toHaveLength(3)
  })

  test('ⓓ snapshot이 오면 그 전에 시작한 재조회 결과를 버린다', async () => {
    const h = harness(paper({}, 5))
    h.sync.notice({ color: 'cream' })
    h.sync.notice({ color: 'cream' }) // 한 번 더 기다리는 중
    h.sync.snapshot(paper({ color: 'gray' }, 5))
    h.fetches[0].resolve(paper({ color: 'cream' }, 9)) // rev가 더 커도 snapshot 앞에 시작한 것이다
    await flush()
    expect(h.shown().color).toBe('gray')
    expect(h.confirmed().color).toBe('gray')
    expect(h.sync.getState().rev).toBe(5)
    expect(h.fetches).toHaveLength(1) // snapshot이 기다리던 한 번 더를 대신한다
  })

  test('snapshot 뒤에 온 rev 없는 알림은 버려진 재조회가 끝난 뒤 새 재조회를 한 번 한다', async () => {
    const h = harness(paper({}, 5))
    h.sync.notice({ color: 'cream' })
    h.sync.snapshot(paper({ color: 'gray' }, 5))
    h.sync.notice({ color: 'white' }) // 옛 재조회가 아직 돈다
    expect(h.fetches).toHaveLength(1)
    h.fetches[0].resolve(paper({ color: 'cream' }, 5))
    await flush()
    expect(h.shown().color).toBe('gray') // 옛 결과는 버린다
    expect(h.fetches).toHaveLength(2)
    h.fetches[1].resolve(paper({ color: 'white' }, 5))
    await flush()
    expect(h.shown().color).toBe('white')
  })

  test('재조회 결과는 rev가 확인 종이 이상일 때만 받는다', async () => {
    const h = harness(paper({}, 5))
    h.sync.notice({ color: 'cream' })
    h.sync.notice(paper({ color: 'gray' }, 7)) // 그 사이 새 서버의 알림이 먼저 왔다
    h.fetches[0].resolve(paper({ color: 'cream' }, 6))
    await flush()
    expect(h.shown().color).toBe('gray')
  })

  test('재조회가 실패하면 화면은 그대로고, 기다리던 한 번 더는 한다', async () => {
    const h = harness(paper({}, 5))
    h.sync.notice({ color: 'cream' })
    h.sync.notice({ color: 'gray' })
    h.fetches[0].reject(new Error('offline'))
    await flush()
    expect(h.shown().color).toBe('white')
    expect(h.fetches).toHaveLength(2)
    h.fetches[1].resolve(paper({ color: 'gray' }, 5))
    await flush()
    expect(h.shown().color).toBe('gray')
  })

  test('ⓔ 같은 rev snapshot 뒤 내 PATCH 결과: 실패면 파랑, 성공이면 빨강', async () => {
    for (const ok of [false, true]) {
      const h = harness(paper({ color: '#ffffff' }, 5)) // rev 5의 흰색
      const result = h.sync.change({ color: '#e5484d' }) // 낙관 빨강
      expect(h.shown().color).toBe('#e5484d')
      h.sync.snapshot(paper({ color: '#3b82f6' }, 5)) // 구판의 파랑이 rev 5 snapshot으로 온다
      expect(h.shown().color).toBe('#3b82f6') // 낙관 빨강을 얹지 않는다
      if (ok) h.saves[0].reply.resolve(paper({ color: '#e5484d' }, 6))
      else h.saves[0].reply.reject(new Error('500'))
      expect(await result).toBe(ok)
      expect(h.shown().color).toBe(ok ? '#e5484d' : '#3b82f6')
      expect(h.sync.getState().rev).toBe(ok ? 6 : 5)
    }
  })

  test('ⓕ 요청이 실패했는데 그 사이 더 새 rev가 와 있으면 그 값이 유지된다', async () => {
    const h = harness(paper({}, 5))
    const result = h.sync.change({ color: 'cream' })
    h.sync.notice(paper({ color: 'gray' }, 6))
    h.saves[0].reply.reject(new Error('500'))
    expect(await result).toBe(false)
    expect(h.shown().color).toBe('gray')
    expect(h.sync.getState().rev).toBe(6)
  })

  test('구독자는 상태가 바뀔 때만 알림을 받는다', () => {
    const h = harness(paper({}, 5))
    let calls = 0
    const off = h.sync.subscribe(() => calls++)
    h.sync.notice(paper({ color: 'cream' }, 4)) // 버려진다
    expect(calls).toBe(0)
    h.sync.notice(paper({ color: 'cream' }, 6))
    expect(calls).toBe(1)
    off()
    h.sync.notice(paper({ color: 'gray' }, 7))
    expect(calls).toBe(1)
  })
})
