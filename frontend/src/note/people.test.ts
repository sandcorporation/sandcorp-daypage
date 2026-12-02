import { describe, expect, it } from 'vitest'
import { colorName, initial, initials, type Person } from './people'

const p = (nickname: string): Person => ({ nickname, color: '#2A47B0', isMe: false })

describe('initials', () => {
  it('첫 글자가 서로 다르면 한 글자씩', () => {
    expect(initials([p('졸린 수달'), p('말랑한 고양이')])).toEqual(['수', '고'])
  })

  it('첫 글자가 같고 이름씨가 다르면 그 둘만 두 글자로 구분한다', () => {
    expect(initials([p('졸린 수달'), p('포근한 수박'), p('말랑한 고양이')])).toEqual(['수달', '수박', '고'])
  })

  it('이름씨까지 같으면(번호만 다름) 두 글자로도 못 가르니 한 글자로 둔다', () => {
    expect(initials([p('졸린 수달'), p('포근한 수달')])).toEqual(['수', '수'])
  })

  it('한 사람이거나 비면 그대로', () => {
    expect(initials([p('졸린 수달')])).toEqual(['수'])
    expect(initials([])).toEqual([])
    expect(initial('수달')).toBe('수')
  })
})

describe('colorName', () => {
  it('서버가 나눠 주는 색은 대소문자 상관없이 이름이 있고, 모르는 색은 빈 문자열', () => {
    expect(colorName('#6D28D9')).toBe('보라')
    expect(colorName('#6d28d9')).toBe('보라')
    expect(colorName('#172554')).toBe('남색')
    expect(colorName('#123456')).toBe('')
  })
})
