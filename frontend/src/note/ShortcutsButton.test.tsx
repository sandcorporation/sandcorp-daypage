import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ShortcutsButton } from './ShortcutsButton'

test('#189 새 키를 받는 중에도 단추 위의 Enter는 그 단추의 동작을 한다', async () => {
  render(<ShortcutsButton open onOpen={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: /^펜 단축키 바꾸기/ }))
  screen.getByRole('button', { name: '끄기' }).focus()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: '펜 단축키 바꾸기: 없음' })).toBeInTheDocument()
})

test('새 키를 받는 중 단추 밖의 Enter는 받을 수 없는 키라고 알린다', async () => {
  render(<ShortcutsButton open onOpen={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: /^펜 단축키 바꾸기/ }))
  expect(fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Enter', code: 'Enter' })).toBe(false)
  expect(screen.getByText(/정해 둔 쓰임/)).toBeInTheDocument()
})

test('#324 창 제목 툴팁은 글 상자 안에서도 되돌리기·다시하기가 된다고 말한다(#450)', () => {
  render(<ShortcutsButton open onOpen={() => {}} />)
  expect(screen.getByRole('heading', { name: '단축키' })).toHaveAttribute('title', '글 상자에 쓰는 동안 쉼(되돌리기 Ctrl+Z·다시하기 Ctrl+Y는 돼요)')
})

test('#324 되돌리기 키를 끄면 그 줄은 「없음」 옆에 늘 되는 Ctrl+Z를 보인다', async () => {
  render(<ShortcutsButton open onOpen={() => {}} />)
  expect(screen.queryByLabelText(/^되돌리기 늘 되는 키/)).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: /^되돌리기 단축키 바꾸기/ }))
  await userEvent.click(screen.getByRole('button', { name: '끄기' }))
  expect(screen.getByRole('button', { name: '되돌리기 단축키 바꾸기: 없음' })).toBeInTheDocument()
  expect(screen.getByLabelText('되돌리기 늘 되는 키: Ctrl+Z')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '모두 기본값으로' }))
})
