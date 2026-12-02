import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { ErrorScreen, MessageCard } from './ErrorScreen'

test('오류 화면이 뜨면 화면 제목에 초점이 간다(#415-15)', () => {
  render(
    <MemoryRouter>
      <ErrorScreen kind="left" />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
})

test('내보낸 화면은 다음 길을 말하고 같은 노트를 다시 읽는 길을 둔다', () => {
  window.history.replaceState(null, '', '/note/abc/history')
  render(
    <MemoryRouter>
      <ErrorScreen kind="kicked" detail="노트를 만든 사람이 이 노트에서 내보냈어요." />
    </MemoryRouter>,
  )
  expect(screen.getByText('노트를 만든 사람이 이 노트에서 내보냈어요.')).toBeInTheDocument()
  expect(screen.getByText('다시 허용되면 이 링크로 들어올 수 있어요.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '다시 들어가 보기' })).toHaveAttribute('href', '/note/abc')
  expect(screen.getByRole('link', { name: '첫 화면으로' })).toHaveAttribute('href', '/')
  window.history.replaceState(null, '', '/')
})

test('못 불러온 화면은 「다시 시도」를 두고 연결이 돌아오면 저절로 다시 부른다', () => {
  const retry = vi.fn()
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  render(
    <MemoryRouter>
      <ErrorScreen kind="server" onAction={retry} />
    </MemoryRouter>,
  )
  // 끊겨서 못 불러온 것이면 서버 탓으로 말하지 않고, 문서를 새로 여는 길도 두지 않는다
  expect(screen.getByRole('heading', { name: '인터넷 연결이 끊겼어요' })).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: '첫 화면으로' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(retry).toHaveBeenCalledTimes(1)
  onLine.mockReturnValue(true)
  act(() => void window.dispatchEvent(new Event('online')))
  expect(retry).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('link', { name: '첫 화면으로' })).toBeInTheDocument()
  onLine.mockRestore()
})

test('기다리는 화면(status)은 초점을 가져가지 않는다', () => {
  render(
    <MemoryRouter>
      <MessageCard kicker="잠깐" title="기다려 주세요" desc="x" role="status" />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus()
})
