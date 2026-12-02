import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { onOutsidePress } from './outsidePress'
import { placePopover, type PopoverSide } from './popoverPlacement'
import { useIsPhone } from './useIsPhone'

/** 안에서 여는 도구 창을 버튼의 어느 쪽에 열지(도구 막대가 붙은 가장자리의 반대쪽). 기본은 오른쪽. */
export const PopoverSideContext = createContext<PopoverSide>('right')

type Props = {
  title: string
  /** 제목 옆 짧은 라벨 */
  tag?: string
  /** 제목의 툴팁 */
  titleHint?: string
  /** 창을 연 버튼. 닫으면 포커스를 돌려주고, 이 버튼을 누른 것은 바깥 누르기로 치지 않는다. */
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  /** 데스크톱 팝오버를 버튼 위쪽에 맞출지 아래쪽에 맞출지(도구 막대 아래쪽 버튼은 'bottom') */
  align?: 'top' | 'bottom'
  className?: string
  /**
   * 글 상자를 쓰는 중에 누른 보기 단추(잉크 색·굵기)의 창(#325): 누른 단추가 초점을 가져가지 않았으면(편집기에 남았으면)
   * 열 때도 닫을 때도 초점을 옮기지 않아 그 상자에 계속 쓴다. 창 안 단추도 편집기의 초점을 빼앗지 않는다(`data-keeps-editing`).
   */
  keepsEditing?: boolean
  /** 열 때 초점을 창이 아니라 본문의 첫 조작 칸에 둔다(#433) */
  focusFirst?: boolean
}

/** 창 본문(머리의 닫기 빼고)에서 먼저 둘 곳(`data-autofocus`), 없으면 처음 조작할 수 있는 것 */
function firstControl(dialog: HTMLElement): HTMLElement | undefined {
  const wanted = dialog.querySelector<HTMLElement>('[data-autofocus]')
  if (wanted) return wanted
  return [...dialog.querySelectorAll<HTMLElement>('button:not(:disabled), select, textarea, input, [tabindex="0"]')].find(
    (el) => !el.closest('.tool-pop-head'),
  )
}

/**
 * 도구 막대 버튼에서 여는 창. 데스크톱에서는 버튼 옆 팝오버, 폰 폭에서는 아래에서 올라오는 시트.
 * 여는 쪽이 열림 상태를 갖는다. 창은 body에 붙여 그린다: 도구 막대(가로 스크롤·쌓임 맥락) 안에 두면
 * 폰에서 잘리거나 확대·연결 표시 아래로 깔린다.
 */
export function ToolPopover({ title, tag, titleHint, anchor, onClose, children, align = 'top', className, keepsEditing, focusFirst }: Props) {
  const phone = useIsPhone()
  const ref = useRef<HTMLDivElement>(null)
  // 열 때 초점을 창으로 가져왔는지. 가져오지 않았으면(글 상자에 초점을 둔 채 열었으면) 닫을 때 연 버튼으로 돌리지 않는다.
  const tookFocus = useRef(true)
  const closeRef = useRef(onClose)
  useLayoutEffect(() => {
    closeRef.current = onClose
  })

  // 바깥 누르기로 닫을 때는 누른 자리를 따른다
  const outside = useRef(false)
  // 창 안에서 초점이 있던 요소가 사라지거나 바뀌면 창에, 고른 뒤 창째 닫히면 연 버튼에 초점을 둔다.
  // layout 효과의 정리는 창이 DOM에서 빠지기 전에 돌아 초점이 안에 있었는지 알 수 있다.
  useLayoutEffect(() => {
    const dialog = ref.current!
    const anchorEl = anchor.current
    let held: Node | null = null
    const onFocusIn = (e: FocusEvent) => {
      outside.current = false
      held = e.target as Node
    }
    dialog.addEventListener('focusin', onFocusIn)
    const observer = new MutationObserver(() => {
      if (held && !held.isConnected && document.activeElement === document.body) dialog.focus()
    })
    observer.observe(dialog, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      dialog.removeEventListener('focusin', onFocusIn)
      if (outside.current || !dialog.contains(document.activeElement)) return
      queueMicrotask(() => {
        if (document.activeElement === document.body && anchorEl?.isConnected) anchorEl.focus()
      })
    }
  }, [anchor])

  useEffect(() => {
    const anchorEl = anchor.current
    const close = () => {
      closeRef.current()
      if (tookFocus.current) anchorEl?.focus()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    const offPress = onOutsidePress(
      (t) => (ref.current?.contains(t) || anchorEl?.contains(t)) ?? false,
      () => {
        outside.current = true
        closeRef.current()
      },
    )
    window.addEventListener('keydown', onKey)
    const active = document.activeElement
    tookFocus.current = !keepsEditing || !active || active === document.body || active === anchorEl
    if (tookFocus.current && ref.current) {
      const first = focusFirst ? firstControl(ref.current) : undefined
      ;(first ?? ref.current).focus()
    }
    return () => {
      window.removeEventListener('keydown', onKey)
      offPress()
    }
  }, [anchor, keepsEditing, focusFirst])

  // 데스크톱: 버튼 옆(도구 막대를 붙인 가장자리의 반대쪽)에 붙이되 화면 안에 들어오게 민다.
  const side = useContext(PopoverSideContext)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  useLayoutEffect(() => {
    if (phone) return
    const place = () => {
      const a = anchor.current?.getBoundingClientRect()
      const el = ref.current
      if (!a || !el) return
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      setPos(placePopover(a, size, { width: window.innerWidth, height: window.innerHeight }, side, align))
    }
    place()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(place) : null
    if (ref.current) observer?.observe(ref.current)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [phone, anchor, align, side])

  const variant = phone ? 'sheet' : 'popover'
  return createPortal(
    <>
      {phone && <div className="sheet-backdrop" aria-hidden="true" />}
      <div
        ref={ref}
        role="dialog"
        aria-label={title}
        tabIndex={-1}
        data-variant={variant}
        {...(keepsEditing ? { 'data-keeps-editing': '' } : {})}
        style={pos ? { top: pos.top, left: pos.left } : undefined}
        className={`tool-pop tool-pop-${variant} tool-pop-${align}${className ? ` ${className}` : ''}`}
      >
        <div className="tool-pop-head">
          <h2 title={titleHint}>{title}</h2>
          {tag && <span className="tool-pop-tag">{tag}</span>}
          <button
            type="button"
            className="tool-pop-close"
            aria-label="닫기"
            onClick={() => {
              onClose()
              if (tookFocus.current) anchor.current?.focus()
            }}
          >
            <svg width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </>,
    document.body,
  )
}
