import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  expect(screen.getByRole('button', { name: '다시 들어가 보기' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '첫 화면으로' })).toHaveAttribute('href', '/')
  window.history.replaceState(null, '', '/')
})

test('#443-15 「다시 들어가 보기」는 아직 막혀 있으면 알리고, 풀렸으면 그 노트를 연다', async () => {
  const assign = vi.fn()
  vi.stubGlobal('location', { pathname: '/note/abc', assign })
  let allowed = false
  const fetched = vi.fn(async () =>
    new Response(JSON.stringify(allowed ? {} : { code: 'kicked' }), { status: allowed ? 200 : 403, headers: { 'Content-Type': 'application/json' } }),
  )
  vi.stubGlobal('fetch', fetched)
  render(
    <MemoryRouter>
      <ErrorScreen kind="kicked" />
    </MemoryRouter>,
  )
  const again = screen.getByRole('button', { name: '다시 들어가 보기' })
  fireEvent.click(again)
  expect(await screen.findByText('아직 들어갈 수 없어요')).toHaveAttribute('role', 'status')
  expect(fetched).toHaveBeenCalledWith('/api/notes/abc', expect.anything())
  expect(assign).not.toHaveBeenCalled()

  allowed = true
  fireEvent.click(again)
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/note/abc'))
  vi.unstubAllGlobals()
})

test('못 불러온 화면은 「다시 시도」를 두고 연결이 돌아오면 저절로 다시 부른다', () => {
  const retry = vi.fn()
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  render(
    <MemoryRouter>
      <ErrorScreen kind="offline" onAction={retry} />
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
  onLine.mockRestore()
})

test('#443-14 다시 부르는 중에는 단추가 말하고 또 누를 수 없으며, 실패로 끝나면 한 번 알린다', () => {
  const retry = vi.fn()
  const screenOf = (props: { retrying?: boolean; failed?: boolean }) => (
    <MemoryRouter>
      <ErrorScreen kind="server" onAction={retry} {...props} />
    </MemoryRouter>
  )
  const { rerender } = render(screenOf({}))
  expect(screen.getByText('서버와 이야기하지 못했어요.')).toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('')
  expect(screen.getByRole('link', { name: '첫 화면으로' })).toBeInTheDocument()

  rerender(screenOf({ retrying: true }))
  const busy = screen.getByRole('button', { name: '다시 불러오는 중…' })
  expect(busy).toHaveAttribute('aria-busy', 'true')
  fireEvent.click(busy)
  expect(retry).not.toHaveBeenCalled()

  rerender(screenOf({ failed: true }))
  expect(screen.getByRole('status')).toHaveTextContent('아직 연결되지 않았어요')
  expect(screen.getByRole('button', { name: '다시 시도' })).not.toHaveAttribute('aria-busy')
})

test('기다리는 화면(status)은 초점을 가져가지 않는다', () => {
  render(
    <MemoryRouter>
      <MessageCard kicker="잠깐" title="기다려 주세요" desc="x" role="status" />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus()
})
