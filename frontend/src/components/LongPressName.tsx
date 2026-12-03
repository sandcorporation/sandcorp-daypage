import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** 이 시간 넘게 누르고 있으면 길게 누름으로 본다 */
export const LONG_PRESS_MS = 450
/** 말풍선이 떠 있는 시간 */
export const BUBBLE_MS = 1800
/** 누른 채 이만큼 움직이면 길게 누름이 아니다(끌기·스크롤) */
const MOVE_SLOP = 10

/** 말없이 아이콘만 보이는 단추를 찾는 범위: 폰 머리 오른쪽 줄과 아래 알약 */
const ROOTS = '.note-header-right, .bottom-area'

/**
 * 이 단추가 아이콘만 보이는지. 마우스가 없는 폰에서는 title 툴팁이 뜨지 않으니, 보이는 글자 없이
 * 이름(title·aria-label)만 가진 단추의 이름을 길게 눌러 알려 준다.
 */
function iconOnlyName(el: Element): string | null {
  const name = el.getAttribute('title') ?? el.getAttribute('aria-label')
  if (!name) return null
  const visible = Array.from(el.childNodes).some(
    (n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim(),
  ) || Array.from(el.querySelectorAll('span:not(.btn-caption)')).some((s) => {
    // 아이콘 밑 9px 이름(.btn-caption)은 「공유」처럼 줄인 말이라 길게 누르면 온 이름을 그대로 알려 준다(#452)
    const style = getComputedStyle(s)
    return !!s.textContent?.trim() && style.display !== 'none' && style.position !== 'absolute'
  })
  return visible ? null : name
}

type Bubble = { text: string; left: number; top: number; below: boolean }

/**
 * 폰에서 아이콘 단추·참여자 얼굴을 길게 누르면 그 이름을 말풍선으로 보인다(#415-12, #425-12). 손가락(touch)만 다루고,
 * 말풍선을 띄운 누르기가 끝날 때 오는 클릭은 삼켜 단추가 눌리지 않게 한다.
 */
export function LongPressName() {
  const [bubble, setBubble] = useState<Bubble | null>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  // 그린 폭을 재서 단추 가운데에 맞추되 화면 양쪽 8px 안으로 가둔다
  useLayoutEffect(() => {
    const el = bubbleRef.current
    if (!el || !bubble) return
    const width = el.offsetWidth
    el.style.left = `${Math.min(Math.max(bubble.left - width / 2, 8), window.innerWidth - width - 8)}px`
  }, [bubble])

  useEffect(() => {
    let timer: number | undefined
    let hide: number | undefined
    let start: { x: number; y: number; target: Element } | null = null
    let shownFor: Element | null = null
    // 말풍선을 띄우며 우리가 초점을 준 단추. 사라질 때 거두어 테두리가 이전 아이콘에 남지 않게 한다(#420-12)
    let focused: HTMLElement | null = null
    const clear = () => {
      window.clearTimeout(timer)
      timer = undefined
      start = null
    }
    const dismiss = () => {
      window.clearTimeout(hide)
      if (focused && document.activeElement === focused) focused.blur()
      focused = null
      setBubble(null)
    }
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return
      // 클릭이 오지 않은 채 남은 표시가 다음 누르기를 삼키지 않게 한다
      shownFor = null
      dismiss()
      const target = (e.target as Element | null)?.closest('button, a[href]')
      if (!target || !target.closest(ROOTS)) return
      // 글자가 있어도 뜻을 모르는 것(참여자 얼굴)은 data-press-name 으로 이름을 준다(#425-12)
      const named = (e.target as Element).closest<HTMLElement>('[data-press-name]')
      const text = named?.dataset.pressName ?? iconOnlyName(target)
      if (!text) return
      start = { x: e.clientX, y: e.clientY, target }
      timer = window.setTimeout(() => {
        const rect = (named ?? target).getBoundingClientRect()
        const below = rect.top < window.innerHeight / 2
        shownFor = target
        // 길게 누르면 브라우저가 초점을 옮기지 않아 앞서 누른 아이콘에 테두리가 남는다. 지금 말풍선의 아이콘으로 옮긴다
        if (target instanceof HTMLElement) {
          target.focus({ preventScroll: true })
          focused = target
        }
        setBubble({ text, left: rect.left + rect.width / 2, top: below ? rect.bottom : rect.top, below })
        hide = window.setTimeout(dismiss, BUBBLE_MS)
        timer = undefined
      }, LONG_PRESS_MS)
    }
    const onMove = (e: PointerEvent) => {
      if (start && timer !== undefined && Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_SLOP) clear()
    }
    const onUp = () => {
      if (timer !== undefined) clear()
    }
    // 길게 눌러 말풍선을 띄운 단추는 손을 뗄 때의 클릭·메뉴를 받지 않는다
    const onClick = (e: MouseEvent) => {
      if (!shownFor) return
      const hit = (e.target as Element | null)?.closest('button, a[href]')
      const swallow = hit === shownFor
      shownFor = null
      if (swallow) {
        e.preventDefault()
        e.stopPropagation()
      }
    }
    const onMenu = (e: Event) => {
      if (shownFor || timer !== undefined) e.preventDefault()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('pointermove', onMove, true)
    document.addEventListener('pointerup', onUp, true)
    document.addEventListener('pointercancel', clear, true)
    document.addEventListener('click', onClick, true)
    document.addEventListener('contextmenu', onMenu, true)
    return () => {
      clear()
      window.clearTimeout(hide)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('pointerup', onUp, true)
      document.removeEventListener('pointercancel', clear, true)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('contextmenu', onMenu, true)
    }
  }, [])

  if (!bubble) return null
  return (
    <div
      ref={bubbleRef}
      className="name-bubble"
      data-below={bubble.below || undefined}
      aria-hidden="true"
      style={{ top: bubble.top }}
    >
      {bubble.text}
    </div>
  )
}
