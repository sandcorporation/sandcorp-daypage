import { render } from '@testing-library/react'
import { Countdown } from './Countdown'

const MIN = 60_000
const NOW = new Date('2026-10-15T20:00:00+09:00').getTime()

beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setInterval', 'clearInterval'] }))
afterEach(() => vi.useRealTimers())

// 봉인까지 한 시간 넘게 남으면 차분한 색, 한 시간 안이면 눈에 띄는 색(늘 빨간 글씨가 아니다)
test.each([
  ['남은 시간이 넉넉하면 평소 색', 180 * MIN, false],
  ['딱 한 시간이면 아직 평소 색', 60 * MIN, false],
  ['한 시간 안으로 남으면 눈에 띄는 색', 59 * MIN, true],
  ['곧 닫힌다', 1 * MIN, true],
])('%s', (_, left, soon) => {
  const until = new Date(NOW + left).toISOString()
  const { container } = render(<Countdown until={until} clockOffset={0} />)
  const el = container.querySelector('.countdown')!
  expect(el).toHaveTextContent(/^새 페이지까지 \d\d:\d\d:\d\d$/)
  expect(el.classList.contains('is-soon')).toBe(soon)
})
