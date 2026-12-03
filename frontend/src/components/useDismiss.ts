import { useEffect, type RefObject } from 'react'
import { onOutsidePress } from './outsidePress'

/** 열린 팝오버를 바깥을 누르거나, 초점이 바깥으로 가거나(#443-31), Escape로 닫는다. ref는 팝오버와 그 버튼을 감싼 요소.
 * Escape로 닫을 때만 다르게 해야 하면(초점 돌리기) escape를 준다. */
export function useDismiss(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  close: () => void,
  escape: () => void = close,
): void {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') escape()
    }
    const onFocus = (e: FocusEvent) => {
      const box = ref.current
      const target = e.target as Node
      // 묶음을 품은 것으로 가는 초점은 창 안을 누른 것일 수 있다
      if (box && !box.contains(target) && !target.contains(box)) close()
    }
    const offPress = onOutsidePress((t) => ref.current?.contains(t) ?? false, close)
    window.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocus)
    return () => {
      offPress()
      document.removeEventListener('focusin', onFocus)
      window.removeEventListener('keydown', onKey)
    }
  }, [ref, open, close, escape])
}
