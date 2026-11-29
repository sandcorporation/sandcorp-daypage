import { describe, expect, test } from 'vitest'
import { addLost, LOST_JOINS_ROLL_FOR_MS, lostText, rolledText } from './lostEdits'

const BASE = '새 페이지가 열렸어요'

describe('장이 바뀌는 순간 버린 편집 알림(#268)', () => {
  test('막 받은 버린 수는 새 페이지 알림에 붙는다', () => {
    expect(rolledText(BASE, { count: 3, at: 1000 }, 1500)).toBe(`${BASE}. ${lostText()}`)
  })

  test('버린 것이 없거나 오래전 것이면 새 페이지 알림 그대로다', () => {
    expect(rolledText(BASE, null, 1000)).toBe(BASE)
    expect(rolledText(BASE, { count: 3, at: 0 }, LOST_JOINS_ROLL_FOR_MS)).toBe(BASE)
  })

  test('글은 화면의 낱말(페이지)로 말하고, 무엇인지 모르는 수는 넣지 않는다(#366)', () => {
    expect(lostText()).toBe('새 페이지로 넘어가는 순간 쓴 것 중 지난 페이지에 들어가지 않은 것이 있어요')
    expect(lostText()).not.toMatch(/장|\d/)
  })

  test('잇달아 온 버린 수는 더하고, 오래된 것은 새로 센다', () => {
    const first = addLost(null, 1, 0)
    expect(addLost(first, 2, 100)).toEqual({ count: 3, at: 100 })
    expect(addLost(first, 2, LOST_JOINS_ROLL_FOR_MS)).toEqual({ count: 2, at: LOST_JOINS_ROLL_FOR_MS })
  })
})
