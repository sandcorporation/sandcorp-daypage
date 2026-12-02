import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NoteName } from './NoteName'

test('만든 사람은 이름을 눌러 바꾸고 Enter로 저장한다', async () => {
  const onRename = vi.fn(async () => {})
  render(<NoteName name="이름 없는 노트" editable onRename={onRename} />)
  await userEvent.click(screen.getByRole('button', { name: /노트 이름 바꾸기/ }))
  const input = screen.getByLabelText('노트 이름')
  await userEvent.clear(input)
  await userEvent.type(input, '우리집 공용 노트{Enter}')
  expect(onRename).toHaveBeenCalledWith('우리집 공용 노트')
})

test('Escape는 바꾸지 않고 닫는다', async () => {
  const onRename = vi.fn(async () => {})
  render(<NoteName name="원래" editable onRename={onRename} />)
  await userEvent.click(screen.getByRole('button', { name: /노트 이름 바꾸기/ }))
  await userEvent.type(screen.getByLabelText('노트 이름'), '바꿈{Escape}')
  expect(onRename).not.toHaveBeenCalled()
})

test.each(['{Enter}', '{Escape}'])('%s로 닫으면 초점이 이름 단추로 돌아온다', async (key) => {
  render(<NoteName name="원래" editable onRename={vi.fn(async () => {})} />)
  await userEvent.click(screen.getByRole('button', { name: /노트 이름 바꾸기/ }))
  await userEvent.keyboard(key)
  expect(screen.getByRole('button', { name: /노트 이름 바꾸기/ })).toHaveFocus()
})

test('다른 곳을 눌러 닫으면 초점을 가져오지 않는다', async () => {
  render(
    <>
      <NoteName name="원래" editable onRename={vi.fn(async () => {})} />
      <button type="button">다른 곳</button>
    </>,
  )
  await userEvent.click(screen.getByRole('button', { name: /노트 이름 바꾸기/ }))
  await userEvent.click(screen.getByRole('button', { name: '다른 곳' }))
  expect(screen.getByRole('button', { name: '다른 곳' })).toHaveFocus()
})

test('참여자에게는 이름이 글자로만 보인다', () => {
  render(<NoteName name="공용" editable={false} onRename={vi.fn()} />)
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.getByText('공용')).toBeInTheDocument()
})

test('잘릴 수 있는 이름은 마우스에 전체 이름을 툴팁으로 보인다(바꿀 수 있든 없든)', () => {
  const name = '아주 긴 이름을 가진 우리집 공용 그림일기 노트 둘째 권'
  const { rerender } = render(<NoteName name={name} editable onRename={async () => {}} />)
  expect(screen.getByRole('button', { name: /노트 이름 바꾸기/ })).toHaveAttribute('title', name)
  rerender(<NoteName name={name} editable={false} onRename={async () => {}} />)
  expect(screen.getByText(name)).toHaveAttribute('title', name)
})

test('이름 칸이 열리면 기존 글이 선택돼 있다', async () => {
  render(<NoteName name="원래 이름" editable onRename={vi.fn(async () => {})} />)
  await userEvent.click(screen.getByRole('button', { name: /노트 이름 바꾸기/ }))
  const input = screen.getByLabelText('노트 이름') as HTMLInputElement
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, '원래 이름'.length])
})
