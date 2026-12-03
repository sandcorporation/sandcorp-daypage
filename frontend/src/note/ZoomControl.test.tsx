import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ZoomControl } from './ZoomControl'

test.each([
  ['축소', 0.35],
  ['확대', 2],
])('‘%s’가 끝에 닿아도 초점이 남고 누름은 무시한다', async (name, scale) => {
  const onZoom = vi.fn()
  render(<ZoomControl scale={scale} zoom={scale} onZoom={onZoom} />)
  const button = screen.getByRole('button', { name })
  // disabled면 브라우저가 초점을 body로 보낸다(jsdom은 그러지 않아 속성으로 본다)
  expect(button).not.toBeDisabled()
  expect(button).toHaveAttribute('aria-disabled', 'true')
  await userEvent.click(button)
  expect(button).toHaveFocus()
  expect(onZoom).not.toHaveBeenCalled()
})

// #443-20 배율은 화면에만 있고 이름에 없으면 화면 낭독기가 지금 배율을 모른다
test('가운데 단추의 이름은 지금 배율을 함께 말한다', () => {
  render(<ZoomControl scale={0.75} zoom={0.75} onZoom={() => {}} />)
  const fit = screen.getByRole('button', { name: '75% — 폭에 맞추기' })
  expect(fit).toHaveAttribute('title', '폭에 맞추기')
  expect(fit).toHaveTextContent('75%')
})
