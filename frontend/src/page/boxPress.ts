import { pressAction } from './penOnly'

/**
 * 글씨·선택 도구로 글 상자 근처를 누른 곳(#377). `frame`은 편집기 밖의 상자 테두리·여백(쓰는 이 이름표·글자 수 등 상자 안의 다른 것 포함).
 * `grip`은 ⠿, `width-handle`은 폭 손잡이(넓힌 누르는 영역 포함), `paper`는 상자 밖 지면.
 */
export type BoxPressPlace = 'editor' | 'frame' | 'grip' | 'width-handle' | 'paper'
export type BoxPressInput = 'mouse' | 'touch' | 'pen'

/**
 * 누른 뒤 초점이 갈 곳.
 * - `editor`: 편집기가 스스로 초점을 받고 누른 자리에 커서를 둔다(브라우저 기본 동작)
 * - `nearest`: 그 상자 편집기에 초점을 주고 누른 자리에서 가장 가까운 글자 자리에 커서를 둔다
 * - `handle`: 손잡이가 끌기·서식을 맡는다(초점을 가져가지 않는다)
 * - `tool`: 지면 도구가 맡는다(글씨 도구면 그 자리에 새 상자)
 * - `pan`: 화면만 옮긴다(펜을 쓴 뒤의 손가락)
 *
 * 어느 쪽이든 「초점이 아무 데도 없어 친 글이 사라지는」 곳은 없다. 상자 테두리를 눌렀을 때 초점이 body로 가 친 글이 사라졌다(#377).
 * 장 좌표로 판정하므로 보기 회전과 상관없다.
 */
export type BoxPressFocus = 'editor' | 'nearest' | 'handle' | 'tool' | 'pan'

export function focusOnPress(place: BoxPressPlace, input: BoxPressInput, fingerScrolls: boolean): BoxPressFocus {
  if (place === 'grip' || place === 'width-handle') return pressAction(input, fingerScrolls, 'handle') === 'pan' ? 'pan' : 'handle'
  if (place === 'editor') return 'editor'
  if (pressAction(input, fingerScrolls, 'paper') === 'pan') return 'pan'
  return place === 'frame' ? 'nearest' : 'tool'
}

type Pt = { x: number; y: number }
type Rect = { left: number; top: number; right: number; bottom: number }

/**
 * 누른 요소가 편집기 안이어도 누른 점이 편집기 사각형(화면 px) 밖이면 테두리·여백(`frame`)으로 본다(#383).
 * 글꼴 위·아래 높이가 줄 높이보다 커 글 줄(P)의 맞는 영역이 편집기 위·아래로 몇 px 넘친다. 그 띠(상자 위 테두리 등)를 누르면
 * 브라우저는 P를 돌려주고, 기본 동작은 커서를 줄 맨 앞에 둔다. 아래 테두리처럼 누른 자리에서 가장 가까운 글자 자리로 가게 한다.
 * 편집기 사각형 경계는 안으로 친다(반열린 구간이 아니다: 편집기 끝 1px 누름은 편집기 몫).
 */
export function pressPlace(hit: BoxPressPlace, p: Pt, editor: Rect | null): BoxPressPlace {
  if (hit !== 'editor' || !editor) return hit
  return p.x >= editor.left && p.x <= editor.right && p.y >= editor.top && p.y <= editor.bottom ? 'editor' : 'frame'
}

/**
 * 테두리·여백을 누른 자리(화면 px)를 편집기 글 자리 안으로 끌어들인 점: 이 점에서 가장 가까운 글자 자리에 커서를 둔다.
 * `rect`는 편집기의 화면 사각형(보기를 90° 단위로 돌려도 축에 맞는 사각형), `inset`은 안쪽으로 들일 거리(화면 px, 글 여백).
 */
export function caretPoint(p: Pt, rect: Rect, inset: number): Pt {
  const inside = (v: number, lo: number, hi: number) => {
    const a = Math.min(lo + inset, (lo + hi) / 2)
    const b = Math.max(hi - inset, (lo + hi) / 2)
    return Math.min(Math.max(v, a), b)
  }
  return { x: inside(p.x, rect.left, rect.right), y: inside(p.y, rect.top, rect.bottom) }
}

/**
 * 손잡이(⠿·폭)를 누른 자리(#383).
 * - `border`: 손잡이가 덮은 이 상자 자신의 사각형 안(테두리·여백). 폭 손잡이 몸은 상자 오른쪽 끝 안쪽에서 시작하고(boxHandleLayout `inset`),
 *   바깥에 선 ⠿도 테두리에 1~2px 걸친다. 마우스를 올리면 손잡이가 떠 그 테두리 누름을 가져갔다
 * - `body`: 보이는 손잡이의 나머지(상자 밖)
 * - `widened`: 폭 손잡이의 넓힌 누르는 영역(note.css `.textbox-handle::before`, #337)에만 걸린 자리. 가상 요소라 손잡이 사각형에 들지 않는다
 * 사각형은 화면 px(보기를 90° 단위로 돌려도 축에 맞는 사각형). 상자 안에 선 ⠿(`inside`)는 상자 사각형을 견주지 않는다(`box` 없음): 그 ⠿ 자체가 상자 안에 있다.
 */
export type HandleZone = 'border' | 'body' | 'widened'

const inRect = (p: Pt, r: Rect) => p.x >= r.left && p.x < r.right && p.y >= r.top && p.y < r.bottom

export function handleZone(p: Pt, body: Rect, box?: Rect): HandleZone {
  if (box && inRect(p, box)) return 'border'
  return inRect(p, body) ? 'body' : 'widened'
}

/**
 * 손잡이 누름이 하는 일(#383, 손잡이 꼴 #337→#342→#349→#360→#368→#376).
 * - `drag`: 끈다(⠿는 옮기기, 폭 손잡이는 폭)
 * - `paper`: 손잡이가 아닌 지면 누름으로 넘긴다(지면 도구가 맡는다: 글씨 도구면 그 자리에 새 상자). 누르는 순간 정한다
 * - `new-box`: 끌지 않고 뗀 톡이다. 뗀 자리에 새 상자를 만든다
 * - `focus`: 이 상자 편집기에 초점을 주고 누른 자리에서 가장 가까운 글자 자리에 커서를 둔다(#377 테두리 누름과 같다)
 * - `format`: 서식 막대를 열고 닫는다(⠿ 톡)
 * - `keep`: 아무것도 하지 않는다(쓰던 상자에 초점이 남는다)
 *
 * 넓힌 영역은 손가락으로 잡으라고 둔 것이다(#337). 마우스는 보이는 손잡이를 정확히 짚으니 넓힌 영역을 지면으로 본다:
 * 방금 쓴 상자 오른쪽 몇 px의 「눈으로는 빈 곳」을 눌러 새 상자를 만드는 흐름(표처럼 칸을 나란히)이 손잡이에 막히지 않는다.
 * 펜·손가락은 넓힌 영역으로 끄는 길을 그대로 두고, 끌지 않고 뗀 톡만 글씨 도구에서 새 상자로 바꾼다
 * (손가락 크기 영역을 줄이면 #337 잡기가 다시 어려워진다).
 * 끌지 않고 뗀 톡은 「초점이 아무 데도 없어 친 글이 사라지는」 곳이 없게 한다(#377): 테두리 위는 그 상자 편집기로,
 * 쓰지 않는 상자의 폭 손잡이도 그 상자 편집기로 간다. 선택 도구는 글을 쓰는 도구가 아니라 톡이 초점을 옮기지 않는다(⠿ 톡의 서식 막대는 그대로).
 * 손가락이 화면만 옮기는 동안(pressAction `pan`)은 이 판정 전에 화면 옮기기로 간다.
 */
export type HandlePress = 'drag' | 'paper' | 'new-box' | 'focus' | 'format' | 'keep'

export type HandlePressInput = {
  handle: 'grip' | 'width'
  input: BoxPressInput
  zone: HandleZone
  dragged: boolean
  tool: 'text' | 'select'
  /** 이 상자를 쓰는 중이다(편집기에 초점) */
  editing: boolean
}

export function handlePress(s: HandlePressInput): HandlePress {
  // ⠿에는 넓힌 영역이 없다
  const zone = s.handle === 'grip' && s.zone === 'widened' ? 'body' : s.zone
  if (zone === 'widened' && s.input === 'mouse') return 'paper'
  if (s.dragged) return 'drag'
  if (s.tool === 'select') return s.handle === 'grip' ? 'format' : 'keep'
  if (zone === 'widened') return 'new-box'
  if (zone === 'border') return 'focus'
  if (s.handle === 'grip') return 'format'
  if (!s.editing) return 'focus'
  // 쓰는 상자의 폭 손잡이 몸(상자 밖 부분)을 마우스로 끌지 않고 누른 것: 폭 손잡이는 끌어야 일을 하니 그 아래 지면을 누른 것으로 본다.
  // 100%에서 몸은 상자 오른쪽 -2~+10px에 서서 「오른쪽 8px 빈 곳」 누름이 몸에 걸린다(#383). 펜·손가락은 보이는 손잡이 톡을 그대로 둔다
  return s.input === 'mouse' ? 'new-box' : 'keep'
}

/** 손잡이가 지면으로 넘긴 누름(`paper`). 지면(PageView)은 `[data-page-ui]` 위의 누름을 건너뛰지만 이 누름은 지면 도구에 맡긴다 */
const toPaper = new WeakSet<Event>()

export function passToPaper(e: Event): void {
  toPaper.add(e)
}

export function passedToPaper(e: Event): boolean {
  return toPaper.has(e)
}
