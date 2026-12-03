/**
 * 펜 전용 모드: 펜(스타일러스)을 쓰는 동안 손가락은 그리지 않고 스크롤만 한다.
 * 손바닥이 종이에 닿아도 선이 생기지 않고, 손가락 하나로 페이지를 넘긴다(Procreate·GoodNotes 방식).
 */
export type PenOnlyMode = 'auto' | 'on' | 'off'

// 저장 값(id)은 옛 설정이 그대로 읽히도록 auto/on/off 를 유지하고, 보이는 글(name)만 손가락 기준으로 쓴다.

export const PEN_ONLY_MODES: { id: PenOnlyMode; name: string; desc: string }[] = [
  { id: 'auto', name: '자동', desc: '펜을 쓰면 손가락은 스크롤만 해요' },
  { id: 'on', name: '스크롤만', desc: '손가락은 늘 스크롤만' },
  { id: 'off', name: '그리기', desc: '손가락으로도 그려요' },
]

export const DEFAULT_PEN_ONLY: PenOnlyMode = 'auto'

export function isPenOnlyMode(v: unknown): v is PenOnlyMode {
  return PEN_ONLY_MODES.some((m) => m.id === v)
}

/** 지금 손가락이 그리지 않고 스크롤만 해야 하는지. penSeen은 이번 방문에서 펜 입력을 본 적이 있는지. */
export function fingerScrollsOnly(mode: PenOnlyMode, penSeen: boolean): boolean {
  if (mode === 'on') return true
  if (mode === 'off') return false
  return penSeen
}

/** 누른 곳: 글 상자·사진의 손잡이(폭·⠿·사진 옮기기·크기)인가, 그 밖의 지면인가 */
export type PressOn = 'handle' | 'paper'
/** 누르기가 하는 일: 화면 옮기기 / 손잡이 끌기 / 지면 도구(그리기·지우기 등)에 맡기기 */
export type PressAction = 'pan' | 'drag' | 'tool'

/**
 * 누르기 하나가 무엇을 하는지(#357). 손잡이(TextLayer·PhotoLayer)와 지면(PageView)이 같은 판정을 읽는다.
 * 손가락이 화면만 옮기는 동안(펜 감지 뒤·펜 전용 켬)에는 손잡이 위의 손가락도 화면만 옮긴다 —
 * 손잡이도 같이 끌면 화면이 손가락을 따라 움직인 만큼 폭이 거꾸로 바뀐다.
 */
export function pressAction(pointerType: string, fingerScrolls: boolean, on: PressOn): PressAction {
  if (pointerType === 'touch' && fingerScrolls) return 'pan'
  return on === 'handle' ? 'drag' : 'tool'
}
