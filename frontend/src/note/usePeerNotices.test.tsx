import { act, render, screen } from '@testing-library/react'
import { useAnnouncer } from '../components/useAnnouncer'
import type { Peer } from './types'
import { peerChanges, peerNotices, SETTLE_MS, usePeerNotices } from './usePeerNotices'

const set = (...n: string[]) => new Set(n)

test.each([
  ['아무도 안 바뀜', set('a'), set('a'), []],
  ['한 사람이 들어옴', set(), set('푸른 펭귄'), ['푸른 펭귄님이 들어왔어요']],
  ['한 사람이 나감', set('푸른 펭귄'), set(), ['푸른 펭귄님이 나갔어요']],
  ['여럿이 들어옴', set(), set('가', '나'), ['가님, 나님이 들어왔어요']],
  ['한 명은 나가고 한 명은 들어옴', set('가'), set('나'), ['나님이 들어왔어요', '가님이 나갔어요']],
])('%s', (_, before, now, want) => {
  expect(peerNotices(peerChanges(before, now))).toEqual(want)
})

const peer = (nickname: string, clientId = 1, isMe = false): Peer => ({ clientId, nickname, color: '#000', cursor: null, editingBoxId: null, isMe })

function Harness({ peers, synced }: { peers: Peer[]; synced: boolean }) {
  const { node, announce } = useAnnouncer()
  usePeerNotices(peers, '나', synced, announce)
  return node
}

describe('참여자 알림(role=status)', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  const text = () => screen.getByRole('status').textContent?.trim()

  test('연결이 맞춰진 직후 보이는 사람은 알리지 않고, 그 뒤 들어오고 나간 사람만 알린다', () => {
    const view = render(<Harness peers={[]} synced={false} />)
    view.rerender(<Harness peers={[]} synced />)
    view.rerender(<Harness peers={[peer('이미 있던 수달')]} synced />)
    expect(text()).toBe('')
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 1))
    view.rerender(<Harness peers={[peer('이미 있던 수달'), peer('푸른 펭귄', 2)]} synced />)
    expect(text()).toBe('푸른 펭귄님이 들어왔어요')
    view.rerender(<Harness peers={[peer('푸른 펭귄', 2)]} synced />)
    expect(text()).toBe('이미 있던 수달님이 나갔어요')
  })

  test('내 다른 탭과 같은 사람의 둘째 탭은 알리지 않는다', () => {
    const view = render(<Harness peers={[]} synced />)
    act(() => void vi.advanceTimersByTime(SETTLE_MS + 1))
    view.rerender(<Harness peers={[peer('나', 5)]} synced />)
    expect(text()).toBe('')
    view.rerender(<Harness peers={[peer('푸른 펭귄', 2)]} synced />)
    view.rerender(<Harness peers={[peer('푸른 펭귄', 2), peer('푸른 펭귄', 3)]} synced />)
    expect(text()).toBe('푸른 펭귄님이 들어왔어요')
  })
})
