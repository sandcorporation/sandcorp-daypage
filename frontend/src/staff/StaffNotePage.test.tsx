import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import * as Y from 'yjs'
import { StaffNotePage } from './StaffNotePage'

vi.mock('../page/exportPng', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../page/exportPng')>()),
  downloadBlob: vi.fn(),
  renderPagePng: vi.fn(async () => new Blob(['png'], { type: 'image/png' })),
}))

import { downloadBlob } from '../page/exportPng'

const note = {
  id: 'n1',
  name: '우리집',
  paper: {},
  closed: null,
  openPage: '2026-10-23',
  openPageOpenedAt: '2026-10-23T11:00:00+09:00',
  members: [],
  pages: [
    {
      key: '2026-10-22',
      date: '2026-10-22',
      seq: 1,
      openedAt: '2026-10-22T00:00:00+09:00',
      closedAt: '2026-10-22T11:00:00+09:00',
      participantCount: 2,
      strokeCount: 5,
      textBoxCount: 0,
      paper: {},
    },
  ],
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/admin/notes/n1'
        ? new Response(JSON.stringify(note), { headers: { 'Content-Type': 'application/json' } })
        : new Response(Y.encodeStateAsUpdate(new Y.Doc()) as BodyInit, { headers: { 'Content-Type': 'application/octet-stream' } }),
    ),
  )
  vi.mocked(downloadBlob).mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function savedName(path: string): Promise<string> {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/staff/notes/:noteId/:pageKey?" element={<StaffNotePage />} />
      </Routes>
    </MemoryRouter>,
  )
  const save = await screen.findByRole('button', { name: '이미지로 저장' })
  await waitFor(() => expect(save).toBeEnabled())
  await userEvent.click(save)
  await waitFor(() => expect(downloadBlob).toHaveBeenCalled())
  return vi.mocked(downloadBlob).mock.calls[0][1]
}

test('봉인 장의 저장 이미지 이름에 장이 열려 있던 기간이 들어간다(#428)', async () => {
  expect(await savedName('/staff/notes/n1/2026-10-22')).toBe('daypage-우리집-2026-10-22 00.00–11.00.png')
})

test('열린 장의 저장 이미지 이름은 저장한 때까지의 기간이다(#428)', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-10-23T14:05:00+09:00'))
  expect(await savedName('/staff/notes/n1')).toBe('daypage-우리집-2026-10-23 11.00–14.05.png')
})

test('같은 날 둘째 장 제목의 「2번째 장」은 갈라지지 않는 한 덩어리다(#430-5)', async () => {
  const second = { ...note, openPage: '2026-10-23-2' }
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/admin/notes/n1'
      ? new Response(JSON.stringify(second), { headers: { 'Content-Type': 'application/json' } })
      : new Response(Y.encodeStateAsUpdate(new Y.Doc()) as BodyInit, { headers: { 'Content-Type': 'application/octet-stream' } }),
  ))
  render(
    <MemoryRouter initialEntries={['/staff/notes/n1']}>
      <Routes>
        <Route path="/staff/notes/:noteId" element={<StaffNotePage />} />
      </Routes>
    </MemoryRouter>,
  )
  const title = await screen.findByRole('heading', { level: 2 })
  expect(title.textContent).toBe('열린 페이지 · 10월 23일 (금) 2번째 장')
})

test('운영자 화면은 내지 이미지를 admin 주소로 받는다', async () => {
  const image = 'd4'.repeat(16)
  const withImage = { ...note, openPage: '2026-10-22', paper: { image }, pages: [{ ...note.pages[0], paper: { image } }] }
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url === '/api/admin/notes/n1'
      ? new Response(JSON.stringify(withImage), { headers: { 'Content-Type': 'application/json' } })
      : new Response(Y.encodeStateAsUpdate(new Y.Doc()) as BodyInit, { headers: { 'Content-Type': 'application/octet-stream' } }),
  ))
  render(
    <MemoryRouter initialEntries={['/staff/notes/n1/2026-10-22']}>
      <Routes>
        <Route path="/staff/notes/:noteId/:pageKey?" element={<StaffNotePage />} />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { level: 2 })
  await waitFor(() => expect(document.querySelector('.page-layer.paper')?.getAttribute('style')).toContain(`/api/admin/notes/n1/paper-image/${image}`))
})
