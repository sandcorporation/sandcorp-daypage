import { afterEach, describe, expect, it } from 'vitest'
import { rememberLeftUnsent, takeLeftUnsent } from './leftUnsent'

afterEach(() => sessionStorage.clear())

describe('떠날 때 확인하지 못한 변경 표시(#432)', () => {
  it('같은 장으로 돌아오면 개수를 한 번만 준다', () => {
    rememberLeftUnsent('n1', '2026-12-03', 2)
    expect(takeLeftUnsent('n1', '2026-12-03')).toBe(2)
    expect(takeLeftUnsent('n1', '2026-12-03')).toBeNull()
  })

  it('다른 노트의 표시는 건드리지 않고, 다른 장이면 알리지 않고 지운다', () => {
    rememberLeftUnsent('n1', '2026-12-03', 2)
    expect(takeLeftUnsent('n2', '2026-12-03')).toBeNull()
    expect(takeLeftUnsent('n1', '2026-12-03-2')).toBeNull()
    expect(takeLeftUnsent('n1', '2026-12-03')).toBeNull()
  })

  it('남은 것이 없으면 적지 않는다', () => {
    rememberLeftUnsent('n1', '2026-12-03', 0)
    expect(sessionStorage.length).toBe(0)
  })
})
