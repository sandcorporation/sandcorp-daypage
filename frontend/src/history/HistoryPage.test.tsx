import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import * as Y from 'yjs'
import { HistoryPage } from './HistoryPage'

vi.mock('../page/exportPdf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../page/exportPdf')>()),
  renderNoteBook: vi.fn(async () => new Blob(['%PDF'], { type: 'application/pdf' })),
}))
vi.mock('../page/exportPng', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../page/exportPng')>()),
  downloadBlob: vi.fn(),
  renderPagePng: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}))

import { renderNoteBook } from '../page/exportPdf'
import { PaperImageLoadError } from '../page/paperImage'
import { downloadBlob, renderPagePng } from '../page/exportPng'

const note = {
  id: 'n1',
  name: '우리집',
  url: '/note/n1',
  isOwner: false,
  page: { key: '2026-10-23', date: '2026-10-23', seq: 1, openedAt: '', dueAt: '' },
  sealHour: 0,
  serverNow: '',
  me: { nickname: '노란 펭귄', color: '#000' },
  online: 1,
  memberCount: 3,
  memberLimit: null,
  colors: [],
}
// 기록 목록은 최신이 위
const sealed = [
  { key: '2026-10-22', date: '2026-10-22', seq: 1, openedAt: '2026-10-22T00:00:00+09:00', closedAt: '2026-10-23T00:00:00+09:00', participantCount: 2, strokeCount: 5 },
  { key: '2026-10-20', date: '2026-10-20', seq: 1, openedAt: '2026-10-20T00:00:00+09:00', closedAt: '2026-10-21T00:00:00+09:00', participantCount: 1, strokeCount: 3 },
]

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
const snapshot = () => new Response(Y.encodeStateAsUpdate(new Y.Doc()) as BodyInit, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })

// 오늘 장: 시험마다 내용(획이 있나)을 바꾼다
let todayHasStroke = false
const todayDoc = () => {
  const doc = new Y.Doc()
  if (todayHasStroke) doc.getMap('strokes').set('s1', new Y.Map())
  return new Response(Y.encodeStateAsUpdate(doc) as BodyInit, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })
}

beforeEach(() => {
  todayHasStroke = false
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/notes/n1') return json(note)
      if (url === '/api/notes/n1/pages') return json(sealed)
      if (url === '/api/notes/n1/today') return todayDoc()
      if (/^\/api\/notes\/n1\/pages\/\d{4}-\d{2}-\d{2}$/.test(url)) return snapshot()
      return new Response('{}', { status: 404 })
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function open() {
  return render(
    <MemoryRouter initialEntries={['/note/n1/history']}>
      <Routes>
        <Route path="/note/:noteId/history" element={<HistoryPage />} />
        <Route path="/note/:noteId/history/:pageKey" element={<HistoryPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

test('없는 날짜의 기록을 열면 불러오지 못했다고 알리고 이미지로 저장은 눌리지 않는다(리뷰 회귀 tscen S15)', async () => {
  const pass = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url) => (String(url).endsWith('/pages/2099-01-01') ? new Response('{}', { status: 404 }) : pass(url)))
  render(
    <MemoryRouter initialEntries={['/note/n1/history/2099-01-01']}>
      <Routes>
        <Route path="/note/:noteId/history/:pageKey" element={<HistoryPage />} />
      </Routes>
    </MemoryRouter>,
  )
  expect(await screen.findByText('이 페이지를 불러오지 못했어요.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: '이미지로 저장' })).toBeDisabled()
})

test('장 목록은 그 장에 쓴 사람 수를 「쓴 사람」으로 적어, 노트 참여 인원(표지·머리글의 「참여」)과 섞지 않는다(#326)', async () => {
  open()
  expect(await screen.findByText(/쓴 사람 2명 · 획 5개$/)).toBeInTheDocument()
  expect(screen.queryByText(/참여 \d+명/)).toBeNull()
})

test('기록의 개수는 있는 것만 적고, 세기 전에 보관한 장은 글 상자를 빼며, 다 0이면 쓴 사람만 보인다(#425-17, #443-26)', async () => {
  const pass = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url) === '/api/notes/n1/pages'
      ? json([{ ...sealed[0], strokeCount: 0, textBoxCount: 2, photoCount: 0 }, { ...sealed[1], strokeCount: 7, textBoxCount: null, photoCount: 3 }, { ...sealed[1], key: 'empty', date: '2026-10-01', strokeCount: 0, textBoxCount: 0, photoCount: 0 }])
      : pass(url),
  )
  open()
  expect(await screen.findByText(/^쓴 사람 \d+명 · 글 상자 2개$/)).toBeInTheDocument()
  expect(screen.getByText(/^쓴 사람 \d+명$/)).toBeInTheDocument()
  expect(screen.queryByText(/ 0개/)).toBeNull()
  // #434 사진은 있을 때만 장수를 붙인다
  expect(screen.getByText(/획 7개 · 사진 3장$/)).toBeInTheDocument()
})

test('하루를 다 채우지 않은 장은 큰 제목 밑에 기간을, 정시가 아닌 때 보관된 장은 까닭까지 보인다(#415-4)', async () => {
  const pass = vi.mocked(fetch).getMockImplementation()!
  const partial = { ...sealed[0], openedAt: '2026-10-22T00:00:00+09:00', closedAt: '2026-10-22T14:07:30+09:00' }
  vi.mocked(fetch).mockImplementation(async (url) => (String(url) === '/api/notes/n1/pages' ? json([partial, sealed[1]]) : pass(url)))
  open()
  expect(await screen.findByText('00:00–14:07')).toBeInTheDocument()
  expect(screen.getByText(/새 페이지 시각을 바꾸는 순간 보관됐어요/)).toBeInTheDocument()
})

test('‘이미지로 저장’ 뒤에도 초점이 그 단추에 남는다', async () => {
  open()
  const button = await screen.findByRole('button', { name: '이미지로 저장' })
  await waitFor(() => expect(button).toBeEnabled())
  let finish = (_: Blob) => {}
  vi.mocked(renderPagePng).mockReturnValueOnce(new Promise<Blob>((resolve) => (finish = resolve)))
  await userEvent.click(button)
  // 브라우저는 disabled가 된 버튼의 초점을 body로 보낸다(jsdom은 그러지 않아 속성으로 본다)
  expect(button).toHaveTextContent('저장하는 중')
  expect(button).not.toBeDisabled()
  expect(button).toHaveAttribute('aria-disabled', 'true')
  finish(new Blob(['png'], { type: 'image/png' }))
  await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1))
  expect(button).toHaveFocus()
})

test('‘책으로 저장’은 지난 페이지를 모두 날짜순으로 엮은 PDF를 노트 이름·기간 파일 이름으로 내려받는다', async () => {
  open()
  const button = await screen.findByRole('button', { name: '책으로 저장 (PDF)' })
  await userEvent.click(button)

  await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1))
  expect(vi.mocked(downloadBlob).mock.calls[0][1]).toBe('daypage-우리집-2026-10-20~2026-10-22.pdf')

  const options = vi.mocked(renderNoteBook).mock.calls[0][0]
  expect(options.noteName).toBe('우리집')
  expect(options.memberCount).toBe(3)
  expect(options.pages.map((s) => s.page.key)).toEqual(['2026-10-20', '2026-10-22'])
  // 종이가 빠진 옛 기록도 기본 종이로 채운다
  expect(options.pages[0].page.paper).toEqual({ pattern: 'lined', margin: true, color: 'white' })
  // 장은 누르는 순간이 아니라 엮는 쪽이 하나씩 받아 간다
  const doc = await options.pages[1].load()
  expect(doc).toBeInstanceOf(Y.Doc)
  expect(fetch).toHaveBeenCalledWith('/api/notes/n1/pages/2026-10-22', expect.anything())
})

test('‘이미지로 저장’과 ‘책으로 저장’에 내지 이미지 주소를 넘기고, 이미지를 못 받으면 내려받지 않고 다시 해 보라고 알린다', async () => {
  open()
  const save = await screen.findByRole('button', { name: '이미지로 저장' })
  await waitFor(() => expect(save).toBeEnabled())
  vi.mocked(renderPagePng).mockRejectedValueOnce(new PaperImageLoadError())
  await userEvent.click(save)
  expect(await screen.findByText('내지 이미지를 불러오지 못했어요. 다시 해 보세요')).toBeInTheDocument()
  expect(downloadBlob).not.toHaveBeenCalled()
  expect(vi.mocked(renderPagePng).mock.calls[0][5]).toBe('/api/notes/n1/paper-image')

  vi.mocked(renderNoteBook).mockRejectedValueOnce(new PaperImageLoadError())
  await userEvent.click(screen.getByRole('button', { name: '책으로 저장 (PDF)' }))
  await waitFor(() => expect(renderNoteBook).toHaveBeenCalled())
  expect(vi.mocked(renderNoteBook).mock.calls[0][0].paperImages).toBe('/api/notes/n1/paper-image')
  expect(downloadBlob).not.toHaveBeenCalled()
  expect(screen.queryByText('책을 만들지 못했어요')).not.toBeInTheDocument()
})

test('엮는 동안 버튼은 진행 상황을 보이고 눌리지 않으며, 실패하면 알린다', async () => {
  let progress: ((done: number, total: number) => void) | undefined
  vi.mocked(renderNoteBook).mockImplementationOnce(async (opts) => {
    progress = opts.onProgress
    progress?.(1, 2)
    throw new Error('boom')
  })
  open()
  await userEvent.click(await screen.findByRole('button', { name: '책으로 저장 (PDF)' }))
  expect(await screen.findByText('책을 만들지 못했어요')).toBeInTheDocument()
  expect(downloadBlob).not.toHaveBeenCalled()
  // 끝나면 다시 누를 수 있다
  expect(screen.getByRole('button', { name: '책으로 저장 (PDF)' })).toBeEnabled()
})

test('책을 다 엮었을 때 초점이 ‘취소’에 있었으면 ‘책으로 저장’으로 돌아오고 끝을 알린다', async () => {
  let finish = (_: Blob) => {}
  vi.mocked(renderNoteBook).mockImplementationOnce(() => new Promise<Blob>((resolve) => (finish = resolve)))
  open()
  const button = await screen.findByRole('button', { name: '책으로 저장 (PDF)' })
  await userEvent.click(button)
  await waitFor(() => expect(renderNoteBook).toHaveBeenCalled())
  screen.getByRole('button', { name: '취소' }).focus()
  finish(new Blob(['%PDF']))
  expect(await screen.findByText('책을 내려받았어요')).toHaveAttribute('role', 'status')
  await waitFor(() => expect(button).toHaveFocus())
})

test('오늘 장에 내용이 있으면 지금 종이로 맨 뒤에 넣고, 파일 이름 기간에 오늘이 들어간다', async () => {
  todayHasStroke = true
  open()
  await userEvent.click(await screen.findByRole('button', { name: '책으로 저장 (PDF)' }))
  await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1))
  expect(vi.mocked(downloadBlob).mock.calls[0][1]).toBe('daypage-우리집-2026-10-20~2026-10-23.pdf')
  const pages = vi.mocked(renderNoteBook).mock.calls[0][0].pages
  expect(pages.map((s) => s.page.key).sort()).toEqual(['2026-10-20', '2026-10-22', '2026-10-23'])
  const todayPage = pages.find((s) => s.page.key === '2026-10-23')!.page
  expect(todayPage.paper).toEqual({ pattern: 'lined', margin: true, color: 'white' })
})

test('바로 보관한 장 다음의 오늘 장은 지난 경계가 아니라 앞 장을 보관한 때부터로 적는다', async () => {
  todayHasStroke = true
  const rolled = { ...sealed[0], key: '2026-10-23', date: '2026-10-23', openedAt: '2026-10-23T00:00:00+09:00', closedAt: '2026-10-23T14:00:30+09:00' }
  const today = { key: '2026-10-23-2', date: '2026-10-23', seq: 2, openedAt: '2026-10-23T08:00:00+09:00', dueAt: '2026-10-24T08:00:00+09:00' }
  const base = vi.mocked(fetch).getMockImplementation()!
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (url === '/api/notes/n1') return json({ ...note, page: today })
    if (url === '/api/notes/n1/pages') return json([rolled, ...sealed])
    return base(url, init)
  })
  open()
  await userEvent.click(await screen.findByRole('button', { name: '책으로 저장 (PDF)' }))
  await waitFor(() => expect(renderNoteBook).toHaveBeenCalled())
  const last = vi.mocked(renderNoteBook).mock.calls[0][0].pages.at(-1)!.page
  expect(last).toMatchObject({ key: '2026-10-23-2', openedAt: rolled.closedAt, closedAt: today.dueAt })
})

test('오늘 장이 비어 있으면 건너뛴다', async () => {
  open()
  await userEvent.click(await screen.findByRole('button', { name: '책으로 저장 (PDF)' }))
  await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1))
  expect(vi.mocked(renderNoteBook).mock.calls[0][0].pages.map((s) => s.page.key)).not.toContain('2026-10-23')
})

test('엮는 중 ‘취소’를 누르면 신호가 오고, 내려받지 않고 알림 없이 처음 상태로 돌아오며, 다시 누르면 정상 동작한다', async () => {
  vi.mocked(renderNoteBook).mockImplementationOnce(
    (opts) =>
      new Promise((_, reject) => {
        opts.onProgress?.(1, 2)
        opts.signal?.addEventListener('abort', () => reject(new DOMException('취소', 'AbortError')))
      }),
  )
  open()
  await userEvent.click(await screen.findByRole('button', { name: '책으로 저장 (PDF)' }))
  const busy = await screen.findByRole('button', { name: '엮는 중… 1/2' })
  // disabled면 브라우저가 초점을 body로 보낸다
  expect(busy).not.toBeDisabled()
  expect(busy).toHaveAttribute('aria-disabled', 'true')
  expect(busy).toHaveFocus()
  expect(screen.getByText('책을 엮기 시작했어요')).toHaveAttribute('role', 'status')
  // 누름은 무시한다
  await userEvent.click(busy)
  expect(renderNoteBook).toHaveBeenCalledTimes(1)
  await userEvent.click(screen.getByRole('button', { name: '취소' }))

  expect(await screen.findByRole('button', { name: '책으로 저장 (PDF)' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: '취소' })).not.toBeInTheDocument()
  expect(screen.queryByText('책을 만들지 못했어요')).not.toBeInTheDocument()
  expect(downloadBlob).not.toHaveBeenCalled()
  expect(document.activeElement).not.toBe(document.body)
  expect(screen.getByRole('button', { name: '책으로 저장 (PDF)' })).toHaveFocus()
  expect(screen.getByText('책 엮기를 취소했어요')).toHaveAttribute('role', 'status')

  await userEvent.click(screen.getByRole('button', { name: '책으로 저장 (PDF)' }))
  await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1))
})

test('정원이 찬 노트에 참여하지 않은 사람에게는 노트 화면처럼 정원 참 초대 화면을 보인다', async () => {
  const refuse = (code: string) =>
    new Response(JSON.stringify({ code, detail: '' }), { status: 403, headers: { 'Content-Type': 'application/json' } })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/notes/n1') return refuse('note_full')
      if (url === '/api/notes/n1/preview') return json({ name: '우리집', online: 2, isFull: true })
      // 참여자가 아니면 기록 목록은 먼저 거절된다
      return refuse('not_member')
    }),
  )
  open()
  expect(await screen.findByRole('status')).toHaveTextContent('정원이 찼어요')
  expect(screen.getByRole('heading')).toHaveTextContent('우리집')
  expect(screen.queryByText('노트를 찾을 수 없어요')).not.toBeInTheDocument()
})

test('기록 화면이 열리는 사이 노트가 닫히면 빈 화면이 아니라 닫힌 노트 화면을 보인다(#406)', async () => {
  const refuse = (code: string, status = 403) =>
    new Response(JSON.stringify({ code, message: '운영자가 닫은 노트예요' }), { status, headers: { 'Content-Type': 'application/json' } })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/notes/n1') return refuse('note_full')
      if (url === '/api/notes/n1/preview') return refuse('note_closed')
      return refuse('not_member')
    }),
  )
  open()
  expect(await screen.findByText('운영자가 닫은 노트예요')).toBeInTheDocument()
})

test('들어오면 「지난 페이지」 제목에 초점이 오고, 장을 고를 때는 옮기지 않는다(#443-34)', async () => {
  open()
  const title = await screen.findByRole('heading', { level: 1, name: '지난 페이지' })
  await waitFor(() => expect(title).toHaveFocus())
  const item = document.querySelector<HTMLButtonElement>('.history-item')!
  await userEvent.click(item)
  expect(item).toHaveFocus()
})

test('첫 불러오기 실패는 제목만 보이고, 「다시 시도」가 또 실패하면 그때 아직 연결되지 않았다고 알린다(#449)', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
  open()
  const button = await screen.findByRole('button', { name: '다시 시도' })
  expect(screen.getByRole('status')).toHaveTextContent('')
  expect(screen.queryByText('아직 연결되지 않았어요')).not.toBeInTheDocument()
  await userEvent.click(button)
  expect(await screen.findByText('아직 연결되지 않았어요')).toHaveAttribute('role', 'status')
})

test.each([
  [0, '기본 밤 12시'],
  [23, '23:00'],
  [7, '07:00'],
])('빈 기록 안내는 노트의 새 페이지 시각(%i시)을 말한다(#452-18)', async (sealHour, said) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => (url === '/api/notes/n1' ? json({ ...note, sealHour }) : url === '/api/notes/n1/pages' ? json([]) : new Response('{}', { status: 404 }))),
  )
  open()
  expect(await screen.findByText(`새 페이지가 열리는 시각(${said})이 지나면 쓰던 페이지가 이곳에 보관돼요.`)).toBeInTheDocument()
})
