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
  expect(items.map((el) => el.textContent?.replace(/^\S+(?=말|졸|포)/, ''))).toEqual([
    '말랑한 고양이(나), 보라',
    '졸린 수달, 주황',
    '포근한 수박',
  ])
})

test('첫 글자가 같은 접속자는 얼굴에도 두 글자가 나온다', () => {
  render(<PeopleButton people={people} faces={3} />)
  const faces = [...document.querySelectorAll('.avatars-button .avatar')].map((el) => el.textContent)
  expect(faces).toEqual(['고', '수달', '수박'])
})
