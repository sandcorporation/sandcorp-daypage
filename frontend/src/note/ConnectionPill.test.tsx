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

// #442 집중 모드: 끊긴 동안(연결 중 3초 넘음·다시 연결·오프라인)만 알약이 남는다
test.each([
  ['reconnecting', '연결이 끊겼어요 · 다시 연결하는 중…'],
  ['offline', '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요'],
] as const)('집중 모드에서도 %s 알약은 보인다', (status, label) => {
  render(<ConnectionPill status={status} synced={false} quiet />)
  expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
})

test('집중 모드: 연결 중은 3초를 넘어야 보이고, 연결되면 다시 숨는다', () => {
  vi.useFakeTimers()
  const { rerender } = render(<ConnectionPill status="connecting" synced={false} quiet />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  act(() => void vi.advanceTimersByTime(SLOW_CONNECT_MS - 1))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  act(() => void vi.advanceTimersByTime(1))
  expect(screen.getByRole('button', { name: '연결하는 중…' })).toBeInTheDocument()
  rerender(<ConnectionPill status="connected" synced quiet />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  // 상태를 읽어 주는 자리는 남아 있어 「연결됨」이 읽힌다
  expect(screen.getByRole('status')).toHaveTextContent('실시간 연결됨 · 자동 저장')
})

test('집중 모드에서 연결돼 있으면 새 버전 알림도 숨긴다', () => {
  render(<ConnectionPill status="connected" synced newVersion quiet />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

// #452 남은 변경이 있으면 다시 붙는 중에도 오프라인과 같은 약속을 말한다
test('남은 변경이 있으면 「다시 연결하는 중」 이름에 맞춰진다는 말이 붙는다', () => {
  render(<ConnectionPill status="reconnecting" synced={false} pending />)
  expect(screen.getByRole('button', { name: '연결이 끊겼어요 · 다시 연결하는 중… · 다시 연결되면 맞춰져요' })).toBeInTheDocument()
})
