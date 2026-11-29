import { describe, expect, it } from 'vitest'
import { caretPoint, focusOnPress, type BoxPressFocus, type BoxPressInput, type BoxPressPlace } from './boxPress'
import { TEXT_INSET } from './boxHandles'
import { displayToPage, pageToDisplay, type Rotation } from './viewTransform'

const ROTATIONS: Rotation[] = [0, 90, 180, 270]
const INPUTS: BoxPressInput[] = ['mouse', 'touch', 'pen']

// 누른 곳 × 입력 → 초점이 갈 곳. 펜을 쓰기 전(손가락도 그린다)과 뒤(손가락은 화면만 옮긴다)
const TABLE: [BoxPressPlace, Record<BoxPressInput, BoxPressFocus>, Record<BoxPressInput, BoxPressFocus>][] = [
  ['editor', { mouse: 'editor', touch: 'editor', pen: 'editor' }, { mouse: 'editor', touch: 'editor', pen: 'editor' }],
  ['frame', { mouse: 'nearest', touch: 'nearest', pen: 'nearest' }, { mouse: 'nearest', touch: 'pan', pen: 'nearest' }],
  ['grip', { mouse: 'handle', touch: 'handle', pen: 'handle' }, { mouse: 'handle', touch: 'pan', pen: 'handle' }],
  ['width-handle', { mouse: 'handle', touch: 'handle', pen: 'handle' }, { mouse: 'handle', touch: 'pan', pen: 'handle' }],
  ['paper', { mouse: 'tool', touch: 'tool', pen: 'tool' }, { mouse: 'tool', touch: 'pan', pen: 'tool' }],
]

describe('focusOnPress (#377)', () => {
  for (const [place, before, after] of TABLE) {
    for (const input of INPUTS) {
      it(`${place} · ${input}: ${before[input]} / 펜 뒤 ${after[input]}`, () => {
        expect(focusOnPress(place, input, false)).toBe(before[input])
        expect(focusOnPress(place, input, true)).toBe(after[input])
      })
    }
  }

  it('어느 곳·입력에서도 초점이 갈 곳이 있다(테두리는 그 상자 편집기)', () => {
    for (const [place] of TABLE) for (const input of INPUTS) expect(focusOnPress(place, input, false)).not.toBe('pan')
    expect(focusOnPress('frame', 'mouse', false)).toBe('nearest')
  })
})

describe('caretPoint (#377): 테두리 +1·+2px를 누르면 보기 회전과 상관없이 그 상자 글 자리 안의 점을 고른다', () => {
  // 상자 바깥 테두리(장 px)와 편집기·글 자리: 테두리 2, 편집기 좌우 여백 6(boxHandles TEXT_INSET)
  const outer = { left: 400, top: 300, width: 240, height: 44 }
  const border = 2
  const editor = { left: outer.left + border, top: outer.top + border, right: outer.left + outer.width - border, bottom: outer.top + outer.height - border }
  const text = { left: outer.left + TEXT_INSET, top: editor.top, right: outer.left + outer.width - TEXT_INSET, bottom: editor.bottom }
  const midX = outer.left + outer.width / 2
  const midY = outer.top + outer.height / 2
  const presses = (d: number) => [
    { side: '왼쪽', p: { x: outer.left + d, y: midY } },
    { side: '오른쪽', p: { x: outer.left + outer.width - d, y: midY } },
    { side: '위', p: { x: midX, y: outer.top + d } },
    { side: '아래', p: { x: midX, y: outer.top + outer.height - d } },
    { side: '왼쪽 위 귀퉁이', p: { x: outer.left + d, y: outer.top + d } },
  ]

  for (const rotation of ROTATIONS) {
    for (const scale of [0.24, 1, 2]) {
      for (const d of [1, 2]) {
        for (const { side, p } of presses(d)) {
          it(`${rotation}° · 배율 ${scale} · ${side} +${d}px`, () => {
            const view = { rotation, mirror: false }
            const corners = [
              pageToDisplay(view, { x: editor.left, y: editor.top }, scale),
              pageToDisplay(view, { x: editor.right, y: editor.bottom }, scale),
            ]
            const rect = {
              left: Math.min(corners[0].x, corners[1].x),
              right: Math.max(corners[0].x, corners[1].x),
              top: Math.min(corners[0].y, corners[1].y),
              bottom: Math.max(corners[0].y, corners[1].y),
            }
            const pressed = pageToDisplay(view, p, scale)
            const c = caretPoint(pressed, rect, (TEXT_INSET - border + 1) * scale)
            const back = displayToPage(view, c.x, c.y, scale)
            expect(back.x).toBeGreaterThanOrEqual(text.left)
            expect(back.x).toBeLessThanOrEqual(text.right)
            expect(back.y).toBeGreaterThanOrEqual(text.top)
            expect(back.y).toBeLessThanOrEqual(text.bottom)
          })
        }
      }
    }
  }

  it('이미 편집기 안을 누른 점은 그대로 둔다', () => {
    expect(caretPoint({ x: 50, y: 20 }, { left: 0, top: 0, right: 100, bottom: 40 }, 7)).toEqual({ x: 50, y: 20 })
  })

  it('편집기가 들일 거리보다 좁으면 가운데로', () => {
    expect(caretPoint({ x: 0, y: 0 }, { left: 0, top: 0, right: 10, bottom: 8 }, 7)).toEqual({ x: 5, y: 4 })
  })
})
