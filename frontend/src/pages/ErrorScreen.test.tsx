import { render, screen } from '@testing-library/react'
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

test('기다리는 화면(status)은 초점을 가져가지 않는다', () => {
  render(
    <MemoryRouter>
      <MessageCard kicker="잠깐" title="기다려 주세요" desc="x" role="status" />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { level: 1 })).not.toHaveFocus()
})
