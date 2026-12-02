import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { PeopleButton } from './PeopleButton'

const people = [
  { nickname: '말랑한 고양이', color: '#6D28D9', isMe: true },
  { nickname: '졸린 수달', color: '#C2410C', isMe: false },
  { nickname: '포근한 수박', color: '#123456', isMe: false },
]

test('목록의 사람마다 이름 뒤에 얼굴 색 이름이 읽힌다(모르는 색은 이름만)', async () => {
  render(<PeopleButton people={people} faces={3} />)
  await userEvent.click(screen.getByRole('button', { name: /목록 보기/ }))
  const items = within(screen.getByRole('dialog')).getAllByRole('listitem')
  expect(items.map((el) => el.querySelector('.people-name')?.textContent)).toEqual(['말랑한 고양이(나)', '졸린 수달', '포근한 수박'])
  // 색 이름은 눈에도 보인다(#420-16)
  expect(items.map((el) => el.querySelector('.people-color')?.textContent ?? null)).toEqual(['보라', '주황', null])
})

test('첫 글자가 같은 접속자는 얼굴에도 두 글자가 나온다', () => {
  render(<PeopleButton people={people} faces={3} />)
  const faces = [...document.querySelectorAll('.avatars-button .avatar')].map((el) => el.textContent)
  expect(faces).toEqual(['고', '수달', '수박'])
})

test('countLabel 이 있으면 얼굴 옆에 접속 수를 글로 보인다(단추 이름은 그대로, #425-12)', () => {
  render(<PeopleButton people={people} faces={2} countLabel="지금 접속" />)
  const button = screen.getByRole('button', { name: '지금 접속 3명 — 목록 보기' })
  expect(within(button).getByText('지금 접속 3')).toHaveAttribute('aria-hidden', 'true')
})
