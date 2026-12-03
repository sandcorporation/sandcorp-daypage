import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { NoteRoute } from './NoteRoute'

const who = vi.hoisted(() => ({ out: { authenticated: false }, in: { authenticated: true }, current: 'out' as 'out' | 'in' }))
vi.mock('../auth/me', () => ({ useMe: () => ({ me: who[who.current], error: false }) }))

const respond = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
  who.current = 'out'
})

function open(preview: Response) {
  vi.stubGlobal('fetch', vi.fn(async () => preview))
  render(
    <MemoryRouter initialEntries={['/note/n1']}>
      <Routes>
        <Route path="/note/:noteId" element={<NoteRoute />} />
      </Routes>
    </MemoryRouter>,
  )
}

test('로그인하지 않은 사람에게 닫힌 노트는 초대 대신 닫힘과 사유를 보인다', async () => {
  open(respond(403, { code: 'note_closed', detail: '운영 정책에 따라 닫힌 노트예요. 사유: 광고 글' }))
  expect(await screen.findByRole('heading', { name: '닫힌 노트예요' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('사유: 광고 글')
  expect(screen.queryByRole('link', { name: /카카오로 로그인/ })).not.toBeInTheDocument()
})

test('로그인하지 않은 사람에게 열린 노트는 초대를 보인다', async () => {
  open(respond(200, { name: '우리집', online: 2, isFull: false }))
  expect(await screen.findByRole('link', { name: /카카오로 로그인하고 참여하기/ })).toBeInTheDocument()
})

test('정원이 찬 노트가 그 사이 닫혔으면 정원 대신 닫힘을 보인다', async () => {
  who.current = 'in'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/preview')
        ? respond(403, { code: 'note_closed', detail: '운영 정책에 따라 닫힌 노트예요. 사유: 광고 글' })
        : respond(403, { code: 'note_full', detail: '이 노트는 정원이 찼어요.' }),
    ),
  )
  render(
    <MemoryRouter initialEntries={['/note/n1']}>
      <Routes>
        <Route path="/note/:noteId" element={<NoteRoute />} />
      </Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByRole('heading', { name: '닫힌 노트예요' })).toBeInTheDocument()
  expect(screen.queryByText(/정원이 찼어요/)).not.toBeInTheDocument()
})

test('정원이 찬 노트의 미리보기를 못 받으면(403 까닭 없음) 정원 참으로 보인다', async () => {
  who.current = 'in'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.endsWith('/preview') ? respond(500, {}) : respond(403, { code: 'note_full', detail: '이 노트는 정원이 찼어요.' }),
    ),
  )
  render(
    <MemoryRouter initialEntries={['/note/n1']}>
      <Routes>
        <Route path="/note/:noteId" element={<NoteRoute />} />
      </Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByText('정원이 찼어요', { selector: '.invite-full' })).toBeInTheDocument()
})

test('노트를 못 불러온 화면의 「다시 시도」는 문서를 새로 열지 않고 다시 읽는다', async () => {
  let fail = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      if (fail) throw new TypeError('Failed to fetch')
      return respond(200, { name: '우리집', online: 2, isFull: false })
    }),
  )
  render(
    <MemoryRouter initialEntries={['/note/n1']}>
      <Routes>
        <Route path="/note/:noteId" element={<NoteRoute />} />
      </Routes>
    </MemoryRouter>,
  )
  const again = await screen.findByRole('button', { name: '다시 시도' })
  fail = false
  await userEvent.click(again)
  expect(await screen.findByRole('link', { name: /카카오로 로그인하고 참여하기/ })).toBeInTheDocument()
})
