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
