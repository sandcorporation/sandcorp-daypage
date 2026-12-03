import { act, fireEvent, render, screen } from '@testing-library/react'
import { BUBBLE_MS, LONG_PRESS_MS, LongPressName } from './LongPressName'

function setup() {
  const onClick = vi.fn()
  render(
    <>
      <LongPressName />
      <div className="note-header-right">
        <a href="/h" title="기록" onClick={onClick}>
          <span className="btn-label">기록</span>
        </a>
        <button type="button" onClick={onClick}>
          참여 1명
        </button>
      </div>
    </>,
  )
  return { onClick }
}

const press = (el: Element, pointerType = 'touch') =>
  fireEvent.pointerDown(el, { pointerId: 5, pointerType, clientX: 10, clientY: 10, button: 0, buttons: 1 })

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom은 글자가 가려졌는지 몰라, 폰 CSS의 숨김(.btn-label)을 스타일로 흉내 낸다
  const style = document.createElement('style')
  style.textContent = '.btn-label { position: absolute; }'
  document.head.append(style)
})
afterEach(() => {
  vi.useRealTimers()
  document.head.querySelectorAll('style').forEach((s) => s.remove())
})

test('아이콘만 보이는 단추를 길게 누르면 이름 말풍선이 뜨고 잠시 뒤 사라진다(#415-12)', () => {
  setup()
  press(screen.getByTitle('기록'))
  expect(document.querySelector('.name-bubble')).toBeNull()
  act(() => void vi.advanceTimersByTime(LONG_PRESS_MS))
  expect(document.querySelector('.name-bubble')).toHaveTextContent('기록')
  act(() => void vi.advanceTimersByTime(BUBBLE_MS))
  expect(document.querySelector('.name-bubble')).toBeNull()
})

test('말풍선을 띄운 누르기의 클릭은 삼키고, 다음 누르기는 평소처럼 눌린다', () => {
  const { onClick } = setup()
  const link = screen.getByTitle('기록')
  press(link)
  act(() => void vi.advanceTimersByTime(LONG_PRESS_MS))
  fireEvent.pointerUp(link, { pointerType: 'touch' })
  fireEvent.click(link)
  expect(onClick).not.toHaveBeenCalled()
  press(link)
  fireEvent.pointerUp(link, { pointerType: 'touch' })
  fireEvent.click(link)
  expect(onClick).toHaveBeenCalledTimes(1)
})

test('짧게 누르거나 마우스로 누르면 말풍선이 없고, 보이는 글자가 있는 단추도 없다', () => {
  setup()
  const link = screen.getByTitle('기록')
  press(link)
  act(() => void vi.advanceTimersByTime(LONG_PRESS_MS - 50))
  fireEvent.pointerUp(link, { pointerType: 'touch' })
  act(() => void vi.advanceTimersByTime(200))
  expect(document.querySelector('.name-bubble')).toBeNull()
  press(link, 'mouse')
  act(() => void vi.advanceTimersByTime(LONG_PRESS_MS))
  expect(document.querySelector('.name-bubble')).toBeNull()
  press(screen.getByRole('button', { name: '참여 1명' }))
  act(() => void vi.advanceTimersByTime(LONG_PRESS_MS))
  expect(document.querySelector('.name-bubble')).toBeNull()
})

test('길게 누르면 초점이 지금 말풍선의 아이콘으로 옮겨지고, 말풍선이 사라지면 거둔다(#420-12)', () => {
  setup()
  const link = screen.getByTitle('기록')
  const other = screen.getByRole('button', { name: '참여 1명' })
  other.focus()
  press(link)
  act(() => void vi.advanceTimersByTime(LONG_PRESS_MS))
  expect(document.activeElement).toBe(link)
  act(() => void vi.advanceTimersByTime(BUBBLE_MS))
  expect(document.activeElement).not.toBe(link)
  expect(document.activeElement).not.toBe(other)
})

test('data-press-name 을 가진 것(참여자 얼굴)을 길게 누르면 그 이름이 뜬다(#425-12)', () => {
  render(
    <>
      <LongPressName />
      <div className="note-header-right">
        <button type="button">
          <span data-press-name="졸린 수달">수</span>
        </button>
      </div>
    </>,
  )
  press(screen.getByText('수'))
  act(() => void vi.advanceTimersByTime(LONG_PRESS_MS))
  expect(document.querySelector('.name-bubble')).toHaveTextContent('졸린 수달')
})
