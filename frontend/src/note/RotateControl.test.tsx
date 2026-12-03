import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PHONE_QUERY } from '../components/useIsPhone'
import { DEFAULT_KEYMAP } from '../page/shortcuts'
import { VIEW_IDENTITY, rotateView } from '../page/viewTransform'
import { RotateControl } from './RotateControl'

const noop = () => {}

function phone() {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === PHONE_QUERY,
    addEventListener() {},
    removeEventListener() {},
  }))
}

afterEach(() => vi.unstubAllGlobals())

test('#275 원위치 단추는 눌림(pressed)이 아니라 설명으로 돌아가 있는지 말한다', () => {
  const control = (view = VIEW_IDENTITY) => <RotateControl view={view} keymap={DEFAULT_KEYMAP} onRotate={noop} onMirror={noop} onReset={noop} />
  const { rerender } = render(control())
  const reset = screen.getByRole('button', { name: '원위치' })
  expect(reset).not.toHaveAttribute('aria-pressed')
  expect(reset).toHaveAccessibleDescription('지금 원위치예요')
  // 「1:1」 글자 대신 아이콘이다
  expect(reset).not.toHaveTextContent('1:1')
  expect(reset.querySelector('svg')).not.toBeNull()

  rerender(control(rotateView(VIEW_IDENTITY, 1)))
  expect(reset).not.toHaveAttribute('aria-pressed')
  expect(reset).toHaveAccessibleDescription('보기가 돌아가거나 뒤집혀 있어요')
})

test('#395 넓은 화면은 네 버튼을 그대로 늘어놓고 「돌리기」 버튼이 없다', () => {
  render(<RotateControl view={VIEW_IDENTITY} keymap={DEFAULT_KEYMAP} onRotate={noop} onMirror={noop} onReset={noop} />)
  expect(screen.queryByRole('button', { name: '화면 돌리기' })).not.toBeInTheDocument()
  expect(screen.getByRole('group', { name: '화면 돌리기·뒤집기' })).toBeInTheDocument()
})

test('#395 작은 화면: 「돌리기」를 누르면 네 버튼이 펼쳐지고 Tab이 왼쪽부터 돈다, Esc로 닫히면 초점이 「돌리기」로 온다', async () => {
  phone()
  const onRotate = vi.fn()
  render(<RotateControl view={VIEW_IDENTITY} keymap={DEFAULT_KEYMAP} onRotate={onRotate} onMirror={noop} onReset={noop} />)
  const toggle = screen.getByRole('button', { name: '화면 돌리기' })
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(screen.queryByRole('group', { name: '화면 돌리기·뒤집기' })).not.toBeInTheDocument()

  await userEvent.tab()
  expect(toggle).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const group = screen.getByRole('group', { name: '화면 돌리기·뒤집기' })
  // 펼친 것 전체(배율 포함)를 가리킨다
  expect(toggle).toHaveAttribute('aria-controls', group.closest('.rotate-popup')!.id)

  const order: (string | null)[] = []
  for (let i = 0; i < 4; i++) {
    await userEvent.tab()
    order.push(document.activeElement!.getAttribute('aria-label'))
  }
  expect(order).toEqual(['화면 반시계 방향으로 돌리기', '화면 시계 방향으로 돌리기', '좌우 뒤집기', '원위치'])

  // 펼친 채 여러 번 돌릴 수 있다
  await userEvent.click(screen.getByRole('button', { name: '화면 시계 방향으로 돌리기' }))
  expect(onRotate).toHaveBeenCalledWith(1)
  expect(screen.getByRole('group', { name: '화면 돌리기·뒤집기' })).toBeInTheDocument()

  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: '화면 돌리기·뒤집기' })).not.toBeInTheDocument()
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle).toHaveFocus()
})

test('#395 작은 화면: 펼친 알약은 바깥을 누르면 닫히고, 안에 있던 초점은 「돌리기」로 돌아온다', async () => {
  phone()
  render(
    <>
      <RotateControl view={VIEW_IDENTITY} keymap={DEFAULT_KEYMAP} onRotate={noop} onMirror={noop} onReset={noop} />
      <div data-testid="outside" />
    </>,
  )
  const toggle = screen.getByRole('button', { name: '화면 돌리기' })
  await userEvent.click(toggle)
  screen.getByRole('button', { name: '좌우 뒤집기' }).focus()
  // 안을 눌러도 닫히지 않는다
  fireEvent.pointerDown(screen.getByRole('button', { name: '좌우 뒤집기' }))
  expect(screen.getByRole('group', { name: '화면 돌리기·뒤집기' })).toBeInTheDocument()

  fireEvent.pointerDown(screen.getByTestId('outside'))
  expect(screen.queryByRole('group', { name: '화면 돌리기·뒤집기' })).not.toBeInTheDocument()
  expect(toggle).toHaveFocus()
})

test('#395 작은 화면: 돌리거나 뒤집혀 있으면 접힌 「돌리기」 버튼이 그것을 알린다', () => {
  phone()
  render(<RotateControl view={rotateView(VIEW_IDENTITY, 1)} keymap={DEFAULT_KEYMAP} onRotate={noop} onMirror={noop} onReset={noop} />)
  expect(screen.getByRole('button', { name: '화면 돌리기' })).toHaveAttribute('title', '화면 돌리기·뒤집기 (돌아가거나 뒤집혀 있어요)')
})
