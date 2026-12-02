import { act, render, screen } from '@testing-library/react'
import { ConnectionPill, SLOW_CONNECT_MS } from './ConnectionPill'

afterEach(() => vi.useRealTimers())

// #420-5 처음 연결이 길어지면 작은 화면에서도 점 옆에 「연결 중…」을 보인다(pill-slow 가 짧은 말을 연다)
test('연결 중이 3초를 넘으면 점 옆에 짧은 말을 보이게 한다', () => {
  vi.useFakeTimers()
  render(<ConnectionPill status="connecting" synced={false} />)
  const pill = screen.getByRole('button', { name: '연결하는 중…' })
  expect(pill).not.toHaveClass('pill-slow')
  act(() => void vi.advanceTimersByTime(SLOW_CONNECT_MS - 1))
  expect(pill).not.toHaveClass('pill-slow')
  act(() => void vi.advanceTimersByTime(1))
  expect(pill).toHaveClass('pill-slow')
  expect(pill).toHaveTextContent('연결 중…')
})

test('연결되면 다시 점만 남는다', () => {
  vi.useFakeTimers()
  const { rerender } = render(<ConnectionPill status="connecting" synced={false} />)
  act(() => void vi.advanceTimersByTime(SLOW_CONNECT_MS))
  rerender(<ConnectionPill status="connected" synced />)
  expect(screen.getByRole('button', { name: '실시간 연결됨 · 자동 저장' })).not.toHaveClass('pill-slow')
})
