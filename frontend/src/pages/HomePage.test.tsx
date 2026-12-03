import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { ARRIVE_AT_TITLE } from '../components/useFocusOnArrival'
import { HomePage } from './HomePage'

type Handler = (url: string, init?: RequestInit) => unknown

function mockApi(handler: Handler) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const body = handler(url, init)
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderHome() {
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/note/:id" element={<p>노트 화면</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

function mockMeStatus(status: number) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status, headers: { 'Content-Type': 'application/json' } })))
}

test('/api/me가 500이면 문제가 생겼어요 화면을 보여준다', async () => {
  mockMeStatus(500)
  renderHome()
  expect(await screen.findByRole('heading', { name: '문제가 생겼어요' })).toBeInTheDocument()
})

describe('오프라인으로 첫 화면을 열면(#420-4)', () => {
  const setOnLine = (v: boolean) => vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(v)
  afterEach(() => vi.restoreAllMocks())

  test('서버 오류가 아니라 인터넷 연결이 끊겼다고 알리고, 다시 연결되면 저절로 홈이 그려진다', async () => {
    setOnLine(false)
    let up = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!up) throw new TypeError('Failed to fetch')
        return new Response(JSON.stringify({ authenticated: true, notes: [] }), { headers: { 'Content-Type': 'application/json' } })
      }),
    )
    renderHome()
    expect(await screen.findByRole('heading', { name: '인터넷 연결이 끊겼어요' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '다시 시도' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '문제가 생겼어요' })).not.toBeInTheDocument()
    // 글꼴은 한 시스템 글꼴로 그린다(#420-2)
    expect(document.querySelector('.font-system')).not.toBeNull()
    up = true
    setOnLine(true)
    act(() => void window.dispatchEvent(new Event('online')))
    expect(await screen.findByRole('heading', { name: '새 노트 만들기' })).toBeInTheDocument()
  })

  test('다시 시도를 눌러도 아직 끊겨 있으면 같은 화면에 남는다', async () => {
    setOnLine(false)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    renderHome()
    await userEvent.click(await screen.findByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText('아직 연결되지 않았어요')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('heading', { name: '인터넷 연결이 끊겼어요' })).toBeInTheDocument()
  })

  // #443-14 분류는 navigator.onLine 이 아니라 요청이 어떻게 실패했는지로
  test.each([
    ['onLine 이 참인데 요청이 망에서 실패', async () => Promise.reject(new TypeError('Failed to fetch')), '인터넷 연결이 끊겼어요'],
    ['서버가 502', async () => new Response('', { status: 502 }), '문제가 생겼어요'],
  ])('%s', async (_, fetcher, title) => {
    setOnLine(true)
    vi.stubGlobal('fetch', vi.fn(fetcher))
    renderHome()
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument()
  })
})

test('/api/me가 401이면 공개 첫 화면을 보여준다', async () => {
  mockMeStatus(401)
  renderHome()
  expect((await screen.findAllByRole('link', { name: '카카오 로그인' })).length).toBe(2)
  expect(screen.queryByText(/로그아웃했어요/)).toBeNull()
  // 첫 문장은 접속사로 읽히지 않고 사진을 알린다(#443-28)
  expect(screen.getByText(/^그리기·쓰기·지우기, 사진 붙이기\./)).toBeInTheDocument()
})

test('/api/me를 기다리는 동안 불러오는 중을 알린다', () => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
  renderHome()
  expect(screen.getByRole('status')).toHaveTextContent('불러오는 중')
})

test('비로그인 사용자에게 머리와 가운데에 같은 낱말의 카카오 로그인을 보여준다', async () => {
  mockApi(() => ({ authenticated: false, notes: [] }))
  renderHome()
  const links = await screen.findAllByRole('link', { name: '카카오 로그인' })
  expect(links).toHaveLength(2)
  for (const link of links) expect(link).toHaveAttribute('href', '/auth/kakao/login?next=%2F')
})

test('비로그인 홈 하단에 Sandcorp 링크가 rel 없이 걸린다', async () => {
  mockApi(() => ({ authenticated: false, notes: [] }))
  renderHome()
  const link = await screen.findByRole('link', { name: 'Made by Sandcorp' })
  expect(link).toHaveAttribute('href', 'https://sandcorp.co.kr/?utm_source=daypage&utm_medium=footer')
  expect(link).not.toHaveAttribute('rel')
})

test('로그인 사용자는 참여한 노트 목록을 보고 내가 만든 노트를 구분한다', async () => {
  mockApi(() => ({
    authenticated: true,
    notes: [
      { id: 'a', name: '우리집 공용 노트', isOwner: true, memberCount: 3, memberLimit: null },
      { id: 'b', name: '스터디', isOwner: false, memberCount: 2, memberLimit: 4 },
    ],
  }))
  renderHome()
  expect(await screen.findByText('우리집 공용 노트')).toBeInTheDocument()
  expect(screen.getByText('참여 3명 · 내가 만듦')).toBeInTheDocument()
  expect(screen.getByText('참여 2 / 4명')).toBeInTheDocument()
})

test('노트가 하나도 없으면 만들거나 받은 링크로 들어가라고 알린다(리뷰 회귀 tscen S2)', async () => {
  mockApi(() => ({ authenticated: true, notes: [] }))
  renderHome()
  expect(await screen.findByText('아직 노트가 없어요. 새 노트를 만들거나 받은 링크로 들어가 보세요.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '노트 만들기' })).toBeInTheDocument()
})

test('새 노트를 만들면 그 노트로 이동한다', async () => {
  const fetchMock = mockApi((url) =>
    url === '/api/notes' ? { id: 'new123', url: 'x' } : { authenticated: true, notes: [] },
  )
  renderHome()
  await userEvent.type(await screen.findByLabelText('노트 이름'), '캠핑 준비')
  await userEvent.selectOptions(screen.getByLabelText(/정원/), '4')
  await userEvent.click(screen.getByRole('button', { name: '노트 만들기' }))
  expect(await screen.findByText('노트 화면')).toBeInTheDocument()
  const [, init] = fetchMock.mock.calls.find(([url]) => url === '/api/notes')!
  expect(JSON.parse(String(init?.body))).toEqual({ name: '캠핑 준비', memberLimit: 4, sealHour: 0 })
})

test('노트를 만들 때 새 페이지 시각을 고른다(기본은 00:00)', async () => {
  const fetchMock = mockApi((url) => (url === '/api/notes' ? { id: 'new123', url: 'x' } : { authenticated: true, notes: [] }))
  renderHome()
  const select = await screen.findByLabelText('새 페이지 시각(정각)')
  expect(select).toHaveValue('0')
  // 라벨과 고른 시각이 붙어 「시각00:00」으로 읽히지 않게 라벨은 따로 이름을 준다(#410)
  expect(screen.getByRole('combobox', { name: '새 페이지 시각(정각)' })).toBe(select)
  expect(screen.getAllByRole('option', { name: /^\d\d:00$/ })).toHaveLength(24)
  await userEvent.selectOptions(select, '4')
  await userEvent.click(screen.getByRole('button', { name: '노트 만들기' }))
  await screen.findByText('노트 화면')
  const [, init] = fetchMock.mock.calls.find(([url]) => url === '/api/notes')!
  expect(JSON.parse(String(init?.body))).toMatchObject({ sealHour: 4 })
})

test('다른 화면에서 동작을 마치고 오면 제목에 초점을 둔다', async () => {
  mockApi(() => ({ authenticated: true, notes: [] }))
  render(
    <MemoryRouter initialEntries={[{ pathname: '/', ...ARRIVE_AT_TITLE }]}>
      <HomePage />
    </MemoryRouter>,
  )
  const heading = await screen.findByRole('heading', { level: 1, name: '새 노트 만들기' })
  await waitFor(() => expect(heading).toHaveFocus())
})

test('내가 만든 노트만 지울 수 있고, 확인하면 지운 뒤 목록에서 사라진다', async () => {
  let notes = [
    { id: 'mine', name: '우리집 노트', isOwner: true, memberCount: 2, memberLimit: null },
    { id: 'theirs', name: '남의 노트', isOwner: false, memberCount: 3, memberLimit: null },
  ]
  const fetchMock = mockApi((url, init) => {
    if (url === '/api/notes/mine' && init?.method === 'DELETE') {
      notes = notes.filter((n) => n.id !== 'mine')
      return null
    }
    return { authenticated: true, notes }
  })
  renderHome()
  expect(await screen.findByText('우리집 노트')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '노트 삭제: 남의 노트' })).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: '노트 삭제: 우리집 노트' }))
  const dialog = screen.getByRole('alertdialog')
  // 조사가 필요 없는 제목(영문 이름에 「을(를)」이 붙지 않는다, #430-2)
  expect(dialog).toHaveAccessibleName('노트 지우기 — ‘우리집 노트’')
  expect(dialog).toHaveTextContent('되돌릴 수 없어요')
  expect(dialog).toHaveTextContent('참여자 1명') // 2명 중 나를 뺀 사람
  await userEvent.click(screen.getByRole('button', { name: '삭제' }))

  expect(fetchMock).toHaveBeenCalledWith('/api/notes/mine', expect.objectContaining({ method: 'DELETE' }))
  await waitFor(() => expect(screen.queryByText('우리집 노트')).not.toBeInTheDocument())
  expect(screen.getByText('남의 노트')).toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: '새 노트 만들기' })).toHaveFocus()
})

test('삭제 확인 창에서 취소하면 지우지 않는다', async () => {
  const fetchMock = mockApi(() => ({
    authenticated: true,
    notes: [{ id: 'mine', name: '우리집 노트', isOwner: true, memberCount: 1, memberLimit: null }],
  }))
  renderHome()
  await userEvent.click(await screen.findByRole('button', { name: '노트 삭제: 우리집 노트' }))
  await userEvent.click(screen.getByRole('button', { name: '취소' }))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '노트 삭제: 우리집 노트' })).toHaveFocus()
  expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false)
})

test('푸터에 개인정보·오류 기록 링크가 있다', async () => {
  mockApi(() => ({ authenticated: false, notes: [] }))
  renderHome()
  const link = await screen.findByRole('link', { name: '개인정보·오류 기록' })
  expect(link).toHaveAttribute('href', 'https://sandcorporation.github.io/privacy-and-terms/errors/')
  expect(link).toHaveAttribute('rel', 'noopener')
})

test('삭제가 운영 조치로 막히면 서버가 준 글을 보인다', async () => {
  const detail = '운영 정책에 따라 닫힌 노트예요. 사유: 광고 글'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? new Response(JSON.stringify({ code: 'note_closed', detail }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          })
        : new Response(
            JSON.stringify({
              authenticated: true,
              notes: [{ id: 'mine', name: '우리집 노트', isOwner: true, memberCount: 1, memberLimit: null }],
            }),
            { headers: { 'Content-Type': 'application/json' } },
          ),
    ),
  )
  renderHome()
  await userEvent.click(await screen.findByRole('button', { name: '노트 삭제: 우리집 노트' }))
  await userEvent.click(screen.getByRole('button', { name: '삭제' }))
  expect(await screen.findByText(detail)).toBeInTheDocument()
  expect(screen.getByText('우리집 노트')).toBeInTheDocument()
})

test('삭제가 거절되면 글이 확인 창 안에만 뜨고, 창을 닫으면 만들기 폼에 남지 않는다', async () => {
  const detail = '운영 정책에 따라 닫힌 노트예요. 사유: 광고 글'
  const notes = Array.from({ length: 20 }, (_, i) => ({
    id: `n${i}`,
    name: `노트 ${i}`,
    isOwner: true,
    memberCount: 1,
    memberLimit: null,
  }))
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? new Response(JSON.stringify({ code: 'note_closed', detail }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' },
          })
        : new Response(JSON.stringify({ authenticated: true, notes }), {
            headers: { 'Content-Type': 'application/json' },
          }),
    ),
  )
  renderHome()
  await userEvent.click(await screen.findByRole('button', { name: '노트 삭제: 노트 19' }))
  await userEvent.click(screen.getByRole('button', { name: '삭제' }))

  const dialog = screen.getByRole('alertdialog')
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(detail)
  expect(screen.getAllByText(detail)).toHaveLength(1)

  await userEvent.click(within(dialog).getByRole('button', { name: '취소' }))
  expect(screen.queryByText(detail)).not.toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: '노트 삭제: 노트 0' }))
  expect(within(screen.getByRole('alertdialog')).queryByRole('alert')).not.toBeInTheDocument()
})

test('노트를 만드는 동안 단추는 초점을 지키고, 실패해도 초점이 남는다', async () => {
  let fail = () => {}
  const fetchMock = vi.fn((url: string) => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    if (url === '/api/notes') return new Promise<Response>((resolve) => (fail = () => resolve(json({}, 500))))
    return Promise.resolve(json({ authenticated: true, notes: [] }))
  })
  vi.stubGlobal('fetch', fetchMock)
  renderHome()
  const button = await screen.findByRole('button', { name: '노트 만들기' })
  await userEvent.click(button)
  expect(button).not.toBeDisabled()
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).toHaveFocus()
  await userEvent.click(button)
  expect(fetchMock.mock.calls.filter(([url]) => url === '/api/notes')).toHaveLength(1)
  fail()
  expect(await screen.findByRole('alert')).toHaveTextContent('노트를 만들지 못했어요')
  await waitFor(() => expect(button).toHaveFocus())
})

test('로그아웃하면 첫 화면의 제목에 초점을 두고, 로그아웃했다고 알리며 다시 로그인할 길을 준다(#443-30)', async () => {
  let loggedIn = true
  mockApi((url) => {
    if (url === '/auth/logout') loggedIn = false
    return { authenticated: loggedIn, notes: [] }
  })
  renderHome()
  await userEvent.click(await screen.findByRole('button', { name: '로그아웃' }))
  expect((await screen.findAllByRole('link', { name: '카카오 로그인' })).length).toBe(2)
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
  expect(screen.getByRole('status')).toHaveTextContent('로그아웃했어요 · 다시 로그인')
  expect(screen.getByRole('link', { name: '다시 로그인' })).toHaveAttribute('href', expect.stringContaining('next='))
})

test('노트를 지우면 어느 노트를 지웠는지 알린다', async () => {
  mockApi(() => ({ authenticated: true, notes: [{ id: 'n1', name: '우리집 노트', isOwner: true, memberCount: 1, memberLimit: null }] }))
  renderHome()
  await userEvent.click(await screen.findByRole('button', { name: '노트 삭제: 우리집 노트' }))
  await userEvent.click(screen.getByRole('button', { name: '삭제' }))
  expect(await screen.findByText('‘우리집 노트’ 노트를 지웠어요')).toHaveAttribute('role', 'status')
})

test('노트 화면에서 지우고 오면 알리고, 방문 기록에서는 알림을 지운다', async () => {
  mockApi(() => ({ authenticated: true, notes: [] }))
  const states: unknown[] = []
  function Spy() {
    states.push(useLocation().state)
    return null
  }
  render(
    <MemoryRouter initialEntries={[{ pathname: '/', state: { focusTitle: true, notice: '‘모임’ 노트를 지웠어요' } }]}>
      <HomePage />
      <Spy />
    </MemoryRouter>,
  )
  expect(await screen.findByText('‘모임’ 노트를 지웠어요')).toHaveAttribute('role', 'status')
  await waitFor(() => expect(screen.getByRole('heading', { name: '새 노트 만들기' })).toHaveFocus())
  expect(states.at(-1)).toEqual({ focusTitle: true })
})

test('운영자가 닫은 노트의 카드는 닫힘을 알린다', async () => {
  mockApi(() => ({
    authenticated: true,
    notes: [
      { id: 'a', name: '열린 노트', isOwner: false, memberCount: 2, memberLimit: null, closed: false },
      { id: 'b', name: '닫힌 노트 하나', isOwner: false, memberCount: 2, memberLimit: null, closed: true },
    ],
  }))
  renderHome()
  expect(await screen.findByRole('link', { name: /닫힌 노트 하나.*닫힌 노트$/ })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /열린 노트/ })).not.toHaveTextContent('닫힌')
})
