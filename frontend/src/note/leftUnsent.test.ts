import { afterEach, describe, expect, it } from 'vitest'
import { leftUnsentText, rememberLeftUnsent, takeLeftUnsent } from './leftUnsent'

afterEach(() => sessionStorage.clear())

describe('떠날 때 확인하지 못한 변경 표시(#432)', () => {
  it('같은 장으로 돌아오면 한 번만 알린다', () => {
    rememberLeftUnsent('n1', '2026-12-03', 2)
    expect(takeLeftUnsent('n1', '2026-12-03')).toBe(true)
    expect(takeLeftUnsent('n1', '2026-12-03')).toBe(false)
  })

  it('개수까지 적던 옛 표시도 읽는다', () => {
    sessionStorage.setItem('daypage:leftUnsent:n1', JSON.stringify({ pageKey: '2026-12-03', count: 15 }))
    expect(takeLeftUnsent('n1', '2026-12-03')).toBe(true)
  })

  it('알림 문구는 개수를 말하지 않는다(#448)', () => {
    expect(leftUnsentText).toContain('확인하지 못한 변경이 있었어요')
    expect(leftUnsentText).not.toMatch(/[0-9]|개/)
  })

  it('다른 노트의 표시는 건드리지 않고, 다른 장이면 알리지 않고 지운다', () => {
    rememberLeftUnsent('n1', '2026-12-03', 2)
    expect(takeLeftUnsent('n2', '2026-12-03')).toBe(false)
    expect(takeLeftUnsent('n1', '2026-12-03-2')).toBe(false)
    expect(takeLeftUnsent('n1', '2026-12-03')).toBe(false)
  })

  it('남은 것이 없으면 적지 않는다', () => {
    rememberLeftUnsent('n1', '2026-12-03', 0)
    expect(sessionStorage.length).toBe(0)
  })
})
