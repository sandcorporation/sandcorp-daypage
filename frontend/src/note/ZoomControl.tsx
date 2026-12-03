export type Zoom = 'fit' | number

const STEPS = [0.35, 0.5, 0.75, 1, 1.5, 2]

/** 다음 배율. 맞춤 배율에서 출발해 정해진 단계로 오르내린다. */
export function stepZoom(current: number, direction: 1 | -1): number {
  if (direction > 0) return STEPS.find((s) => s > current + 0.001) ?? STEPS[STEPS.length - 1]
  return [...STEPS].reverse().find((s) => s < current - 0.001) ?? STEPS[0]
}

type Props = { scale: number; zoom: Zoom; onZoom: (zoom: Zoom) => void }

export function ZoomControl({ scale, zoom, onZoom }: Props) {
  const atMin = scale <= STEPS[0]
  const atMax = scale >= STEPS[STEPS.length - 1]
  const percent = `${Math.round(scale * 100)}%`
  return (
    <div className="zoom-control" role="group" aria-label="확대·축소">
      {/* 끝에 닿아도 disabled를 쓰지 않는다: 누르던 초점이 body로 빠진다 */}
      <button type="button" aria-label="축소" onClick={() => atMin || onZoom(stepZoom(scale, -1))} aria-disabled={atMin || undefined}>
        −
      </button>
      <button type="button" aria-label={`${percent} — 폭에 맞추기`} title="폭에 맞추기" aria-pressed={zoom === 'fit'} onClick={() => onZoom('fit')}>
        {percent}
      </button>
      <button
        type="button"
        aria-label="확대"
        onClick={() => atMax || onZoom(stepZoom(scale, 1))}
        aria-disabled={atMax || undefined}
      >
        +
      </button>
    </div>
  )
}
