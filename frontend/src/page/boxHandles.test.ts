import { expect, test } from 'vitest'
import { boxHandles, type BoxHandles } from './boxHandles'

const idle = { interactive: true, canHover: true, focused: false, picked: false, formatOpen: false, dragging: false }

test.each<[string, Partial<typeof idle>, BoxHandles]>([
  ['마우스, 고르지 않은 상자: 올릴 때만', {}, 'hover'],
  ['마우스, 쓰는 상자', { focused: true }, 'shown'],
  ['마우스, 선택 도구로 고른 상자', { picked: true }, 'shown'],
  ['손가락, 고르지 않은 상자: 숨는다(#326)', { canHover: false }, 'hidden'],
  ['손가락, 누른(쓰는) 상자', { canHover: false, focused: true }, 'shown'],
  ['손가락, 선택 도구로 고른 상자', { canHover: false, picked: true }, 'shown'],
  ['손가락, 서식 막대가 열린 상자', { canHover: false, formatOpen: true }, 'shown'],
  ['손가락, 끄는 중인 상자', { canHover: false, dragging: true }, 'shown'],
  ['펜 도구·읽기 전용: 쓰는 중이어도 없다', { interactive: false, focused: true }, 'hidden'],
  ['펜 도구·읽기 전용, 마우스', { interactive: false }, 'hidden'],
])('%s', (_, over, expected) => {
  expect(boxHandles({ ...idle, ...over })).toBe(expected)
})
