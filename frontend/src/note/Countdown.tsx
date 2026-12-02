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
  return <span className={left < SOON_MS ? 'countdown is-soon' : 'countdown'}>새 페이지까지 {formatCountdown(left)}</span>
}
