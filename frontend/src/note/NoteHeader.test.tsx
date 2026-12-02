import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { NoteHeader } from './NoteHeader'
import type { NoteDetail, Peer } from './types'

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

/** phone 불리언은 390폭·1440폭의 줄임이다 */
function setup(others: number, size: boolean | number) {
  const width = typeof size === 'number' ? size : size ? 390 : 1440
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width <= Number(/max-width: (\d+)px/.exec(query)?.[1] ?? -1),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  const peersOf = (n: number): Peer[] => Array.from({ length: n }, (_, i) => ({
    clientId: i + 2,
    nickname: `졸린 수달${i}`,
    color: '#8b5cf6',
    cursor: null,
    editingBoxId: null,
    isMe: false,
  }))
  const header = (n: number) => (
    <MemoryRouter>
      <NoteHeader note={NOTE} page={NOTE.page} clockOffset={0} peers={peersOf(n)} onRename={async () => {}} onShare={() => {}} />
    </MemoryRouter>
  )
  const { rerender } = render(header(others))
  setPeers = (n) => rerender(header(n))
  return screen.getByRole('group', { name: `지금 접속 ${others + 1}명` })
}

/** 같은 화면에서 나 말고 접속한 사람 수를 바꾼다 */
let setPeers: (others: number) => void

beforeEach(() => {
  // 부제는 장이 자정을 넘겼는지 지금 시각으로 본다: 시험 장(10월 15일)의 낮에 둔다
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOTE.serverNow))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})

afterEach(() => vi.unstubAllGlobals())

test.each([
  { phone: true, others: 1, faces: 2, more: null },
  { phone: true, others: 2, faces: 2, more: '+1' },
  { phone: true, others: 8, faces: 2, more: '+7' },
  { phone: false, others: 5, faces: 6, more: null },
  { phone: false, others: 8, faces: 6, more: '+3' },
])('지금 접속: 폰=$phone, 나 말고 $others → 얼굴 $faces, 나머지 $more', ({ phone, others, faces, more }) => {
  const group = setup(others, phone)
  expect(group.querySelectorAll('.avatar:not(.avatar-more)')).toHaveLength(faces)
  if (more) expect(within(group).getByText(more)).toHaveClass('avatar-more')
  else expect(group.querySelector('.avatar-more')).toBeNull()
})

test('360 폭 폰은 얼굴 하나와 「+N」이다: 둘이면 단추 줄이 한 줄에 들지 않는다(#420-7)', () => {
  const group = setup(3, 360)
  expect(group.querySelectorAll('.avatar:not(.avatar-more)')).toHaveLength(1)
  expect(within(group).getByText('+3')).toHaveClass('avatar-more')
})

test('#246 얼굴 묶음은 +N 유무와 상관없이 목록 단추 하나이고, 얼굴의 툴팁은 닉네임(자기는 「(나)」)이다', () => {
  const group = setup(3, true)
  expect([...group.querySelectorAll('.avatar:not(.avatar-more)')].map((el) => el.getAttribute('title'))).toEqual(['말랑한 고양이(나)', '졸린 수달0'])
  const button = within(group).getByRole('button', { name: /^지금 접속 4명.*목록 보기$/ })
  expect(within(group).getAllByRole('button')).toEqual([button])
  expect(button).toHaveTextContent('+2')
  expect(button).toHaveAttribute('aria-haspopup', 'dialog')
  expect(button).toHaveAttribute('aria-expanded', 'false')
})

test('#246 「+N」이 없는 2명에서도 눌러 두 사람 이름을 본다', async () => {
  setup(1, true)
  await userEvent.click(screen.getByRole('button', { name: '지금 접속 2명 — 목록 보기' }))
  expect(screen.getByRole('dialog', { name: '지금 접속 2명' })).toBeInTheDocument()
  expect(listed()).toEqual(everyone(1))
})

const everyone = (others: number) => ['말랑한 고양이(나)', ...Array.from({ length: others }, (_, i) => `졸린 수달${i}`)]
const listed = () => within(screen.getByRole('dialog')).getAllByRole('listitem').map((el) => el.querySelector('.people-name')?.textContent)

test.each([
  { width: 720, more: '+6' },
  { width: 721, more: '+6' },
  { width: 1023, more: '+6' },
  { width: 1024, more: '+6' },
  { width: 1279, more: '+6' },
  { width: 1280, more: '+5' },
  { width: 1439, more: '+5' },
  { width: 1440, more: '+2' },
])('#220 폭 $width: 「$more」를 누르면 지금 접속 8명 전부가 목록에 나온다', async ({ width, more }) => {
  setup(7, width)
  const button = screen.getByRole('button', { name: /^지금 접속 8명.*목록 보기$/ })
  expect(button).toHaveTextContent(more)
  await userEvent.click(button)
  expect(screen.getByRole('dialog', { name: '지금 접속 8명' })).toBeInTheDocument()
  expect(button).toHaveAttribute('aria-expanded', 'true')
  expect(listed()).toEqual(everyone(7))
})

test('#220 열린 목록은 접속자를 따라 바뀌고, 「+N」이 없어져도 열려 있다', async () => {
  setup(4, 768)
  const button = screen.getByRole('button', { name: /목록 보기$/ })
  await userEvent.click(button)
  act(() => setPeers(6))
  expect(screen.getByRole('dialog', { name: '지금 접속 7명' })).toBeInTheDocument()
  expect(listed()).toEqual(everyone(6))
  act(() => setPeers(1))
  expect(screen.getByRole('dialog', { name: '지금 접속 2명' })).toBeInTheDocument()
  expect(listed()).toEqual(everyone(1))
  await userEvent.keyboard('{Escape}')
  expect(button).toHaveFocus()
})

test('#228 목록이 열린 채 한 사람이 나가도 목록은 열려 있고 초점도 그대로다', async () => {
  setup(4, 768)
  const button = screen.getByRole('button', { name: /목록 보기$/ })
  await userEvent.click(button)
  const focused = document.activeElement
  expect(focused?.closest('.people-pop')).not.toBeNull()
  await act(async () => setPeers(3))
  expect(screen.getByRole('dialog', { name: '지금 접속 4명' })).toBeInTheDocument()
  expect(listed()).toEqual(everyone(3))
  expect(screen.getByRole('button', { name: /^지금 접속 4명.*목록 보기$/ })).toBe(button)
  expect(button).toHaveTextContent('+2')
  expect(focused).toHaveFocus()
})

test.each(['{Enter}', ' '])('#220 키보드(%j)로 열고 Esc로 닫으면 초점이 단추로 돌아온다', async (key) => {
  setup(4, 768)
  const button = screen.getByRole('button', { name: /목록 보기$/ })
  button.focus()
  await userEvent.keyboard(key)
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(button).toHaveFocus()
})

test('#220 바깥을 누르면 닫히고 초점이 단추로 돌아온다. 다른 단추를 눌렀으면 초점을 뺏지 않는다', async () => {
  setup(4, 768)
  const button = screen.getByRole('button', { name: /목록 보기$/ })
  await userEvent.click(button)
  await userEvent.click(document.body)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(button).toHaveFocus()
  await userEvent.click(button)
  const share = screen.getByRole('button', { name: '링크 공유' })
  await userEvent.click(share)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(share).toHaveFocus()
})

test.each([{ phone: true }, { phone: false }])('자기 닉네임은 글자로 한 번 보인다: 폰=$phone', ({ phone }) => {
  setup(1, phone)
  const mine = screen.getByText('말랑한 고양이', { selector: 'b' })
  expect(mine.parentElement).toHaveTextContent('나: 말랑한 고양이')
  // 폰에서는 좁은 오른쪽 단추 줄이 아니라 남은 시간 줄에 둔다
  expect(mine.closest('.note-sub') !== null).toBe(phone)
})

test.each([
  { width: 390, count: null, mine: true },
  { width: 768, count: '접속 4', mine: false },
  { width: 1024, count: '접속 4', mine: false },
  { width: 1280, count: '지금 접속 4', mine: true },
])('폭 $width: 접속 수 글은 $count, 머리말의 내 닉네임 $mine (#430-4·8)', ({ width, count, mine }) => {
  setup(3, width)
  // 머리말에 내 닉네임이 없는 태블릿 폭은 접속 단추 이름이 대신 말한다(#434)
  const button = screen.getByRole('button', { name: mine ? '지금 접속 4명 — 목록 보기' : '지금 접속 4명(나: 말랑한 고양이) — 목록 보기' })
  expect(button.querySelector('.avatars-count')?.textContent ?? null).toBe(count)
  expect(screen.queryByText('말랑한 고양이', { selector: 'b' }) !== null).toBe(mine)
})

describe('같은 날 둘째 장부터 몇 번째인지 보인다', () => {
  const second = { ...NOTE, page: { ...NOTE.page, key: '2026-10-15-2', seq: 2 } }
  const head = (note: NoteDetail) =>
    render(
      <MemoryRouter>
        <NoteHeader note={note} page={note.page} clockOffset={0} peers={[]} onRename={async () => {}} onShare={() => {}} />
      </MemoryRouter>,
    )

  test('날짜는 폰·데스크톱 모두 「10월 15일 (목)」 꼴이고, 둘째 장은 「2번째 장」이 붙는다(#415-5, #425-15)', () => {
    const first = head(NOTE)
    expect(document.querySelector('.note-sub-seq')).toBeNull()
    expect(first.container.querySelector('.note-sub-date')).toHaveTextContent('10월 15일 (목) ·')
    first.unmount()
    const next = head(second)
    expect(next.container.querySelector('.note-sub-date')).toHaveTextContent('10월 15일 (목) 2번째 장 ·')
    expect(next.container.querySelector('.note-sub-date')).toHaveAttribute('title', '두 번째 페이지')
    // 날짜를 숨기는 좁은 폰에 남는 글
    expect(next.container.querySelector('.note-sub-seq')).toHaveTextContent('2번째 페이지')
  })
})

test('#410 좁은 화면에서 글자 없이 아이콘만 남는 머리글 단추는 이름을 툴팁(title)으로 가진다', () => {
  setup(1, 390)
  expect(screen.getByRole('link', { name: '기록' })).toHaveAttribute('title', '기록')
  expect(screen.getByRole('button', { name: '링크 공유' })).toHaveAttribute('title', '링크 공유')
})

test('자정을 넘긴 장의 부제는 실제 시작 때를 「…부터」로 보인다(#443-33)', () => {
  vi.setSystemTime(new Date('2026-10-16T05:00:00+09:00'))
  const page = { ...NOTE.page, startedAt: '2026-10-15T21:00:00+09:00', dueAt: '2026-10-16T21:00:00+09:00' }
  const { container } = render(
    <MemoryRouter>
      <NoteHeader note={NOTE} page={page} clockOffset={0} peers={[]} onRename={async () => {}} onShare={() => {}} />
    </MemoryRouter>,
  )
  expect(container.querySelector('.note-sub-date')).toHaveTextContent('10월 15일 21:00부터 ·')
})

test.each([
  ['2026-10-15T07:53:00+09:00', '10월 15일 07:53부터 ·'],
  ['2026-10-15T07:00:00+09:00', '10월 15일 (목) ·'],
])('같은 날이어도 정시가 아닌 때 열린 장은 몇 시부터인지 보인다: %s (#452-30)', (startedAt, said) => {
  vi.setSystemTime(new Date('2026-10-15T09:00:00+09:00'))
  const page = { ...NOTE.page, startedAt }
  const { container } = render(
    <MemoryRouter>
      <NoteHeader note={NOTE} page={page} clockOffset={0} peers={[]} onRename={async () => {}} onShare={() => {}} />
    </MemoryRouter>,
  )
  expect(container.querySelector('.note-sub-date')).toHaveTextContent(said)
})
