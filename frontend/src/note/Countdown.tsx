import { useEffect, useState } from 'react'
import { formatCountdown, millisUntil } from './time'

type Props = {
  /** 장이 봉인되는 순간(ISO) */
  until: string
  /** 서버 시각 - 브라우저 시각(ms). 브라우저 시계가 틀려도 서버 기준으로 센다. */
  clockOffset: number
}

/** 이만큼(ms) 안으로 남으면 눈에 띄는 색으로 알린다. 그 전에는 늘 빨갛지 않게 차분한 색 */
export const SOON_MS = 60 * 60 * 1000

export function Countdown({ until, clockOffset }: Props) {
  const [now, setNow] = useState(() => Date.now() + clockOffset)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() + clockOffset), 1000)
    return () => window.clearInterval(timer)
  }, [clockOffset])

  const left = millisUntil(until, now)
  // 앞말은 좁은 머리말(721~1023)에서 눈에서만 숨긴다: 낭독기는 늘 「새 페이지까지 hh:mm:ss」로 읽는다(#438)
  return (
    <span className={left < SOON_MS ? 'countdown is-soon' : 'countdown'}>
      <span className="countdown-label">새 페이지까지 </span>
      {/* 앞말을 숨기는 폭에서 숫자가 무엇인지 보이는 표시(#452) */}
      <span className="countdown-icon" title="새 페이지까지" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M3 1.5h6M3 10.5h6M3.5 1.5c0 2.5 2.5 3 2.5 4.5s-2.5 2-2.5 4.5M8.5 1.5c0 2.5-2.5 3-2.5 4.5s2.5 2 2.5 4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </span>
      {formatCountdown(left)}
    </span>
  )
}
