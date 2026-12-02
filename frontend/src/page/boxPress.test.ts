import { describe, expect, it } from 'vitest'
import { caretPoint, focusOnPress, handlePress, handleZone, pressPlace, type BoxPressFocus, type BoxPressInput, type BoxPressPlace, type HandlePress, type HandleZone } from './boxPress'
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

// #383 손잡이 누름: 손잡이 × 입력 × 자리 × 끌기 × 도구 × 쓰는 중 → 하는 일. 열은 [도구·쓰는 중] 넷: 글씨·쓰는 중 / 글씨·쓰지 않음 / 선택·쓰는 중 / 선택·쓰지 않음.
// 끌기 줄은 마우스 넓힌 영역(누르는 순간 지면) 말고는 모두 drag다. 아래 표는 끌지 않고 뗀 톡.
type Row = [HandlePress, HandlePress, HandlePress, HandlePress]
const TAP: Record<'grip' | 'width', Record<HandleZone, Record<BoxPressInput, Row>>> = {
  width: {
    // 보이는 폭 손잡이 몸(상자 밖): 쓰는 상자는 그대로(마우스는 그 자리에 새 상자: 100%에서 「오른쪽 +8px」이 몸에 걸린다),
    // 쓰지 않는 상자는 그 상자 편집기로(친 글이 사라지지 않는다)
    body: {
      mouse: ['new-box', 'focus', 'keep', 'keep'],
      pen: ['keep', 'focus', 'keep', 'keep'],
      touch: ['keep', 'focus', 'keep', 'keep'],
    },
    // 손잡이가 덮은 상자 테두리(오른쪽 끝 안쪽 1·2px): #377 테두리 누름처럼 그 상자 편집기로
    border: {
      mouse: ['focus', 'focus', 'keep', 'keep'],
      pen: ['focus', 'focus', 'keep', 'keep'],
      touch: ['focus', 'focus', 'keep', 'keep'],
    },
    // 넓힌 영역에만 걸린 자리: 마우스는 지면, 펜·손가락 톡은 글씨 도구에서 새 상자
    widened: {
      mouse: ['paper', 'paper', 'paper', 'paper'],
      pen: ['new-box', 'new-box', 'keep', 'keep'],
      touch: ['new-box', 'new-box', 'keep', 'keep'],
    },
  },
  grip: {
    body: {
      mouse: ['format', 'format', 'format', 'format'],
      pen: ['format', 'format', 'format', 'format'],
      touch: ['format', 'format', 'format', 'format'],
    },
    // 바깥 ⠿가 걸친 상자 테두리(왼쪽 +1px 등): 서식 막대 대신 그 상자 편집기로, 누른 자리에서 가장 가까운 글자 자리(왼쪽이면 글 처음)
    border: {
      mouse: ['focus', 'focus', 'format', 'format'],
      pen: ['focus', 'focus', 'format', 'format'],
      touch: ['focus', 'focus', 'format', 'format'],
    },
    // ⠿에는 넓힌 영역이 없다: 몸과 같다
    widened: {
      mouse: ['format', 'format', 'format', 'format'],
      pen: ['format', 'format', 'format', 'format'],
      touch: ['format', 'format', 'format', 'format'],
    },
  },
}
const COLUMNS = [
  { tool: 'text', editing: true },
  { tool: 'text', editing: false },
  { tool: 'select', editing: true },
  { tool: 'select', editing: false },
] as const

describe('handlePress (#383)', () => {
  for (const handle of ['grip', 'width'] as const)
    for (const zone of ['body', 'border', 'widened'] as const)
      for (const input of INPUTS)
        COLUMNS.forEach(({ tool, editing }, c) => {
          const tap = TAP[handle][zone][input][c]
          const drag = handle === 'width' && zone === 'widened' && input === 'mouse' ? 'paper' : 'drag'
          it(`${handle} · ${zone} · ${input} · ${tool}${editing ? '·쓰는 중' : ''}: 톡 ${tap} / 끌기 ${drag}`, () => {
            expect(handlePress({ handle, zone, input, tool, editing, dragged: false })).toBe(tap)
            expect(handlePress({ handle, zone, input, tool, editing, dragged: true })).toBe(drag)
          })
        })

  // 불변식: 글씨 도구에서 끌지 않고 뗀 톡은 어디서도 「초점이 아무 데도 없는」 곳으로 가지 않는다.
  // 쓰는 중이 아니면 keep은 없다(그 상자 편집기·새 상자·지면·서식 막대 가운데 하나로 초점이 간다)
  it('글씨 도구·쓰지 않는 상자의 톡은 keep이 없다', () => {
    for (const handle of ['grip', 'width'] as const)
      for (const zone of ['body', 'border', 'widened'] as const)
        for (const input of INPUTS) expect(handlePress({ handle, zone, input, tool: 'text', editing: false, dragged: false })).not.toBe('keep')
  })

  it('마우스의 넓힌 영역은 누르는 순간 정한다: 끌기·도구·쓰는 중과 상관없이 지면', () => {
    for (const dragged of [false, true])
      for (const tool of ['text', 'select'] as const)
        for (const editing of [false, true]) expect(handlePress({ handle: 'width', zone: 'widened', input: 'mouse', tool, editing, dragged })).toBe('paper')
  })
})

describe('handleZone (#383): 상자 사각형 안이면 border, 보이는 손잡이 사각형 안이면 body, 밖이면 widened', () => {
  // 화면 px. 손잡이 12×30이 상자 오른쪽 끝(200)에서 4px 안쪽부터 선다. 오른쪽·아래 끝은 사각형 밖(브라우저 눌림 판정처럼 반열린 구간)
  const box = { left: 100, top: 50, right: 200, bottom: 80 }
  const body = { left: 196, top: 50, right: 208, bottom: 80 }
  const cases: [string, { x: number; y: number }, HandleZone][] = [
    ['상자 오른쪽 끝 -1', { x: 199, y: 65 }, 'border'],
    ['상자 오른쪽 끝 -2', { x: 198, y: 65 }, 'border'],
    ['상자 오른쪽 끝(밖) = 손잡이 몸', { x: 200, y: 65 }, 'body'],
    ['손잡이 오른쪽 끝(밖)', { x: 208, y: 65 }, 'widened'],
    ['상자 오른쪽 +8', { x: 208, y: 65 }, 'widened'],
    ['상자 오른쪽 +20', { x: 220, y: 65 }, 'widened'],
    ['손잡이 위 -1', { x: 204, y: 49 }, 'widened'],
  ]
  for (const [name, p, want] of cases) it(`${name} → ${want}`, () => expect(handleZone(p, body, box)).toBe(want))
  it('상자를 견주지 않으면(상자 안 ⠿) 상자 안도 몸이다', () => expect(handleZone({ x: 199, y: 65 }, body)).toBe('body'))
})

// #383 누른 요소 × 누른 점이 편집기 사각형 안인가 → 누른 곳. 글 줄(P)의 맞는 영역은 글꼴 높이만큼 편집기 위·아래로 넘친다:
// 그 띠(상자 위·아래 테두리)에서 맞은 요소가 P여도 테두리(frame)로 보아 focusOnPress가 가장 가까운 글자 자리(nearest)로 보낸다
describe('pressPlace (#383)', () => {
  // 화면 px. 상자 바깥 테두리 위 433.9, 편집기 위 435.2(리뷰에서 잰 값)
  const editor = { left: 100, top: 435.2, right: 340, bottom: 467.2 }
  const cases: [string, BoxPressPlace, { x: number; y: number }, BoxPressPlace][] = [
    ['P · 편집기 안', 'editor', { x: 220, y: 450 }, 'editor'],
    ['P · 편집기 위 끝', 'editor', { x: 220, y: 435.2 }, 'editor'],
    ['P · 위 테두리(상자 위 +0.8)', 'editor', { x: 220, y: 434.7 }, 'frame'],
    ['P · 아래 테두리', 'editor', { x: 220, y: 468 }, 'frame'],
    ['P · 왼쪽 테두리', 'editor', { x: 99, y: 450 }, 'frame'],
    ['P · 오른쪽 테두리', 'editor', { x: 341, y: 450 }, 'frame'],
    ['테두리', 'frame', { x: 220, y: 434.7 }, 'frame'],
    ['⠿', 'grip', { x: 99, y: 450 }, 'grip'],
    ['폭 손잡이', 'width-handle', { x: 341, y: 450 }, 'width-handle'],
  ]
  for (const [name, hit, p, want] of cases)
    it(`${name} → ${want}`, () => {
      expect(pressPlace(hit, p, editor)).toBe(want)
    })

  it('편집기 밖으로 넘친 글 줄 누름은 어느 입력에서도 가장 가까운 글자 자리로 간다(펜 뒤 손가락은 화면 옮기기)', () => {
    const place = pressPlace('editor', { x: 220, y: 434.7 }, editor)
    for (const input of INPUTS) expect(focusOnPress(place, input, false)).toBe('nearest')
  })
})
