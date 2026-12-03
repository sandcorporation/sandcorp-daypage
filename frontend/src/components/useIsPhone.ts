import { useEffect, useState } from 'react'

/** 도구 막대가 가로로 바뀌는 폭(note.css와 같은 값). 이보다 좁으면 창을 아래 시트로 연다. */
export const PHONE_QUERY = '(max-width: 720px)'
/** 폰보다 넓지만 낮아서 세로 도구 막대가 막대 안에서 스크롤하는 화면(note.css와 같은 값, #299) */
export const SHORT_QUERY = '(min-width: 721px) and (max-height: 640px)'

/** 마우스·터치패드가 없는 기기. 키보드 안내(Shift)를 숨긴다(#443-25) */
export const TOUCH_ONLY_QUERY = '(hover: none) and (pointer: coarse)'

function matches(query: string): boolean {
  try {
    return window.matchMedia?.(query).matches ?? false
  } catch {
    return false
  }
}

export function useMediaQuery(query: string): boolean {
  const [matched, setMatched] = useState(() => matches(query))
  useEffect(() => {
    let mq: MediaQueryList | undefined
    try {
      mq = window.matchMedia?.(query)
    } catch {
      return
    }
    if (!mq) return
    const update = () => setMatched(mq!.matches)
    update()
    mq.addEventListener?.('change', update)
    return () => mq!.removeEventListener?.('change', update)
  }, [query])
  return matched
}

export function useIsPhone(): boolean {
  return useMediaQuery(PHONE_QUERY)
}
