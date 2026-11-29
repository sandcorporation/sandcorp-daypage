import { createContext, useContext } from 'react'
import { VIEW_IDENTITY, type ViewTransform } from './viewTransform'

/** PageView가 아래 레이어(글 상자·사진)에 알리는 지금의 보기 변환 */
export const ViewContext = createContext<ViewTransform>(VIEW_IDENTITY)

export function usePageViewTransform(): ViewTransform {
  return useContext(ViewContext)
}

/** PageView가 아래 레이어에 알리는 「손가락은 화면만 옮기는지」(펜 감지 뒤·펜 전용 켬). 손잡이가 pressAction에 넘긴다(#357). */
export const FingerScrollsContext = createContext(false)

export function useFingerScrolls(): boolean {
  return useContext(FingerScrollsContext)
}
