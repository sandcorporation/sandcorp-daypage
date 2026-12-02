import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { AppRoutes } from './AppRoutes'

afterEach(() => vi.unstubAllGlobals())

test.each(['/no-such-page', '/note/abc/histor'])('없는 주소(%s)는 주소를 찾을 수 없어요 화면과 첫 화면으로 링크를 보여준다(노트가 지워졌다는 말은 없다)', (path) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { name: '주소를 찾을 수 없어요' })).toBeInTheDocument()
  expect(screen.queryByText(/지웠어요/)).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: '첫 화면으로' })).toHaveAttribute('href', '/')
})

test('노트를 여는 동안 불러오는 중을 알린다', () => {
  vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
  render(
    <MemoryRouter initialEntries={['/note/abc']}>
      <AppRoutes />
    </MemoryRouter>,
  )
  expect(screen.getByRole('status')).toHaveTextContent('불러오는 중')
})
