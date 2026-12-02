import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'

/** 화면에서 이보다 작은 상자는 손잡이가 사진을 가리므로 밖에 둔다(#425-11) */
const SMALL_WIDTH = 96
const SMALL_HEIGHT = 80
/** 손잡이의 화면 크기(note.css의 .photo-grip·.photo-remove·.photo-handle과 같다) */
const GRIP = { width: 28, height: 36 }
const REMOVE = { width: 32, height: 32 }
const HANDLE = { width: 22, height: 22 }

export type Spot = { left: number; top: number }

/**
 * 작은 상자의 손잡이 자리(상자 왼쪽 위에서 잰 화면 px, 크면 null = CSS의 상자 안 귀퉁이).
 * 세 귀퉁이 바깥에 두고, 장 밖으로 나가 잘리는 쪽은 장 안으로 당긴다.
 */
export function handleSpots(r: { x: number; y: number; width: number; height: number }, scale: number): { grip: Spot; remove: Spot; handle: Spot } | null {
  const width = r.width * scale
  const height = r.height * scale
  if (width >= SMALL_WIDTH && height >= SMALL_HEIGHT) return null
  const [atX, atY] = [r.x * scale, r.y * scale]
  const clampX = (left: number, w: number) => Math.min(Math.max(left, -atX), PAGE_WIDTH * scale - atX - w)
  const clampY = (top: number, h: number) => Math.min(Math.max(top, -atY), PAGE_HEIGHT * scale - atY - h)
  const grip: Spot = { left: clampX(-GRIP.width, GRIP.width), top: clampY(-GRIP.height, GRIP.height) }
  // 장 끝에서 당겨진 손잡이끼리 겹치지 않게: 빼기는 옮기기의 오른쪽, 크기는 빼기의 아래
  const remove: Spot = {
    left: clampX(Math.max(width, grip.left + GRIP.width), REMOVE.width),
    top: clampY(-REMOVE.height, REMOVE.height),
  }
  grip.left = Math.min(grip.left, remove.left - GRIP.width)
  const handle: Spot = {
    left: clampX(Math.max(width, remove.left), HANDLE.width),
    top: clampY(Math.max(height, remove.top + REMOVE.height), HANDLE.height),
  }
  remove.top = Math.min(remove.top, handle.top - REMOVE.height)
  return { grip, remove, handle }
}
