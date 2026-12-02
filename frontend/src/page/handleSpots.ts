import { PAGE_HEIGHT, PAGE_WIDTH } from './geometry'

/** 손잡이의 화면 크기(note.css의 .photo-grip·.photo-remove·.photo-handle과 같다) */
const GRIP = { width: 28, height: 36 }
const REMOVE = { width: 32, height: 32 }
const HANDLE = { width: 22, height: 22 }

/**
 * 고른 사진 테두리의 두께(장 좌표, 화면 2px 이하). 손잡이의 CSS 자리는 테두리 안쪽에서 재므로 바깥 자리에서 이만큼 뺀다.
 * 브라우저가 테두리를 정수 px로 내리므로 미리 내려 두 값이 어긋나지 않게 한다(#434-14).
 */
export const frameBorder = (scale: number) => Math.max(1, Math.floor(2 / scale))

export type Spot = { left: number; top: number }

/**
 * 손잡이 자리(상자 왼쪽 위에서 잰 화면 px). 장 안에 상자를 덮지 않는 자리가 있으면 언제나 상자 밖이고(#443),
 * 없을 때만 null = CSS의 상자 안 귀퉁이(반투명).
 * 세 귀퉁이 바깥에 두고, 장 밖으로 나가 잘리는 쪽은 장 안으로 당긴다. 당기다 상자를 덮게 되면(장 귀퉁이) 셋을 아래나 위에 한 줄로,
 * 그것도 안 되면 옆에 한 칸씩 세운다(#428).
 */
export function handleSpots(r: { x: number; y: number; width: number; height: number }, scale: number): { grip: Spot; remove: Spot; handle: Spot } | null {
  const width = r.width * scale
  const height = r.height * scale
  const [atX, atY] = [r.x * scale, r.y * scale]
  const clampX = (left: number, w: number) => Math.min(Math.max(left, -atX), PAGE_WIDTH * scale - atX - w)
  const clampY = (top: number, h: number) => Math.min(Math.max(top, -atY), PAGE_HEIGHT * scale - atY - h)
  const covers = (spot: Spot, size: { width: number; height: number }) =>
    spot.left < width && spot.left + size.width > 0 && spot.top < height && spot.top + size.height > 0
  const clear = (s: { grip: Spot; remove: Spot; handle: Spot }) => !covers(s.grip, GRIP) && !covers(s.remove, REMOVE) && !covers(s.handle, HANDLE)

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
  if (clear({ grip, remove, handle })) return { grip, remove, handle }

  // 아래에 자리가 있으면 상자 바로 아래, 없으면 바로 위
  const below = atY + height + GRIP.height <= PAGE_HEIGHT * scale
  const left = clampX(0, GRIP.width + REMOVE.width + HANDLE.width)
  const at = (x: number, h: number): Spot => ({ left: x, top: clampY(below ? height : -h, h) })
  const row = {
    grip: at(left, GRIP.height),
    remove: at(left + GRIP.width, REMOVE.height),
    handle: at(left + GRIP.width + REMOVE.width, HANDLE.height),
  }
  if (clear(row)) return row

  // 오른쪽에 자리가 있으면 상자 바로 오른쪽, 없으면 바로 왼쪽
  const right = atX + width + REMOVE.width <= PAGE_WIDTH * scale
  const top = clampY(0, GRIP.height + REMOVE.height + HANDLE.height)
  const beside = (y: number, w: number): Spot => ({ left: clampX(right ? width : -w, w), top: y })
  const column = {
    grip: beside(top, GRIP.width),
    remove: beside(top + GRIP.height, REMOVE.width),
    handle: beside(top + GRIP.height + REMOVE.height, HANDLE.width),
  }
  return clear(column) ? column : null
}
