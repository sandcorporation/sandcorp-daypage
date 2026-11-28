import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useToast } from './Toast'

test('버튼 달린 알림: 누르면 할 일을 부르고 알림을 닫는다', () => {
  const onClick = vi.fn()
  const hook = renderHook(() => useToast())
  act(() => hook.result.current.show('획 3개를 지웠어요.', { label: '되돌리기', onClick }))
  const view = render(<>{hook.result.current.toast}</>)
  fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
  expect(onClick).toHaveBeenCalledTimes(1)
  view.rerender(<>{hook.result.current.toast}</>)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

test('알림의 단추를 누르면 알림이 사라져도 초점이 오기 전 자리로 돌아간다', async () => {
  function Harness() {
    const { toast, show } = useToast()
    return (
      <>
        <button type="button" onClick={() => show('지웠어요', { label: '되돌리기', onClick: () => {} })}>
          지우기
        </button>
        {toast}
      </>
    )
  }
  render(<Harness />)
  const remove = screen.getByRole('button', { name: '지우기' })
  await userEvent.click(remove)
  await userEvent.tab()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(document.activeElement).not.toBe(document.body)
  expect(remove).toHaveFocus()
})

test('live 영역은 알림 전부터 있고, 같은 자리의 글만 바뀐다', () => {
  function Harness() {
    const { toast, show } = useToast()
    return (
      <>
        <button type="button" onClick={() => show('지웠어요')}>
          지우기
        </button>
        {toast}
      </>
    )
  }
  render(<Harness />)
  const region = screen.getByRole('status')
  expect(region).toBeEmptyDOMElement()
  fireEvent.click(screen.getByRole('button', { name: '지우기' }))
  expect(screen.getByRole('status')).toBe(region)
  expect(region).toHaveTextContent('지웠어요')
})

/** 놓치면 안 되는 알림(keep)과 짧은 알림을 띄우는 화면. onOuterEscape는 알림 밖의 Escape 동작 자리다. */
function KeptHarness({ onOuterEscape = () => {} }) {
  const { toast, show } = useToast()
  return (
    <main onKeyDown={(e) => e.key === 'Escape' && onOuterEscape()}>
      <button type="button" onClick={() => show('새 페이지가 열렸어요', { label: '지난 페이지 보기', onClick: () => {} }, 'rolled')}>
        넘기기
      </button>
      <button type="button" onClick={() => show('되돌릴 것이 없어요.')}>
        되돌리기
      </button>
      <input aria-label="이름" />
      {toast}
    </main>
  )
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test('keep 알림은 「알림 닫기」를 누르면 사라진다(#282)', () => {
  render(<KeptHarness />)
  press('넘기기')
  press('알림 닫기')
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(screen.queryByRole('button', { name: '지난 페이지 보기' })).toBeNull()
  expect(screen.queryByRole('button', { name: '알림 닫기' })).toBeNull()
})

test('keep 알림은 Escape로 사라진다(#282)', async () => {
  render(<KeptHarness />)
  press('넘기기')
  await userEvent.keyboard('{Escape}')
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
})

test('초점이 알림 안일 때 Escape는 알림만 닫고 초점은 오기 전 자리로 간다(#282)', async () => {
  const outer = vi.fn()
  const onWindow = vi.fn()
  render(<KeptHarness onOuterEscape={outer} />)
  press('넘기기')
  const before = screen.getByRole('textbox', { name: '이름' })
  before.focus()
  await userEvent.tab()
  expect(screen.getByRole('button', { name: '지난 페이지 보기' })).toHaveFocus()
  await userEvent.tab()
  expect(screen.getByRole('button', { name: '알림 닫기' })).toHaveFocus()
  window.addEventListener('keydown', onWindow)
  await userEvent.keyboard('{Escape}')
  window.removeEventListener('keydown', onWindow)
  expect(screen.getByRole('status')).toBeEmptyDOMElement()
  expect(outer).not.toHaveBeenCalled()
  expect(onWindow).not.toHaveBeenCalled()
  expect(before).toHaveFocus()
})

test('초점이 밖일 때 열린 창이나 글 쓰는 칸의 Escape는 알림을 닫지 않는다(#282)', async () => {
  render(<KeptHarness />)
  press('넘기기')
  screen.getByRole('textbox', { name: '이름' }).focus()
  await userEvent.keyboard('{Escape}')
  expect(screen.getByRole('status')).toHaveTextContent('새 페이지가 열렸어요')
  const dialog = document.body.appendChild(document.createElement('div'))
  dialog.setAttribute('role', 'dialog')
  fireEvent.keyDown(document.body, { key: 'Escape' })
  dialog.remove()
  expect(screen.getByRole('status')).toHaveTextContent('새 페이지가 열렸어요')
})

test('낭독 영역에는 문장만 있고 단추는 밖에 있다(#282)', () => {
  render(<KeptHarness />)
  press('넘기기')
  expect(screen.getByRole('status').textContent).toBe('새 페이지가 열렸어요')
})

test('짧은 알림이 keep 알림을 덮었다가 끝나면 keep 알림이 단추와 함께 다시 보인다(#282)', () => {
  vi.useFakeTimers()
  try {
    render(<KeptHarness />)
    press('넘기기')
    fireEvent.pointerDown(document.body)
    press('되돌리기')
    expect(screen.getByRole('status')).toHaveTextContent('되돌릴 것이 없어요.')
    expect(screen.queryByRole('button', { name: '지난 페이지 보기' })).toBeNull()
    act(() => void vi.advanceTimersByTime(2_300))
    expect(screen.getByRole('status')).toHaveTextContent('새 페이지가 열렸어요')
    expect(screen.getByRole('button', { name: '지난 페이지 보기' })).toBeInTheDocument()
    // keep 알림의 10초는 덮여 있던 동안에도 흐른다
    act(() => void vi.advanceTimersByTime(7_800))
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
  } finally {
    vi.useRealTimers()
  }
})
