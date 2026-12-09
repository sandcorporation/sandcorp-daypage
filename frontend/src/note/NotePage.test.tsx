import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { FakeProvider } from '../test/fakeProvider'
import { CHECK_AFTER_MS, forgetPendingGuardDrop } from './unsent'
import { SILENT_AFTER_MS } from './useRealtime'
import { ARRIVE_AT_TITLE, type ArrivalState } from '../components/useFocusOnArrival'
import { NotePage } from './NotePage'
import { LOST_TEXT as LOST } from './lostEdits'
import type * as Y from 'yjs'
import { addStroke, addTextBox, readTextBoxes, updateTextBox } from '../page/doc'
import type { NoteDetail } from './types'
import { addPhoto } from '../page/photos'
import { DEFAULT_KEYMAP, resetKeymapStore, setKeymap } from '../page/shortcuts'

/** 장 교체 뒤 다시 읽기(참여하지 않는 조회, ?join=false)와 처음 읽기 모두 */
const isNoteRead = (url: string) => url.split('?')[0] === '/api/notes/n1'

vi.mock('../page/paperImage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../page/paperImage')>()),
  // 캔버스가 없는 jsdom: 줄이기는 건너뛰고 올리기 요청만 시험한다
  shrinkPaperImage: vi.fn(async () => ({ data: new Uint8Array(3), mime: 'image/webp', width: 4, height: 4 })),
}))

vi.mock('y-websocket', async () => ({ WebsocketProvider: (await import('../test/fakeProvider')).FakeProvider }))

const NOTE: NoteDetail = {
  id: 'n1',
  name: '우리 노트',
  url: 'http://localhost/note/n1',
  isOwner: false,
  page: { key: '2026-10-15', date: '2026-10-15', seq: 1, openedAt: '2026-10-15T00:00:00+09:00', dueAt: '2026-10-16T00:00:00+09:00' },
  sealHour: 0,
  serverNow: '2026-10-15T15:00:00+09:00',
  me: { nickname: '말랑한 고양이', color: '#E5484D' },
  online: 0,
  memberCount: 2,
  memberLimit: null,
  colors: [],
}

function latest() {
  return FakeProvider.instances[FakeProvider.instances.length - 1]
}

function renderNote() {
  render(
    <MemoryRouter>
      <NotePage initial={NOTE} />
      <Where />
    </MemoryRouter>,
  )
}

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>
}

beforeEach(() => {
  FakeProvider.instances = []
  // 앞 시험이 남긴 가드 항목·끝나지 않은 가드 걷기가 이 시험의 history 를 건드리지 않게 한다
  forgetPendingGuardDrop()
  window.history.replaceState(null, '', '/')
  // jsdom에는 ResizeObserver가 없다(지면이 크기를 잴 때 쓴다).
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})

afterEach(() => vi.unstubAllGlobals())

test('노트를 만들고 오면 새 화면의 제목에 초점을 둔다', () => {
  render(
    <MemoryRouter initialEntries={[{ pathname: '/note/n1', ...ARRIVE_AT_TITLE }]}>
      <NotePage initial={NOTE} />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { level: 1, name: '우리 노트' })).toHaveFocus()
})

test('링크로 들어오면 제목이 초점을 가져가지 않는다', () => {
  renderNote()
  expect(screen.getByRole('heading', { level: 1, name: '우리 노트' })).not.toHaveFocus()
})

test('수용 인원이 차면 대기 화면에서 순번을 보고, 차례가 오면 노트가 열린다', async () => {
  renderNote()
  act(() => latest().receive(101, { type: 'queued', position: 3 }))
  expect(screen.getByRole('status')).toHaveTextContent('지금 3번째')
  act(() => latest().receive(101, { type: 'queued', position: 2 }))
  expect(screen.getByRole('status')).toHaveTextContent('지금 2번째')
  act(() => latest().emit('sync', [true]))
  expect(screen.queryByText(/잠시 기다려 주세요/)).not.toBeInTheDocument()
  expect(screen.getByText('우리 노트')).toBeInTheDocument()
})

test('대기열까지 가득 차면 잠시 후 다시 화면을 보이고, 다시 시도는 새로 접속한다', async () => {
  renderNote()
  const first = latest()
  act(() => first.emit('connection-close', [{ code: 4430 }]))
  expect(first.shouldConnect).toBe(false)
  expect(screen.getByText(/사람이 너무 많아요/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
  expect(latest()).not.toBe(first)
  expect(screen.queryByText(/사람이 너무 많아요/)).not.toBeInTheDocument()
})

test('자리를 비워 내보내지면 자동으로 다시 붙지 않고, 다시 들어가기는 새로 접속한다', async () => {
  renderNote()
  const first = latest()
  act(() => first.emit('connection-close', [{ code: 4408 }]))
  expect(first.shouldConnect).toBe(false)
  expect(screen.getByText(/자리를 비워 나갔어요/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '다시 들어가기' }))
  expect(latest()).not.toBe(first)
  expect(screen.queryByText(/자리를 비워 나갔어요/)).not.toBeInTheDocument()
  expect(document.activeElement).not.toBe(document.body)
  expect(screen.getByRole('heading', { level: 1, name: NOTE.name })).toHaveFocus()
})

test('노트 색이 바뀌었다는 알림(102)을 받으면 도구 막대가 바로 바뀐다', async () => {
  renderNote()
  act(() => latest().receive(102, { type: 'note_colors', colors: ['#16794f'] }))
  await userEvent.click(screen.getByRole('button', { name: /^잉크:/ }))
  expect(screen.getByRole('button', { name: '노트 색 #16794f' })).toBeInTheDocument()
})

const PAPER_IMAGE = 'c3'.repeat(16)
const paperLayerStyle = () => document.querySelector('.page-layer.paper')?.getAttribute('style') ?? ''

test('종이 알림(103)을 받으면 새로 고침 없이 내지 이미지 배경이 깔리고 지워진다', () => {
  renderNote()
  expect(paperLayerStyle()).not.toContain('paper-image')
  act(() => latest().receive(103, { type: 'note_paper', paper: { pattern: 'lined', margin: true, color: 'white', image: PAPER_IMAGE, rev: 1 } }))
  expect(paperLayerStyle()).toContain(`/api/notes/n1/paper-image/${PAPER_IMAGE}`)
  // 늦게 온 옛 알림은 버린다
  act(() => latest().receive(103, { type: 'note_paper', paper: { pattern: 'lined', margin: true, color: 'white', rev: 0 } }))
  expect(paperLayerStyle()).toContain(PAPER_IMAGE)
  act(() => latest().receive(103, { type: 'note_paper', paper: { pattern: 'lined', margin: true, color: 'white', rev: 2 } }))
  expect(paperLayerStyle()).not.toContain('paper-image')
})

test('노트를 늦게 연 화면은 노트 정보의 종이 이미지로 같은 배경을 받는다', () => {
  render(
    <MemoryRouter>
      <NotePage initial={{ ...NOTE, paper: { pattern: 'lined', margin: true, color: 'white', image: PAPER_IMAGE, rev: 4 } }} />
    </MemoryRouter>,
  )
  expect(paperLayerStyle()).toContain(`/api/notes/n1/paper-image/${PAPER_IMAGE}`)
})

test('다시 접속하면 snapshot 종이를 rev 비교 없이 받아 끊긴 사이 바뀐 배경을 맞춘다', () => {
  render(
    <MemoryRouter>
      <NotePage initial={{ ...NOTE, paper: { pattern: 'lined', margin: true, color: 'white', image: PAPER_IMAGE, rev: 4 } }} />
    </MemoryRouter>,
  )
  act(() => latest().receive(103, { type: 'note_paper', snapshot: true, paper: { pattern: 'lined', margin: true, color: 'white', rev: 4 } }))
  expect(paperLayerStyle()).not.toContain('paper-image')
})

test('내지 이미지는 응답을 받은 뒤에야 배경이 바뀌고, 끊기면 버튼을 쓸 수 없다', async () => {
  let reply!: (res: Response) => void
  const request = vi.fn(() => new Promise<Response>((resolve) => (reply = resolve)))
  vi.stubGlobal('fetch', request)
  renderNote()
  act(() => latest().emit('status', [{ status: 'connected' }]))
  await userEvent.click(screen.getByRole('button', { name: '종이' }))
  const input = document.querySelector<HTMLInputElement>('.paper-image input[type=file]')!
  await userEvent.upload(input, new File([new Uint8Array(2)], 'bg.png', { type: 'image/png' }))
  await waitFor(() => expect(request).toHaveBeenCalledWith('/api/notes/n1/paper-image', expect.objectContaining({ method: 'POST' })))
  // 올리는 동안은 기존 배경이 그대로다
  expect(screen.getByRole('button', { name: '올리는 중…' })).toBeDisabled()
  expect(paperLayerStyle()).not.toContain('paper-image')
  await act(async () =>
    reply(new Response(JSON.stringify({ pattern: 'lined', margin: true, color: 'white', image: PAPER_IMAGE, rev: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } })),
  )
  await waitFor(() => expect(paperLayerStyle()).toContain(`/api/notes/n1/paper-image/${PAPER_IMAGE}`))
  expect(screen.getByRole('button', { name: '이미지 바꾸기' })).toBeEnabled()
  // 연결이 끊기면 쓸 수 없다
  act(() => latest().emit('status', [{ status: 'disconnected' }]))
  expect(screen.getByRole('button', { name: '이미지 바꾸기' })).toBeDisabled()
  expect(screen.getByRole('button', { name: '지우기' })).toBeDisabled()
})

test('노트 머리말 알림(105)을 받으면 이름과 참여 수가 바로 바뀐다', async () => {
  renderNote()
  expect(screen.getByText('참여 2명')).toBeInTheDocument()
  act(() => latest().receive(105, { type: 'note_info', name: '바뀐 이름', memberCount: 3, memberLimit: 4 }))
  expect(screen.getByText('바뀐 이름')).toBeInTheDocument()
  expect(screen.queryByText('우리 노트')).not.toBeInTheDocument()
  expect(screen.getByText('참여 3 / 4명')).toBeInTheDocument()
})

// 동시에 들어오면 먼저 읽은 수가 늦게 도착할 수 있다. 판이 더 작은 알림은 버린다(#222).
test('머리말 알림(105)이 거꾸로 와도 판이 큰 값이 남는다', () => {
  renderNote()
  act(() => latest().receive(105, { type: 'note_info', name: NOTE.name, memberCount: 4, memberLimit: 8, seq: 12 }))
  act(() => latest().receive(105, { type: 'note_info', name: NOTE.name, memberCount: 3, memberLimit: 8, seq: 11 }))
  expect(screen.getByText('참여 4 / 8명')).toBeInTheDocument()
  act(() => latest().receive(105, { type: 'note_info', name: NOTE.name, memberCount: 5, memberLimit: 8, seq: 13 }))
  expect(screen.getByText('참여 5 / 8명')).toBeInTheDocument()
})

// 다시 허용은 참여 수가 그대로라, 알림이 온 것만으로 다시 읽어야 한다(#197)
test('참여자 창을 열어 둔 사이 알림(105)이 오면 참여 수가 같아도 목록을 다시 읽는다', async () => {
  let kicked = [{ id: 9, nickname: '푸른 고래', at: '2026-10-20T03:00:00Z' }]
  vi.stubGlobal('fetch', async (url: string) =>
    new Response(JSON.stringify(url.endsWith('/members') ? { members: [], kicked } : {}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  )
  render(
    <MemoryRouter>
      <NotePage initial={{ ...NOTE, isOwner: true }} />
    </MemoryRouter>,
  )
  await userEvent.click(screen.getByRole('button', { name: /^참여 / }))
  expect(await screen.findByRole('button', { name: '푸른 고래 다시 허용' })).toBeInTheDocument()
  kicked = []
  act(() => latest().receive(105, { type: 'note_info', name: NOTE.name, memberCount: 2, memberLimit: null }))
  expect(await screen.findByText('내보낸 사람이 없어요.')).toBeInTheDocument()
})

test('고르고 있던 노트 색이 빠지면 기본 잉크로 돌아간다', async () => {
  renderNote()
  act(() => latest().receive(102, { type: 'note_colors', colors: ['#16794f'] }))
  await userEvent.click(screen.getByRole('button', { name: /^잉크:/ }))
  await userEvent.click(screen.getByRole('button', { name: '노트 색 #16794f' }))
  expect(screen.getByRole('button', { name: '잉크: 노트 색 #16794f' })).toBeInTheDocument()
  act(() => latest().receive(102, { type: 'note_colors', colors: [] }))
  expect(screen.getByRole('button', { name: '잉크: 잉크 파랑' })).toBeInTheDocument()
})

test('운영자가 노트를 닫으면 다시 붙지 않고, 서버가 알려 준 사유와 함께 닫힌 노트 안내를 보인다', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      new Response(JSON.stringify({ code: 'note_closed', detail: '운영 정책에 따라 닫힌 노트예요. 사유: 광고 글' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
  renderNote()
  const first = latest()
  act(() => first.emit('connection-close', [{ code: 4410 }]))
  expect(first.shouldConnect).toBe(false)
  expect(screen.getByRole('heading', { name: '닫힌 노트예요' })).toBeInTheDocument()
  expect(await screen.findByText(/사유: 광고 글/)).toBeInTheDocument()
})

test('내보내지거나 정지되면 다시 붙지 않고 그 안내를 보인다', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })))
  renderNote()
  act(() => latest().emit('connection-close', [{ code: 4411 }]))
  expect(screen.getByRole('heading', { name: '이 노트에 들어갈 수 없어요' })).toBeInTheDocument()
})

test('다른 탭에서 로그아웃한 뒤 실시간이 4401로 닫히면 로그인으로 안내한다', () => {
  renderNote()
  const first = latest()
  act(() => first.emit('connection-close', [{ code: 4401 }]))
  expect(first.shouldConnect).toBe(false)
  expect(screen.getByRole('heading', { name: '로그인이 풀렸어요' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '카카오 로그인' })).toHaveAttribute('href', '/auth/kakao/login?next=%2Fnote%2Fn1')
})

test('장 교체 재조회가 401이면 몇 초마다 되풀이하지 않고 로그인으로 안내한다', async () => {
  const request = vi.fn(async () => new Response('{}', { status: 401 }))
  vi.stubGlobal('fetch', request)
  renderNote()
  act(() => latest().emit('connection-close', [{ code: 4409 }]))
  expect(await screen.findByRole('heading', { name: '로그인이 풀렸어요' })).toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(1)
})

test('같은 사람이 다른 탭에서 노트를 나가면 다시 붙지 않고 나갔다고 알린다', () => {
  renderNote()
  const first = latest()
  act(() => first.emit('connection-close', [{ code: 4412 }]))
  expect(first.shouldConnect).toBe(false)
  expect(screen.getByRole('heading', { name: '노트에서 나갔어요' })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: '첫 화면으로' })).toBeInTheDocument()
})

test('끊긴 까닭을 물었는데 이유 없는 403이면 화면의 설명을 그대로 둔다', async () => {
  const request = vi.fn(async () => new Response('<h1>Forbidden</h1>', { status: 403 }))
  vi.stubGlobal('fetch', request)
  renderNote()
  await act(async () => latest().emit('connection-close', [{ code: 4411 }]))
  expect(request).toHaveBeenCalled()
  expect(screen.getByText('노트를 만든 사람이 이 노트에서 내보냈어요.')).toBeInTheDocument()
  expect(screen.queryByText('요청을 처리하지 못했어요.')).not.toBeInTheDocument()
})

test('집중 모드를 켜면 머리글·아래 칩이 숨고 전체 화면을 시도하며, Esc로 나온다', async () => {
  const request = vi.fn(async () => {})
  Object.defineProperty(document.documentElement, 'requestFullscreen', { value: request, configurable: true })
  renderNote()
  expect(screen.getByRole('button', { name: '링크 공유' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: '집중 모드', pressed: false }))
  expect(request).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: '집중 모드', pressed: true })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '링크 공유' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '새 소식' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '확대' })).toBeInTheDocument()
  // #442 연결돼 있으면 알약도 숨고, 끊기면 알약만 돌아온다
  const pill = () => document.querySelector('.connection-pill')
  act(() => {
    latest().emit('status', [{ status: 'connected' }])
    latest().emit('sync', [true])
  })
  expect(pill()).not.toBeInTheDocument()
  act(() => {
    latest().emit('sync', [false])
    latest().emit('status', [{ status: 'disconnected' }])
  })
  expect(pill()).toHaveAccessibleName('연결이 끊겼어요 · 다시 연결하는 중…')
  expect(screen.queryByRole('button', { name: '새 소식' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: '건의하기' })).not.toBeInTheDocument()
  act(() => {
    latest().emit('status', [{ status: 'connected' }])
    latest().emit('sync', [true])
  })
  expect(pill()).not.toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(screen.getByRole('button', { name: '링크 공유' })).toBeInTheDocument()
})

describe('작은 화면 아래 알약(#395)', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(max-width: 720px)',
      addEventListener() {},
      removeEventListener() {},
    }))
  })

  test('연결 점 → 새 소식 → 건의 → 손가락·화면 → 돌리기 차례로 Tab이 돌고, 배율 줄은 없다', async () => {
    renderNote()
    const area = document.querySelector<HTMLElement>('.bottom-area')!
    const dot = within(area).getByRole('button', { name: '연결하는 중…' })
    expect(dot).toHaveAttribute('title', '연결하는 중…')
    dot.focus()
    const order: (string | null)[] = []
    for (let el = document.activeElement; el && area.contains(el); el = document.activeElement) {
      order.push(el.getAttribute('aria-label'))
      await userEvent.tab()
    }
    // 단축키 버튼은 CSS가 작은 화면에서 숨긴다(jsdom은 CSS를 읽지 않는다)
    expect(order.filter((n) => n !== '단축키').map((n) => n?.replace(/ \(.*\)$/, ''))).toEqual([
      '연결하는 중…',
      '새 소식',
      '건의',
      '손가락으로 화면 옮기기',
      '화면 고정',
      '화면 돌리기',
    ])
    expect(screen.queryByRole('group', { name: '확대·축소' })).not.toBeInTheDocument()
  })

  test('화면 고정 중에는 핀치가 막히므로 「돌리기·배율」이 배율까지 펼치고, 풀면 숨긴다(#425·#428)', async () => {
    renderNote()
    const area = document.querySelector<HTMLElement>('.bottom-area')!
    const lock = within(area).getByRole('button', { name: /^화면 고정/ })
    await userEvent.click(lock)
    expect(screen.queryByRole('group', { name: '확대·축소' })).not.toBeInTheDocument()
    await userEvent.click(within(area).getByRole('button', { name: /^화면 돌리기·배율/ }))
    expect(within(area).getByRole('group', { name: '확대·축소' })).toBeInTheDocument()
    await userEvent.click(lock)
    expect(screen.queryByRole('group', { name: '확대·축소' })).not.toBeInTheDocument()
    expect(within(area).getByRole('button', { name: '화면 돌리기' })).toBeInTheDocument()
  })

  test('연결 점을 누르면 상태 문구를 알림으로 보이고, 바뀐 상태는 읽어 준다', async () => {
    renderNote()
    act(() => {
      latest().emit('status', [{ status: 'connected' }])
      latest().emit('sync', [true])
    })
    const area = document.querySelector<HTMLElement>('.bottom-area')!
    const dot = within(area).getByRole('button', { name: '실시간 연결됨 · 자동 저장' })
    expect(within(area.querySelector<HTMLElement>('.connection-status')!).getByRole('status')).toHaveTextContent('실시간 연결됨 · 자동 저장')
    await userEvent.click(dot)
    expect(screen.getAllByText('실시간 연결됨 · 자동 저장').some((el) => !area.contains(el))).toBe(true)
  })
})

describe('남은 빈 글 상자 정리', () => {
  beforeEach(() => {
    localStorage.clear()
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
    vi.useFakeTimers()
  })
  afterEach(() => void vi.useRealTimers())

  const sync = (synced: boolean) => act(() => latest().emit('sync', [synced]))
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const boxIds = () => readTextBoxes(latest().awareness.doc as Y.Doc).map((b) => b.id)
  const leftover = (id: string) =>
    act(() => addTextBox(latest().awareness.doc as Y.Doc, { id, x: 0, y: 320, width: 200, color: '#000', font: 'gothic', fontSize: 18, author: NOTE.me.nickname }))

  /** 글씨 도구로 지면을 눌러 빈 상자를 만들고 초점을 둔다. 새 상자의 id를 돌려준다. */
  async function writeEmptyBox() {
    const before = boxIds()
    fireEvent.click(screen.getByRole('button', { name: '글씨' }))
    const frame = document.querySelector('.page-frame') as HTMLElement
    const at = { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 100, button: 0 }
    fireEvent.pointerDown(frame, { ...at, buttons: 1 })
    fireEvent.pointerUp(frame, at)
    await wait(100)
    expect(document.activeElement).toHaveAttribute('aria-label', '글 상자')
    return boxIds().filter((id) => !before.includes(id))[0]
  }

  test('들어와 동기화가 끝나면 지난번에 비워 둔 내 빈 상자를 지운다', async () => {
    renderNote()
    leftover('old')
    sync(true)
    await wait(1_600)
    expect(boxIds()).toEqual([])
  })

  test('들어와 정리하기 전에 만들어 고치고 있는 빈 상자는 남긴다', async () => {
    renderNote()
    leftover('old')
    sync(true)
    const mine = await writeEmptyBox()
    await wait(1_600)
    expect(boxIds()).toEqual([mine])
  })

  test('빈 상자를 고치는 중에 끊겼다 이어져도 상자가 남는다', async () => {
    renderNote()
    sync(true)
    await wait(1_600)
    const mine = await writeEmptyBox()
    sync(false)
    sync(true)
    await wait(1_600)
    expect(boxIds()).toEqual([mine])
    expect(document.activeElement).toHaveAttribute('aria-label', '글 상자')
  })

  test('들어와 정리하기 전에 끊기면 다시 이어졌을 때 정리한다', async () => {
    renderNote()
    leftover('old')
    sync(true)
    await wait(500)
    sync(false)
    sync(true)
    await wait(1_600)
    expect(boxIds()).toEqual([])
  })
})

describe('글씨 도구와 두 손가락(#365)', () => {
  beforeEach(() => {
    localStorage.clear()
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
    vi.useFakeTimers()
  })
  afterEach(() => void vi.useRealTimers())

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const boxIds = () => readTextBoxes(latest().awareness.doc as Y.Doc).map((b) => b.id)
  const frame = () => document.querySelector('.page-frame') as HTMLElement
  const finger = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', id: number, x: number) =>
    fireEvent[type](frame(), { pointerId: id, pointerType: 'touch', clientX: x, clientY: 100, button: 0, buttons: type === 'pointerUp' ? 0 : 1 })

  function openWithText() {
    renderNote()
    act(() => latest().emit('sync', [true]))
    fireEvent.click(screen.getByRole('button', { name: '글씨' }))
  }

  /** 첫 손가락을 누르고 gap ms 뒤 둘째 손가락으로 벌려 확대한 뒤 둘 다 뗀다 */
  async function pinchAfter(gap: number) {
    finger('pointerDown', 1, 120)
    await wait(gap)
    finger('pointerDown', 2, 200)
    finger('pointerMove', 1, 100)
    finger('pointerMove', 2, 240)
    finger('pointerUp', 1, 100)
    finger('pointerUp', 2, 240)
    await wait(100)
  }

  test('손가락 하나로 톡 치면 상자를 만들고 그 상자에 초점을 둔다', async () => {
    openWithText()
    finger('pointerDown', 1, 120)
    finger('pointerUp', 1, 120)
    await wait(100)
    expect(boxIds()).toHaveLength(1)
    expect(document.activeElement).toHaveAttribute('aria-label', '글 상자')
  })

  test.each([0, 50, 200])('첫 손가락 뒤 %ims에 둘째 손가락이 닿아 확대하면 상자를 만들지 않는다', async (gap) => {
    openWithText()
    await pinchAfter(gap)
    expect(boxIds()).toEqual([])
    expect(document.activeElement).not.toHaveClass('keyboard-proxy')
    // 지난번에 남긴 빈 상자를 지우는 정리(들어온 뒤 1.5초)까지 지나도 그대로 없다
    await wait(1_600)
    expect(boxIds()).toEqual([])
  })

  test('상자를 만들어 둔 채 확대한 뒤 편집을 마치면 빈 상자는 남지 않는다', async () => {
    openWithText()
    finger('pointerDown', 1, 120)
    finger('pointerUp', 1, 120)
    await wait(100)
    expect(boxIds()).toHaveLength(1)
    await pinchAfter(50)
    // 다른 도구를 눌러 편집을 마친다
    act(() => screen.getByRole('button', { name: '지우개' }).focus())
    await wait(10)
    expect(boxIds()).toEqual([])
    await wait(1_600)
    expect(boxIds()).toEqual([])
  })
})

describe('손가락·화면 고정', () => {
  beforeEach(() => {
    localStorage.clear()
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
  })
  const frame = () => document.querySelector('.page-frame') as HTMLElement
  const touch = (type: 'pointerDown' | 'pointerUp', id: number, x: number) =>
    fireEvent[type](frame(), { pointerId: id, pointerType: 'touch', clientX: x, clientY: 100, button: 0, buttons: 1 })

  test('두 손가락 탭은 되돌리기, 세 손가락 탭은 다시하기', async () => {
    renderNote()
    act(() => latest().emit('sync', [true]))
    const strokes = () => latest().awareness.doc.getMap('strokes').size
    fireEvent.pointerDown(frame(), { pointerId: 9, pointerType: 'mouse', clientX: 50, clientY: 50, button: 0, buttons: 1 })
    fireEvent.pointerMove(frame(), { pointerId: 9, pointerType: 'mouse', clientX: 90, clientY: 90, buttons: 1 })
    fireEvent.pointerUp(frame(), { pointerId: 9, pointerType: 'mouse', clientX: 90, clientY: 90 })
    expect(strokes()).toBe(1)

    touch('pointerDown', 1, 100)
    touch('pointerDown', 2, 200)
    touch('pointerUp', 1, 100)
    touch('pointerUp', 2, 200)
    expect(strokes()).toBe(0)

    touch('pointerDown', 1, 100)
    touch('pointerDown', 2, 200)
    touch('pointerDown', 3, 300)
    touch('pointerUp', 1, 100)
    touch('pointerUp', 2, 200)
    touch('pointerUp', 3, 300)
    expect(strokes()).toBe(1)
  })

  test('글씨 도구로 손가락 탭하면 그 탭 처리 중에 입력 칸에 포커스가 가 휴대폰 키보드가 뜬다(앱 안 브라우저)', async () => {
    renderNote()
    act(() => latest().emit('sync', [true]))
    await userEvent.click(screen.getByRole('button', { name: '글씨' }))
    // 앱 안 브라우저(WKWebView 등)는 터치 이벤트 처리 중에 받은 포커스에만 키보드를 띄운다.
    let focusedDuringTap: Element | null = null
    const record = () => (focusedDuringTap = document.activeElement)
    window.addEventListener('pointerdown', record)
    touch('pointerDown', 1, 120)
    window.removeEventListener('pointerdown', record)
    touch('pointerUp', 1, 120)
    expect(focusedDuringTap).toBeInstanceOf(HTMLInputElement)
    // 편집기가 그려지면 포커스는 글 상자로 넘어간다.
    await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', '글 상자'))
  })

  test('화면 고정·손 버튼은 누르면 켜지고 알리며, 이 브라우저에 기억한다', async () => {
    renderNote()
    const lock = screen.getByRole('button', { name: '화면 고정' })
    expect(lock).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(lock)
    expect(lock).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/화면을 고정했어요/)).toBeInTheDocument()
    expect(document.querySelector<HTMLElement>('.page-viewport')!.style.overflow).toBe('hidden')

    const hand = screen.getByRole('button', { name: '손가락으로 화면 옮기기' })
    await userEvent.click(hand)
    expect(hand).toHaveAttribute('aria-pressed', 'true')
    expect(JSON.parse(localStorage.getItem('daypage:tool-prefs')!)).toMatchObject({ viewLock: true, penOnly: 'on' })
  })
})

test('건의를 보내면 지금 도구·펜 전용 모드 같은 화면 상태가 함께 간다(설정 실수를 가려내려고)', async () => {
  localStorage.clear()
  const fetchMock = vi.fn(async () => new Response('{"id":1}', { status: 201 }))
  vi.stubGlobal('fetch', fetchMock)
  renderNote()
  act(() => latest().emit('sync', [true]))
  await userEvent.click(screen.getByRole('button', { name: '글씨' }))
  await userEvent.click(screen.getByRole('button', { name: '손가락으로 화면 옮기기' }))
  await userEvent.click(screen.getByRole('button', { name: '건의' }))
  await userEvent.type(screen.getByRole('textbox', { name: '건의 내용' }), '입력창이 안 떠요')
  await userEvent.click(screen.getByRole('button', { name: '보내기' }))
  await waitFor(() => expect(screen.getByText(/고마워요/)).toBeInTheDocument())
  const call = fetchMock.mock.calls.find((c) => String((c as unknown[])[0]) === '/api/suggestions') as unknown as [string, RequestInit]
  const { context } = JSON.parse(call[1].body as string)
  expect(context).toMatchObject({ tool: 'text', fingerMoves: true, penOnly: 'on', viewLock: false, synced: true })
})

test('만든 사람에게만 새 페이지 시각 버튼이 보이고, 봉인 예정이 바뀌었다는 알림에 카운트다운이 바뀐다', () => {
  render(
    <MemoryRouter>
      <NotePage initial={{ ...NOTE, isOwner: true }} />
    </MemoryRouter>,
  )
  act(() => latest().emit('sync', [true]))
  expect(screen.getByRole('button', { name: '새 페이지 00:00' })).toBeInTheDocument()
  // 서버 시각 15:00, 봉인 예정 다음 날 00:00 → 약 9시간
  expect(document.querySelector('.countdown')).toHaveTextContent(/새 페이지까지 0[89]:/)
  act(() => latest().receive(104, { type: 'note_page', key: '2026-10-15', dueAt: '2026-10-15T18:00:00+09:00', sealHour: 18 }))
  expect(document.querySelector('.countdown')).toHaveTextContent(/새 페이지까지 0[23]:/)
  expect(screen.getByRole('button', { name: '새 페이지 18:00' })).toBeInTheDocument()
})

const stroke = (doc: Y.Doc) =>
  addStroke(doc, { id: 's1', tool: 'pen', color: '#000000', width: 2, points: [0, 0, 0.5, 10, 10, 0.5], author: '말랑한 고양이', createdAt: 0 })
/** 만들고 아무것도 쓰지 않은 글 상자. 서버는 보관할 때 지운다 */
const blankBox = (doc: Y.Doc) => addTextBox(doc, { id: 't1', x: 0, y: 0, width: 200, color: '#000000', fontSize: 20, author: '말랑한 고양이' })

test.each([
  { name: '그린 장 보관', moved: true, draw: stroke, message: '새 페이지가 열렸어요. 새 페이지 시각을 12:00으로 바꿨어요', history: true },
  { name: '빈 장 보관', moved: true, draw: blankBox, message: '새 페이지가 열렸어요. 새 페이지 시각을 12:00으로 바꿨어요. 빈 페이지라 기록에는 남지 않아요', history: false },
  { name: '보관 없음', moved: false, draw: stroke, message: '새 페이지가 열리는 시각을 12:00으로 바꿨어요. 지금 페이지는 내일 12:00에 보관돼요', history: false },
])('새 페이지 시각을 저장한 알림은 지금 장의 보관 결과를 함께 말한다: $name', async ({ moved, draw, message, history }) => {
  const page = moved ? { ...NOTE.page, key: '2026-10-15-2', seq: 2 } : { ...NOTE.page, dueAt: '2026-10-16T12:00:00+09:00' }
  const patch = vi.fn()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url !== '/api/notes/n1' || init?.method !== 'PATCH') return new Response('{}', { status: 404 })
      patch(init.body)
      return Response.json({ sealHour: 12, page })
    }),
  )
  render(
    <MemoryRouter>
      <NotePage initial={{ ...NOTE, isOwner: true }} />
    </MemoryRouter>,
  )
  act(() => latest().emit('sync', [true]))
  act(() => draw(latest().awareness.doc))
  await userEvent.click(screen.getByRole('button', { name: '새 페이지 00:00' }))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: '새 페이지 시각(정각)' }), '12')
  expect(patch).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: '시각 저장' }))
  expect(await screen.findByText(message)).toHaveAttribute('role', 'status')
  // 기록에 남은 장을 바로 보관했을 때만 주인에게도 그 장으로 가는 단추가 있다(#425)
  expect(screen.queryAllByRole('button', { name: '지난 페이지 보기' })).toHaveLength(history ? 1 : 0)
  // 낭독기가 두 번 읽지 않게, 이 저장을 말하는 live 영역은 하나다
  expect(screen.getAllByRole('status').filter((el) => el.textContent?.includes('바꿨어요'))).toHaveLength(1)
  expect(screen.getByRole('button', { name: '새 페이지 12:00' })).toHaveFocus()
  expect(patch).toHaveBeenCalledExactlyOnceWith('{"sealHour":12}')
})

test('참여자에게는 새 페이지 시각 버튼이 없다', () => {
  renderNote()
  act(() => latest().emit('sync', [true]))
  expect(screen.queryByRole('button', { name: /^새 페이지 d/ })).not.toBeInTheDocument()
})

describe('단축키', () => {
  // 계정 단축키(/api/me/shortcuts). 시험마다 서버가 줄 값과 받은 요청을 둔다.
  let account: unknown
  let saveOk: boolean
  let puts: unknown[]
  beforeEach(() => {
    resetKeymapStore()
    localStorage.clear()
    account = {}
    saveOk = true
    puts = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const json = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
        if (url === '/api/me/shortcuts' && init?.method === 'PUT') {
          puts.push(JSON.parse(init.body as string))
          return saveOk ? json(puts[puts.length - 1]) : json({ detail: 'x' }, 500)
        }
        if (url === '/api/me/shortcuts') return json(account)
        return json({}, 404)
      }),
    )
  })

  test('글자 키로 도구를 바꾸고, 글을 쓰는 중에는 단축키가 쉰다', async () => {
    renderNote()
    await userEvent.keyboard('e')
    expect(screen.getByRole('button', { name: '지우개' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.keyboard('p')
    expect(screen.getByRole('button', { name: /^펜/ })).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(screen.getByRole('button', { name: '건의' }))
    await userEvent.type(screen.getByRole('textbox', { name: '건의 내용' }), 'e')
    expect(screen.getByRole('button', { name: /^펜/ })).toHaveAttribute('aria-pressed', 'true')
  })

  test('단축키 창에서 키를 바꾸면 새 키로 동작하고, 다른 동작이 쓰던 키는 옮겨 왔다고 알린다', async () => {
    renderNote()
    await userEvent.keyboard('{Shift>}[Slash]{/Shift}')
    expect(screen.getByRole('dialog', { name: '단축키' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: '지우개 단축키 바꾸기: E' }))
    expect(screen.getByText('새 키를 누르세요')).toBeInTheDocument()
    await userEvent.keyboard('p')
    expect(screen.getByText('P를 ‘펜’에서 빼서 ‘지우개’에 붙였어요.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '펜 단축키 바꾸기: 없음' })).toBeInTheDocument()
    // 이 브라우저에 기억한다
    expect(JSON.parse(localStorage.getItem('daypage:shortcuts')!)).toEqual({ eraser: ['P'], pen: [] })

    // Esc는 새 키 받기를 그만두기만 하고 창은 닫지 않는다
    await userEvent.click(screen.getByRole('button', { name: '펜 단축키 바꾸기: 없음' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: '단축키' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '단축키' })).not.toBeInTheDocument()

    await userEvent.keyboard('p')
    expect(screen.getByRole('button', { name: '지우개' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.keyboard('e')
    expect(screen.getByRole('button', { name: '지우개' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('도구 막대 풍선 도움말에 지금 단축키가 보인다', async () => {
    setKeymap({ ...DEFAULT_KEYMAP, undo: ['U'], eraser: [] })
    renderNote()
    expect(screen.getByRole('button', { name: '되돌리기' })).toHaveAttribute('title', '되돌리기 (U)')
    expect(screen.getByRole('button', { name: '글씨' })).toHaveAttribute('title', '글씨 (T)')
    expect(screen.getByRole('button', { name: '지우개' })).toHaveAttribute('title', '지우개')
  })

  test('다른 기기에서 바꿔 계정에 저장된 단축키를 노트를 열 때 받아 쓴다', async () => {
    account = { eraser: ['P'], pen: [] }
    renderNote()
    await waitFor(() => expect(screen.getByRole('button', { name: '지우개' })).toHaveAttribute('title', '지우개 (P)'))
    await userEvent.keyboard('p')
    expect(screen.getByRole('button', { name: '지우개' })).toHaveAttribute('aria-pressed', 'true')
    // 이 브라우저에도 사본을 둔다
    expect(JSON.parse(localStorage.getItem('daypage:shortcuts')!)).toEqual({ eraser: ['P'], pen: [] })
  })

  test('바꾼 단축키는 계정에 저장하고, 저장하지 못하면 알린다', async () => {
    renderNote()
    await userEvent.keyboard('{Shift>}[Slash]{/Shift}')
    await userEvent.click(screen.getByRole('button', { name: '집중 모드 단축키 바꾸기: F' }))
    await userEvent.keyboard('g')
    await waitFor(() => expect(puts).toEqual([{ focus: ['G'] }]))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    saveOk = false
    await userEvent.click(screen.getByRole('button', { name: '집중 모드 기본값으로' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('계정에 저장하지 못했어요')
    expect(puts).toEqual([{ focus: ['G'] }, {}])
  })
})

describe('성공한 쓰기 알림', () => {
  function respond(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }

  test('참여자 창에서 노트를 지우면 홈에 지운 노트 이름을 넘긴다', async () => {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (init.method === 'DELETE') return new Response(null, { status: 204 })
      return respond(url.endsWith('/members') ? { members: [], kicked: [] } : {})
    })
    function Home() {
      return <p>{(useLocation().state as ArrivalState)?.notice}</p>
    }
    render(
      <MemoryRouter initialEntries={['/note/n1']}>
        <Routes>
          <Route path="/note/n1" element={<NotePage initial={{ ...NOTE, isOwner: true }} />} />
          <Route path="/" element={<Home />} />
        </Routes>
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: /^참여 / }))
    await userEvent.click(screen.getByRole('button', { name: '이 노트 삭제' }))
    expect(screen.getByRole('alertdialog', { name: '노트 지우기 — ‘우리 노트’' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(await screen.findByText('‘우리 노트’ 노트를 지웠어요')).toBeInTheDocument()
  })

  test('참여자가 노트에서 나가면 확인 뒤 홈으로 가고 나간 노트 이름을 넘긴다', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (init.method === 'POST') {
        calls.push(`${init.method} ${url}`)
        return new Response(null, { status: 204 })
      }
      return respond({})
    })
    function Home() {
      return <p>{(useLocation().state as ArrivalState)?.notice}</p>
    }
    render(
      <MemoryRouter initialEntries={['/note/n1']}>
        <Routes>
          <Route path="/note/n1" element={<NotePage initial={NOTE} />} />
          <Route path="/" element={<Home />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: '이 노트 삭제' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /^참여 / }))
    await userEvent.click(screen.getByRole('button', { name: '노트에서 나가기' }))
    // 확인 창: 처음 초점은 「취소」, 아직 보내지 않았다
    expect(screen.getByRole('button', { name: '취소' })).toHaveFocus()
    expect(calls).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: '나가기' }))
    expect(await screen.findByText('‘우리 노트’ 노트에서 나갔어요')).toBeInTheDocument()
    expect(calls).toEqual(['POST /api/notes/n1/leave'])
  })

  test('나가기가 거절되면 노트에 남아 까닭을 알린다', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit = {}) =>
      init.method === 'POST' ? respond({ code: 'owner_cannot_leave', detail: '노트를 만든 사람은 나갈 수 없어요.' }, 400) : respond({}),
    )
    render(
      <MemoryRouter>
        <NotePage initial={NOTE} />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: /^참여 / }))
    await userEvent.click(screen.getByRole('button', { name: '노트에서 나가기' }))
    await userEvent.click(screen.getByRole('button', { name: '나가기' }))
    expect(await screen.findByText('노트를 만든 사람은 나갈 수 없어요.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '나가기' })).not.toBeInTheDocument()
  })

  test('연결이 끊겨 나가기 요청이 닿지 못하면 다시 연결되면 누르라고 알린다(#415-9)', async () => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit = {}) => {
      if (init.method === 'POST') throw new TypeError('Failed to fetch')
      return respond({})
    })
    render(
      <MemoryRouter>
        <NotePage initial={NOTE} />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: /^참여 / }))
    await userEvent.click(screen.getByRole('button', { name: '노트에서 나가기' }))
    await userEvent.click(screen.getByRole('button', { name: '나가기' }))
    expect(await screen.findByText('연결이 끊겨 나가지 못했어요. 다시 연결되면 눌러 주세요')).toBeInTheDocument()
  })

  test('주인에게는 나가기가 없고 삭제만 있다', async () => {
    vi.stubGlobal('fetch', async () => respond({ members: [], kicked: [] }))
    render(
      <MemoryRouter>
        <NotePage initial={{ ...NOTE, isOwner: true }} />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: /^참여 / }))
    expect(screen.queryByRole('button', { name: '노트에서 나가기' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '이 노트 삭제' })).toBeInTheDocument()
  })

  test.each([
    ['성공', 200, '노트 이름을 바꿨어요: 새 이름'],
    ['실패', 500, '서버에 문제가 생겨 하지 못했어요. 잠시 뒤 다시 해 주세요.'],
  ])('이름 바꾸기 %s를 알린다', async (_, status, text) => {
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit = {}) =>
      init.method === 'PATCH' ? respond({ name: '새 이름' }, status) : respond({}),
    )
    render(
      <MemoryRouter>
        <NotePage initial={{ ...NOTE, isOwner: true }} />
      </MemoryRouter>,
    )
    await userEvent.click(screen.getByRole('button', { name: '노트 이름 바꾸기: 우리 노트' }))
    const input = screen.getByRole('textbox', { name: '노트 이름' })
    await userEvent.clear(input)
    await userEvent.type(input, '새 이름{Enter}')
    expect(await screen.findByText(text)).toHaveAttribute('role', 'status')
  })
})

// 새 장으로 바뀌면 빈 종이만 남지 않게 알린다(#208)
describe('새 페이지 알림', () => {
  const NOTICE = '새 페이지가 열렸어요'
  const SAVED = '새 페이지가 열렸어요. 새 페이지 시각을 02:00으로 바꿨어요. 빈 페이지라 기록에는 남지 않아요'
  const NEXT: NoteDetail = {
    ...NOTE,
    page: { key: '2026-10-15-2', date: '2026-10-15', seq: 2, openedAt: '2026-10-15T15:00:00+09:00', dueAt: '2026-10-16T02:00:00+09:00' },
  }
  const roll = () => act(() => latest().receive(100, { type: 'page_rolled', key: NEXT.page.key }))
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  const statuses = () => screen.queryAllByRole('status').map((el) => el.textContent ?? '')
  const heard = (text: string) => statuses().filter((t) => t.includes(text))

  beforeEach(() => sessionStorage.clear())

  const connect = () =>
    act(() => {
      latest().emit('status', [{ status: 'connected' }])
      latest().emit('sync', [true])
    })
  const pill = () => document.querySelector('.connection-pill .pill-long')?.textContent
  const LIVE = '실시간 연결됨 · 자동 저장'
  const DOWN = '연결이 끊겼어요 · 다시 연결하는 중…'
  /** y-websocket이 닫을 때의 순서 */
  const drop = (code: number, p = latest()) =>
    act(() => {
      p.emit('connection-close', [{ code }])
      p.emit('sync', [false])
      p.emit('status', [{ status: 'disconnected' }])
    })

  // #443-16 한 번 연결됐던 뒤에는 새로 붙는 연결도 「연결 중」(3초 점)으로 돌아가지 않는다
  test('새 연결을 만들어 다시 붙는 동안에도 「다시 연결하는 중」이 그대로다', async () => {
    renderNote()
    connect()
    const before = latest()
    drop(1006)
    await act(async () => void window.dispatchEvent(new Event('online')))
    await waitFor(() => expect(latest()).not.toBe(before))
    expect(pill()).toBe(DOWN)
    act(() => latest().emit('status', [{ status: 'connecting' }]))
    expect(pill()).toBe(DOWN)
  })

  test('page_rolled로 장이 바뀌면 live 영역에는 새 페이지 알림 하나만 나간다(#212)', async () => {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? { ...NEXT, sealHour: 2 } : {}))
    renderNote()
    connect()
    const said: string[] = []
    const last = new Map<Element, string>()
    const regions = () => document.querySelectorAll('[role="status"], [aria-live]')
    regions().forEach((el) => last.set(el, el.textContent ?? ''))
    const watcher = new MutationObserver(() => {
      for (const el of regions()) {
        const text = el.textContent ?? ''
        if (text !== (last.get(el) ?? '') && text) said.push(text)
        last.set(el, text)
      }
    })
    watcher.observe(document.body, { subtree: true, childList: true, characterData: true })
    const before = latest()
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    drop(4409, before)
    await waitFor(() => expect(latest()).not.toBe(before))
    await act(async () => latest().emit('status', [{ status: 'connecting' }]))
    await act(async () => latest().emit('status', [{ status: 'connected' }]))
    await act(async () => latest().emit('sync', [true]))
    await waitFor(() => expect(said).toEqual([`${NOTICE}. 만든 사람이 새 페이지 시각을 바꿨어요`]))
    expect(pill()).toBe(LIVE)
    expect(screen.queryByRole('button', { name: '기록 보기' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: '기록' })).toHaveAttribute('href', '/note/n1/history')
    watcher.disconnect()
    // 새 장에서 진짜로 끊기면 지금처럼 알린다
    drop(1006)
    expect(pill()).toBe(DOWN)
  })

  test.each([
    ['새 장에 붙다가 끊김', () => drop(1006), DOWN],
    ['네트워크 끊김', () => act(() => void window.dispatchEvent(new Event('offline'))), '오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요'],
  ])('교체 중의 진짜 실패는 숨기지 않는다: %s', async (_, fail, text) => {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
    renderNote()
    connect()
    const before = latest()
    roll()
    drop(4409, before)
    expect(pill()).toBe(LIVE)
    await waitFor(() => expect(latest()).not.toBe(before))
    fail()
    expect(pill()).toBe(text)
  })

  test.each([
    ['서버의 장이 그대로', async () => json(NOTE)],
    ['새 장을 읽지 못함', async () => Promise.reject(new TypeError('offline'))],
  ])('닫힌 뒤 새 장을 얻지 못하면 끊김을 보인다: %s', async (_, read) => {
    vi.stubGlobal('fetch', (url: string) => (isNoteRead(url) ? read() : Promise.resolve(json({}))))
    renderNote()
    connect()
    drop(4409)
    await waitFor(() => expect(pill()).toBe(DOWN))
  })

  test('장 교체 뒤 다시 읽기는 참여하지 않는 조회이고, 그 사이 나갔으면 나감 화면을 보인다(#404)', async () => {
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url)
      return isNoteRead(url)
        ? new Response(JSON.stringify({ code: 'not_member', message: '이 노트에서 나갔어요.' }), { status: 403, headers: { 'Content-Type': 'application/json' } })
        : json({})
    })
    renderNote()
    connect()
    drop(4409)
    expect(await screen.findByText('노트에서 나갔어요')).toBeTruthy()
    expect(urls).toContain('/api/notes/n1?join=false')
    expect(urls).not.toContain('/api/notes/n1')
  })

  test('장이 바뀌는 순간 서버가 버린 편집이 있으면 새 페이지 알림에 함께 말한다(#268)', async () => {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
    renderNote()
    connect()
    const before = latest()
    await act(async () => before.receive(106, { type: 'edits_lost', count: 2 }))
    expect(heard(LOST)).toHaveLength(1)
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    drop(4409, before)
    await waitFor(() => expect(heard(`${NOTICE}. ${LOST}`)).toHaveLength(1))
  })

  const PHOTO = { id: 'ph1', x: 100, y: 100, width: 200, height: 150, src: 'a.jpg', author: '말랑한 고양이', createdAt: 1 }

  /** 옛 장에 무언가 쓴 뒤 장을 넘긴다 */
  async function rollWritten() {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
    renderNote()
    connect()
    const before = latest()
    act(() => void addPhoto(before.doc, PHOTO, { local: true }))
    return before
  }
  const notice = () => document.querySelector('.toast')

  test('새 페이지 알림은 다음 입력 전까지, 그 뒤로도 10초는 남는다(#280)', async () => {
    vi.useFakeTimers()
    try {
      const before = await rollWritten()
      await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(notice()).toHaveTextContent(NOTICE)
      fireEvent.pointerDown(document.body)
      await act(() => vi.advanceTimersByTimeAsync(9_900))
      expect(notice()).toHaveTextContent(NOTICE)
      await act(() => vi.advanceTimersByTimeAsync(200))
      expect(notice()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  test('「지난 페이지 보기」는 기록의 그 장을 연다(#280)', async () => {
    const before = await rollWritten()
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await userEvent.click(await screen.findByRole('button', { name: '지난 페이지 보기' }))
    expect(screen.getByTestId('where')).toHaveTextContent(`/note/n1/history/${NOTE.page.key}`)
  })

  // #460 알림 단추도 링크처럼 떠나기 가드를 거친다
  describe('「지난 페이지 보기」와 떠나기 가드(#460)', () => {
    const HISTORY = `/note/n1/history/${NOTE.page.key}`
    const rolledThenWrite = async (unsent: boolean) => {
      const before = await rollWritten()
      await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
      const button = await screen.findByRole('button', { name: '지난 페이지 보기' })
      connect()
      if (unsent) {
        act(() => void window.dispatchEvent(new Event('offline')))
        act(() => void stroke(latest().doc))
      }
      return button
    }
    const asking = () => screen.queryByRole('alertdialog', { name: '저장을 확인하지 못한 변경이 있어요' })

    test('보내지 못한 변경이 있으면 떠나기 창이 뜨고, 머무르기는 주소를 그대로 둔다', async () => {
      await userEvent.click(await rolledThenWrite(true))
      expect(asking()).toBeInTheDocument()
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
      await userEvent.click(screen.getByRole('button', { name: '머무르기' }))
      expect(asking()).not.toBeInTheDocument()
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    })

    test('떠나기는 기록의 그 장으로 가고 떠난 뒤 알릴 표시를 남긴다', async () => {
      await userEvent.click(await rolledThenWrite(true))
      await userEvent.click(screen.getByRole('button', { name: '떠나기' }))
      await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(HISTORY))
      expect(JSON.parse(sessionStorage.getItem('daypage:leftUnsent:n1')!)).toEqual({ pageKey: NEXT.page.key })
    })

    // #463 장 넘김 직후 새 장 연결이 맞춰지기 전(switching)에 끊긴 채 그려도 센다
    test('새 장 연결을 맞추기 전에 그린 획도 떠나기 창·beforeunload·떠난 뒤 알림 표시에 든다', async () => {
      const before = await rollWritten()
      connect()
      await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
      const button = await screen.findByRole('button', { name: '지난 페이지 보기' })
      const next = latest()
      expect(next).not.toBe(before)
      // 새 장 연결은 아직 맞춰지지 않았다(switching): 그 사이 새 장 문서에 그린다
      act(() => void stroke(next.doc))
      const unload = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(unload)
      expect(unload.defaultPrevented).toBe(true)
      act(() => void window.dispatchEvent(new Event('pagehide')))
      expect(JSON.parse(sessionStorage.getItem('daypage:leftUnsent:n1')!)).toEqual({ pageKey: NEXT.page.key })
      sessionStorage.clear()
      await userEvent.click(button)
      expect(asking()).toBeInTheDocument()
      expect(screen.getByTestId('where')).toHaveTextContent(/^\/$/)
    })

    test('보내지 못한 변경이 없으면 창 없이 기록의 그 장으로 간다', async () => {
      await userEvent.click(await rolledThenWrite(false))
      expect(asking()).not.toBeInTheDocument()
      expect(screen.getByTestId('where')).toHaveTextContent(HISTORY)
    })
  })

  test('늦게 온 버린 수는 새 페이지 알림을 덮지 않고 붙는다(#280)', async () => {
    const before = await rollWritten()
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await screen.findByRole('button', { name: '지난 페이지 보기' })
    await act(async () => before.receive(106, { type: 'edits_lost', count: 1 }))
    expect(notice()).toHaveTextContent(`${NOTICE}. ${LOST}`)
    expect(screen.getByRole('button', { name: '지난 페이지 보기' })).toBeInTheDocument()
  })

  test('빈 장이 넘어가면 볼 지난 페이지가 없어 단추를 두지 않고, 만든 사람이 시각을 바꿨으면 까닭을 말한다(#280)', async () => {
    const next = { ...NEXT, sealHour: 2 }
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? next : {}))
    renderNote()
    connect()
    await act(async () => latest().receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await waitFor(() => expect(notice()?.textContent).toBe(`${NOTICE}. 만든 사람이 새 페이지 시각을 바꿨어요`))
  })

  test.each(['옮기기', '크기 조절'])('사진 %s 손잡이를 놓기 전에 장이 바뀌면 저장되지 않은 것으로 센다(#280)', async (kind) => {
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
    const before = await rollWritten()
    fireEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
    const grip = await screen.findByRole('button', { name: `사진 1 ${kind}` })
    const at = { pointerId: 1, pointerType: 'mouse', button: 0 }
    fireEvent.pointerDown(grip, { ...at, clientX: 100, clientY: 100, buttons: 1 })
    fireEvent.pointerMove(grip, { ...at, clientX: 180, clientY: 160, buttons: 1 })
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await waitFor(() => expect(notice()).toHaveTextContent(`${NOTICE}. ${LOST}`))
  })

  test.each([
    ['separator', '글 상자 폭 조절'],
    ['button', '글 상자 옮기기·서식 (끌어서 옮기기, 눌러서 서식)'],
  ])('글 상자 손잡이(%s %s)를 놓기 전에 장이 바뀌면 저장되지 않은 것으로 센다(#280)', async (role, name) => {
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
    const before = await rollWritten()
    act(() => void addTextBox(before.doc, { id: 't1', x: 100, y: 400, width: 200, color: '#000000', font: 'hand', fontSize: 20, author: '말랑한 고양이' }, { local: true }))
    fireEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
    const handle = await screen.findByRole(role, { name })
    // jsdom은 배치가 없어 손잡이가 0×0이다: 그대로면 누른 점이 넓힌 영역이 되어 마우스 누름이 지면으로 간다(#383, #389).
    // 보이는 손잡이 몸을 누른 것으로 사각형을 준다
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 90, y: 90, width: 20, height: 20 }))
    const at = { pointerId: 1, pointerType: 'mouse', button: 0 }
    fireEvent.pointerDown(handle, { ...at, clientX: 100, clientY: 100, buttons: 1 })
    fireEvent.pointerMove(handle, { ...at, clientX: 180, clientY: 100, buttons: 1 })
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await waitFor(() => expect(notice()).toHaveTextContent(`${NOTICE}. ${LOST}`))
  })

  test('잡기만 하고 움직이지 않았으면 세지 않는다(#280)', async () => {
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
    const before = await rollWritten()
    fireEvent.click(screen.getByRole('button', { name: /^선택·이동/ }))
    const grip = await screen.findByRole('button', { name: '사진 1 옮기기' })
    fireEvent.pointerDown(grip, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 100, clientY: 100, buttons: 1 })
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await screen.findByRole('button', { name: '지난 페이지 보기' })
    expect(notice()).not.toHaveTextContent(LOST)
  })

  // 교체 알림 뒤에도 옛 연결을 서버가 닫을 때까지 두어 늦게 온 「저장 안 됨」을 받는다(#278, rollover.ts)
  test('화면이 새 장으로 바뀐 뒤 옛 연결로 온 버린 수도 알리고, 서버가 닫으면 그때 옛 연결을 닫는다(#278)', async () => {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
    renderNote()
    connect()
    const before = latest()
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await waitFor(() => expect(latest()).not.toBe(before))
    expect(before.destroyed).toBe(false)

    await act(async () => before.receive(106, { type: 'edits_lost', count: 1 }))
    expect(heard(LOST)).toHaveLength(1)
    drop(4409, before)
    expect(before.destroyed).toBe(true)
    expect(pill()).toBe(LIVE)
  })

  test('옛 연결이 닫힌 뒤 옛 문서에 놓은 편집은 그 사람에게 저장 안 됨으로 알린다(#278)', async () => {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
    renderNote()
    connect()
    const before = latest()
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await waitFor(() => expect(latest()).not.toBe(before))
    drop(4409, before)
    // 새 장 문서의 편집은 세지 않는다
    act(() => latest().doc.getMap('scratch').set('fresh', 1))
    expect(heard(LOST)).toHaveLength(0)
    // 끌던 사진을 늦게 놓았다: 옛 문서에 쓴다
    act(() => before.doc.getMap('scratch').set('late', 1))
    await waitFor(() => expect(heard(LOST)).toHaveLength(1))
  })

  // #312 끊긴 채 고친 것이 봉인을 넘기면, 다시 연결된 길이 어떻든 지난 페이지에 들어가지 않았다고 한 번 알린다
  describe('끊긴 동안 고친 것이 봉인을 넘김(#312)', () => {
    const BOX = { id: 't1', x: 100, y: 400, width: 200, color: '#000000', font: 'hand' as const, fontSize: 20, author: '말랑한 고양이' }
    /** 글 상자 하나를 둔 채 맞춰진 연결에서 브라우저가 오프라인이 되고, 그 상자의 서식을 두 번 바꾼다 */
    async function offlineFormat() {
      vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
      renderNote()
      connect()
      const before = latest()
      act(() => void addTextBox(before.doc, BOX))
      act(() => void window.dispatchEvent(new Event('offline')))
      act(() => void updateTextBox(before.doc, 't1', { color: '#A16207' }))
      act(() => void updateTextBox(before.doc, 't1', { fontSize: 30 }))
      return before
    }
    const online = () => act(() => void window.dispatchEvent(new Event('online')))
    const lostSaid = () => statuses().filter((t) => t.includes(LOST))

    test('online이 먼저 새 연결을 만들어도 살아 있던 옛 연결이 받은 100·106으로 센다', async () => {
      const before = await offlineFormat()
      online()
      const fresh = latest()
      expect(fresh).not.toBe(before)
      expect(before.destroyed).toBe(false)
      await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
      await act(async () => before.receive(106, { type: 'edits_lost', count: 1 }))
      drop(4409, fresh)
      await waitFor(() => expect(heard(`${NOTICE}. ${LOST}`)).toHaveLength(1))
      drop(4409, before)
      expect(before.destroyed).toBe(true)
      // 거절된 새 연결이 같은 편집을 또 세지 않는다
      expect(heard(LOST)).toHaveLength(1)
    })

    test('옛 연결이 말없이 닫혀 있고 새 연결이 맞추기 전에 4409로 거절되면 클라이언트가 센다', async () => {
      const before = await offlineFormat()
      before.wsconnected = false
      drop(1006, before)
      online()
      const fresh = latest()
      expect(fresh).not.toBe(before)
      drop(4409, fresh)
      await waitFor(() => expect(heard(LOST)).toHaveLength(1))
    })

    test('y-websocket이 먼저 다시 붙어 4409로 거절돼도 센다', async () => {
      const before = await offlineFormat()
      before.wsconnected = false
      drop(1006, before)
      act(() => before.emit('status', [{ status: 'connecting' }]))
      drop(4409, before)
      await waitFor(() => expect(heard(LOST)).toHaveLength(1))
    })

    test('다시 맞춘 뒤 장이 넘어가면 그 편집은 서버가 맡아 클라이언트는 세지 않는다', async () => {
      const before = await offlineFormat()
      online()
      const fresh = latest()
      act(() => {
        fresh.emit('status', [{ status: 'connected' }])
        fresh.emit('sync', [true])
      })
      expect(before.destroyed).toBe(true)
      await act(async () => fresh.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
      await waitFor(() => expect(heard(NOTICE)).toHaveLength(1))
      drop(4409, fresh)
      expect(lostSaid()).toEqual([])
    })
  })

  // 장이 바뀌면 편집 칸이 사라져 초점이 body로 간다. 이어 친 글자가 단축키가 되면 안 된다(#272)
  test.each([
    ['포인터 입력', () => fireEvent.pointerDown(document.body)],
    ['Tab', () => fireEvent.keyDown(document.body, { key: 'Tab', code: 'Tab' })],
  ])('글 상자에 쓰던 중 장이 바뀌면 %s 전까지 글자 단축키를 받지 않는다(#272)', async (_, release) => {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
    renderNote()
    connect()
    fireEvent.click(screen.getByRole('button', { name: '글씨' }))
    const frame = document.querySelector('.page-frame') as HTMLElement
    const at = { pointerId: 1, pointerType: 'mouse', clientX: 120, clientY: 100, button: 0 }
    fireEvent.pointerDown(frame, { ...at, buttons: 1 })
    fireEvent.pointerUp(frame, at)
    await waitFor(() => expect(document.activeElement).toHaveAttribute('aria-label', '글 상자'))

    const before = latest()
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await waitFor(() => expect(latest()).not.toBe(before))
    await waitFor(() => expect(screen.queryByRole('textbox', { name: '글 상자' })).not.toBeInTheDocument())

    const press = (code: string, shiftKey = false) => fireEvent.keyDown(document.body, { code, shiftKey })
    const pressed = (name: string | RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed')
    press('KeyM')
    press('KeyR')
    press('KeyR', true)
    press('KeyS')
    press('KeyV')
    press('KeyF')
    expect(pressed('좌우 뒤집기')).toBe('false')
    expect(screen.getByRole('group', { name: '화면 돌리기·뒤집기' })).not.toHaveAttribute('data-changed')
    expect(pressed('집중 모드')).toBe('false')
    expect(pressed('글씨')).toBe('true')

    release()
    press('KeyM')
    expect(pressed('좌우 뒤집기')).toBe('true')
  })

  test('보기·배율을 바꾸면 낭독기에 짧게 알린다(#275)', () => {
    renderNote()
    connect()
    const press = (code: string, shiftKey = false) => fireEvent.keyDown(document.body, { code, shiftKey })
    const said = (text: string) => expect(screen.getAllByRole('status').map((n) => n.textContent?.trim())).toContain(text)
    press('KeyR')
    said('시계 방향으로 90도 돌렸어요')
    press('KeyR', true)
    said('반시계 방향으로 90도 돌렸어요')
    press('KeyM')
    said('좌우로 뒤집었어요')
    press('KeyM')
    said('뒤집기를 풀었어요')
    press('Digit0', true)
    said('원위치')
    press('Digit0')
    said('화면에 맞췄어요')
    fireEvent.click(screen.getByRole('button', { name: '확대' }))
    said(screen.getByRole('button', { name: /폭에 맞추기$/ }).textContent!)
  })

  test('글 상자 밖에 있을 때 장이 바뀌면 단축키는 그대로다(#272)', async () => {
    vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
    renderNote()
    connect()
    const before = latest()
    await act(async () => before.receive(100, { type: 'page_rolled', key: NEXT.page.key }))
    await waitFor(() => expect(latest()).not.toBe(before))
    fireEvent.keyDown(document.body, { code: 'KeyM' })
    expect(screen.getByRole('button', { name: '좌우 뒤집기' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('교체가 오래 걸리면 지금 연결 상태를 보인다', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
      renderNote()
      connect()
      await act(async () => latest().receive(100, { type: 'page_rolled', key: NEXT.page.key }))
      expect(pill()).toBe(LIVE)
      await act(() => vi.advanceTimersByTimeAsync(10_000))
      expect(pill()).toBe('연결하는 중…')
    } finally {
      vi.useRealTimers()
    }
  })

  test('저장소를 막은 브라우저에서도 노트가 열린다', () => {
    const blocked = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    try {
      renderNote()
      expect(screen.getByRole('heading', { level: 1, name: NOTE.name })).toBeInTheDocument()
    } finally {
      blocked.mockRestore()
    }
  })

  test('제 시각이 되면 서버 알림이 없어도 알린다', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', async (url: string) => json(isNoteRead(url) ? NEXT : {}))
      render(
        <MemoryRouter>
          <NotePage initial={{ ...NOTE, page: { ...NOTE.page, dueAt: new Date(Date.now() + 1000).toISOString() }, serverNow: new Date().toISOString() }} />
        </MemoryRouter>,
      )
      expect(heard(NOTICE)).toHaveLength(0)
      await act(() => vi.advanceTimersByTimeAsync(5000))
      expect(heard(NOTICE)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  test.each([
    ['새 장 읽기가 저장 응답보다 먼저', true],
    ['저장 응답이 새 장 읽기보다 먼저', false],
  ])('바로 보관한 주인은 새 페이지 알림 하나만 듣는다: %s', async (_, readFirst) => {
    let answerPatch = () => {}
    let answerRead = () => {}
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      if (init.method === 'PATCH')
        return new Promise<Response>((r) => (answerPatch = () => r(json({ sealHour: 2, page: NEXT.page }))))
      if (url === '/api/notes/n1') return new Promise<Response>((r) => (answerRead = () => r(json({ ...NEXT, isOwner: true, sealHour: 2 }))))
      return Promise.resolve(json({}))
    })
    render(
      <MemoryRouter>
        <NotePage initial={{ ...NOTE, isOwner: true }} />
      </MemoryRouter>,
    )
    const everHeard: string[] = []
    const watcher = new MutationObserver(() => everHeard.push(...heard(NOTICE)))
    watcher.observe(document.body, { subtree: true, childList: true, characterData: true })
    connect()
    await userEvent.click(screen.getByRole('button', { name: /^새 페이지 \d/ }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: '새 페이지 시각(정각)' }), '2')
    await userEvent.click(screen.getByRole('button', { name: '시각 저장' }))
    const before = latest()
    roll() // 서버는 저장 요청을 처리하는 동안 보낸다
    for (const answer of readFirst ? [() => answerRead(), () => answerPatch()] : [() => answerPatch(), () => answerRead()]) {
      await act(async () => answer())
    }
    await waitFor(() => expect(latest()).not.toBe(before))
    expect(heard(SAVED)).toHaveLength(1)
    // 만든 사람 아닌 이에게 하는 말은 한 번도 나가지 않는다
    expect(everHeard.filter((t) => t !== SAVED)).toEqual([])
    watcher.disconnect()
  })

  test('새 버전 때문에 새로고침해도 다시 연 화면에서 알린다', async () => {
    sessionStorage.setItem('daypage:rolledFrom:n1', NOTE.page.key)
    render(
      <MemoryRouter>
        <NotePage initial={NEXT} />
      </MemoryRouter>,
    )
    await waitFor(() => expect(heard(NOTICE)).toHaveLength(1))
    expect(sessionStorage.getItem('daypage:rolledFrom:n1')).toBeNull()
  })

  test('같은 장으로 다시 열면 알리지 않는다', () => {
    sessionStorage.setItem('daypage:rolledFrom:n1', NOTE.page.key)
    renderNote()
    expect(heard(NOTICE)).toHaveLength(0)
  })
})

// #250 끊긴 채 그린 것이 있으면 탭을 떠나기 전에 묻는다. 막힘 화면에서는 묻지 않는다.
describe('떠나기 전 확인', () => {
  const leaving = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }
  const live = () =>
    act(() => {
      latest().emit('status', [{ status: 'connected' }])
      latest().emit('sync', [true])
    })
  const offline = () => act(() => void window.dispatchEvent(new Event('offline')))
  const draw = () => act(() => void stroke(latest().doc))
  /** 그리고 서버가 받았다고 답할 때까지(#258) */
  const drawAndConfirm = () => {
    vi.useFakeTimers()
    draw()
    act(() => void vi.advanceTimersByTime(CHECK_AFTER_MS))
    act(() => latest().answerChecks())
    vi.useRealTimers()
  }

  beforeEach(() => vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 })))
  afterEach(() => void vi.useRealTimers())

  test('오프라인에서 그리면 묻고, 다시 맞추면 묻지 않는다', () => {
    vi.useFakeTimers()
    renderNote()
    live()
    draw()
    // #258 서버가 받았다고 답하기 전에는 온라인에서 그린 것도 남은 것이다
    expect(leaving()).toBe(true)
    act(() => void vi.advanceTimersByTime(CHECK_AFTER_MS))
    act(() => latest().answerChecks())
    expect(leaving()).toBe(false)
    vi.useRealTimers()
    offline()
    draw()
    expect(leaving()).toBe(true)
    live()
    expect(leaving()).toBe(false)
  })

  // #452 끊긴 동안 쓴 것이 있었을 때만, 다시 맞춰지면 한 번 알린다
  test('끊긴 동안 쓴 것이 다시 맞춰지면 저장했다고 알린다', () => {
    const saved = () => screen.queryAllByText('끊긴 동안 쓴 것을 저장했어요')
    renderNote()
    live()
    offline()
    live()
    expect(saved()).toHaveLength(0)
    offline()
    draw()
    expect(saved()).toHaveLength(0)
    live()
    expect(saved().length).toBeGreaterThan(0)
  })

  // #258 소켓이 말없이 죽으면(오프라인 사건 없이) 곧 새로 붙고, 그동안 그린 것은 남는다
  test('맞춘 연결에서 한동안 아무것도 받지 못하면 새로 붙고, 그 사이 그린 것을 묻는다', () => {
    vi.useFakeTimers()
    renderNote()
    live()
    const dead = latest()
    dead.synced = true
    dead.wsLastMessageReceived = Date.now()
    draw()
    act(() => void vi.advanceTimersByTime(SILENT_AFTER_MS - 1_000))
    expect(latest()).toBe(dead)
    act(() => void vi.advanceTimersByTime(2_000))
    expect(latest()).not.toBe(dead)
    expect(leaving()).toBe(true)
    vi.useRealTimers()
  })

  test('맞춘 연결에서 무엇이든 계속 받으면 새로 붙지 않는다', () => {
    vi.useFakeTimers()
    renderNote()
    live()
    const p = latest()
    p.synced = true
    for (let i = 0; i < 3; i++) {
      p.wsLastMessageReceived = Date.now()
      act(() => void vi.advanceTimersByTime(SILENT_AFTER_MS - 1_000))
    }
    expect(latest()).toBe(p)
    vi.useRealTimers()
  })

  test('남은 변경이 있어도 막힘 화면이 되면 묻지 않는다', () => {
    renderNote()
    live()
    offline()
    draw()
    expect(leaving()).toBe(true)
    act(() => latest().emit('connection-close', [{ code: 4410 }]))
    expect(leaving()).toBe(false)
  })

  // #443-5 브라우저만 오프라인이라 하고 소켓은 산 때. 서버가 받았다고 답한 편집은 남은 것도, 잃은 것도 아니다
  describe('offline 사건 뒤의 서버 확인', () => {
    const refused = () =>
      act(() => {
        latest().emit('status', [{ status: 'connecting' }])
        latest().emit('connection-close', [{ code: 4409 }])
      })
    const drawOffline = (answered: boolean) => {
      vi.useFakeTimers()
      renderNote()
      live()
      offline()
      draw()
      act(() => void vi.advanceTimersByTime(CHECK_AFTER_MS))
      if (answered) act(() => latest().answerChecks())
      vi.useRealTimers()
    }

    test('답이 오면 떠나기를 묻지 않고, 그 뒤 다시 붙기가 거절돼도 잃었다고 하지 않는다', () => {
      drawOffline(true)
      expect(leaving()).toBe(false)
      refused()
      expect(screen.queryByText(new RegExp(LOST))).not.toBeInTheDocument()
    })

    test('답이 없으면(말없이 죽은 소켓) 묻고, 거절되면 잃었다고 알린다', () => {
      drawOffline(false)
      expect(leaving()).toBe(true)
      refused()
      expect(screen.getAllByText(new RegExp(LOST)).length).toBeGreaterThan(0)
    })
  })

  // #443-6 새로고침·브라우저 확인으로 떠나도 표시를 적어 돌아오면 알린다
  test('문서를 떠날 때(pagehide) 확인하지 못한 변경이 있으면 표시를 적고, bfcache로 되살아나면 거둔다', () => {
    sessionStorage.clear()
    renderNote()
    live()
    const mark = () => sessionStorage.getItem('daypage:leftUnsent:n1')
    const hide = () => act(() => void window.dispatchEvent(new Event('pagehide')))
    hide()
    expect(mark()).toBeNull()
    offline()
    draw()
    hide()
    expect(JSON.parse(mark()!)).toEqual({ pageKey: NOTE.page.key })
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })))
    expect(mark()).toBeNull()
  })

  // #252 앱 안 링크(「기록」)로 노트를 떠날 때도 묻는다
  function renderRoutes() {
    render(
      <MemoryRouter initialEntries={['/note/n1']}>
        <Routes>
          <Route path="/note/n1" element={<NotePage initial={NOTE} />} />
          <Route path="/note/n1/history" element={<p>기록 화면</p>} />
        </Routes>
      </MemoryRouter>,
    )
  }
  const history = () => screen.getByRole('link', { name: '기록' })

  test('오프라인에서 그리고 「기록」을 누르면 묻고, 머무르면 그대로 노트에 남는다', async () => {
    renderRoutes()
    live()
    offline()
    draw()
    await userEvent.click(history())
    const dialog = screen.getByRole('alertdialog', { name: '저장을 확인하지 못한 변경이 있어요' })
    // 제목이 무엇인지 말하니 본문은 되풀이하지 않는다(#452-27)
    expect(within(dialog).getByText('떠나면 사라질 수 있어요')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '머무르기' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(dialog).not.toBeInTheDocument()
    expect(screen.queryByText('기록 화면')).not.toBeInTheDocument()
    expect(history()).toHaveFocus()
  })

  test('묻는 창에서 떠나기를 누르면 기록으로 간다', async () => {
    renderRoutes()
    live()
    offline()
    draw()
    await userEvent.click(history())
    await userEvent.click(screen.getByRole('button', { name: '떠나기' }))
    // 가드 항목을 걷는 뒤로가 끝난 뒤에 이동한다
    expect(await screen.findByText('기록 화면')).toBeInTheDocument()
  })

  // #443-22 창이 뜬 사이에 모두 저장되면 제목과 단추가 그에 맞게 바뀐다
  test('묻는 창이 뜬 채 다시 맞춰 모두 저장되면 「모두 저장됐어요」와 보통 단추가 된다', async () => {
    renderRoutes()
    live()
    offline()
    draw()
    await userEvent.click(history())
    expect(screen.getByRole('button', { name: '떠나기' })).toHaveClass('btn-danger')
    live()
    const dialog = screen.getByRole('alertdialog', { name: '모두 저장됐어요' })
    expect(dialog).not.toHaveTextContent('사라질 수 있어요')
    expect(screen.getByRole('button', { name: '떠나기' })).toHaveClass('btn-primary')
    expect(screen.getByRole('button', { name: '떠나기' })).not.toHaveClass('btn-danger')
  })

  const openLeave = async () => {
    await userEvent.click(screen.getByRole('button', { name: /^참여 / }))
    await userEvent.click(screen.getByRole('button', { name: '노트에서 나가기' }))
  }

  test('보내지 못한 변경이 있는 채 나가기 창을 열면 사라진다고 빨갛게 알린다(#407)', async () => {
    renderRoutes()
    live()
    offline()
    draw()
    await openLeave()
    expect(screen.getByRole('alert')).toHaveTextContent('아직 저장을 확인하지 못한 변경이 있어요. 떠나면 사라질 수 있어요')
    // 보낸 것은 남는다고 따로 말해 사라진다는 줄과 부딪치지 않게 한다(#415-8)
    expect(screen.getByRole('alertdialog')).toHaveTextContent('저장을 확인한 것은 노트에 그대로 남아요')
    // 끊긴 채 뜨는 창은 조각으로 받는 웹폰트 대신 시스템 글꼴로 그린다(#415-7)
    expect(screen.getByRole('alertdialog')).toHaveClass('dialog-system')
  })

  test('보낸 것만 있으면 나가기 창에 사라진다는 경고를 보이지 않는다(#407)', async () => {
    renderRoutes()
    live()
    drawAndConfirm()
    await openLeave()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.queryByText(/저장을 확인하지 못한 변경/)).not.toBeInTheDocument()
    expect(screen.getByRole('alertdialog')).not.toHaveClass('dialog-system')
  })

  test('나가는 동안 확인 단추는 「나가는 중…」을 보인다(#408)', async () => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}))
    renderRoutes()
    await openLeave()
    await userEvent.click(screen.getByRole('button', { name: '나가기' }))
    expect(screen.getByRole('button', { name: '나가는 중…' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByText('지우는 중…')).not.toBeInTheDocument()
  })

  test('온라인에서 그리고 「기록」을 누르면 묻지 않고 바로 간다', async () => {
    renderRoutes()
    live()
    drawAndConfirm()
    await userEvent.click(history())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByText('기록 화면')).toBeInTheDocument()
  })
})

describe('고른 것 지우기 단추(#262)', () => {
  beforeEach(() => {
    localStorage.clear()
    HTMLElement.prototype.setPointerCapture = () => {}
    HTMLElement.prototype.releasePointerCapture = () => {}
  })
  const deleteButton = () => screen.queryByRole('button', { name: '고른 것 지우기' })
  const strokes = () => latest().awareness.doc.getMap('strokes').size

  /** 획 하나를 긋고 선택 도구로 눌러 고른다 */
  async function drawAndPick() {
    renderNote()
    act(() => latest().emit('sync', [true]))
    const frame = document.querySelector('.page-frame') as HTMLElement
    const mouse = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', at: number) =>
      fireEvent[type](frame, { pointerId: 9, pointerType: 'mouse', clientX: at, clientY: at, button: 0, buttons: 1 })
    mouse('pointerDown', 50)
    mouse('pointerMove', 90)
    mouse('pointerUp', 90)
    await userEvent.click(screen.getByRole('button', { name: '선택·이동' }))
    expect(deleteButton()).not.toBeInTheDocument()
    mouse('pointerDown', 70)
    mouse('pointerUp', 70)
  }

  test('고르기 전에는 없고, 고르면 보이며, 누르면 지워지고 단추가 사라진다. 되돌리기 한 번으로 되살아난다', async () => {
    await drawAndPick()
    await userEvent.click(deleteButton()!)
    expect(strokes()).toBe(0)
    expect(deleteButton()).not.toBeInTheDocument()
    expect(screen.getByText('고른 것을 지웠어요.')).toBeInTheDocument()
    // 단추가 사라져도 초점은 문서 처음으로 떨어지지 않는다
    expect(screen.getByRole('button', { name: '선택·이동' })).toHaveFocus()
    await userEvent.keyboard('{Control>}z{/Control}')
    expect(strokes()).toBe(1)
  })

  test('키보드로도 누를 수 있다', async () => {
    await drawAndPick()
    deleteButton()!.focus()
    await userEvent.keyboard('{Enter}')
    expect(strokes()).toBe(0)
  })

  test('도구를 바꾸면 선택이 풀려 단추도 사라진다', async () => {
    await drawAndPick()
    await userEvent.click(screen.getByRole('button', { name: '글씨' }))
    expect(deleteButton()).not.toBeInTheDocument()
  })

  test('고른 채로 쓸 수 없게 되면(정지) 단추가 보이지 않는다', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    await drawAndPick()
    expect(deleteButton()).toBeInTheDocument()
    act(() => latest().emit('connection-close', [{ code: 4403 }]))
    expect(deleteButton()).not.toBeInTheDocument()
  })
})
