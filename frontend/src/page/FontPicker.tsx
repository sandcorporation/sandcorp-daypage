import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { onOutsidePress } from '../components/outsidePress'
import { placePopover } from '../components/popoverPlacement'
import { useIsPhone } from '../components/useIsPhone'
import { FONTS, fontOf } from './fonts'

type Props = { font: string; onFont: (id: string) => void }

// 누르는 동안 글 상자 편집기의 포커스를 빼앗지 않는다(편집 중인 상자에 바로 적용하려고).
const keepFocus = (e: PointerEvent) => e.preventDefault()

export function FontPicker({ font, onFont }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const phone = useIsPhone()
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const current = fontOf(font)

  // 폰의 도구 막대는 가로 스크롤 상자라(집중 모드는 backdrop-filter까지) 안에 둔 목록은 잘린다.
  // 폰 폭에서는 body에 붙여 단추 아래에, 아래에 자리가 없으면(아래에 둔 막대) 위에 둔다.
  useLayoutEffect(() => {
    if (!open || !phone) return
    const place = () => {
      const a = buttonRef.current?.getBoundingClientRect()
      const el = menuRef.current
      if (!a || !el) return
      const size = { width: el.offsetWidth, height: el.offsetHeight }
      const view = { width: window.innerWidth, height: window.innerHeight }
      setPos(placePopover(a, size, view, a.bottom + size.height + 16 <= view.height ? 'below' : 'above'))
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open, phone])

  /** 단추와 목록(폰에서는 body에 있다)을 합친 안쪽인지 */
  const inside = (t: Node | null) => (ref.current?.contains(t) || menuRef.current?.contains(t)) ?? false

  // body에 붙인 목록은 문서 순서상 단추 다음이 아니다. Tab 순서를 제자리에 둔 것처럼 잇는다.
  const onTab = (e: ReactKeyboardEvent) => {
    if (!phone || !open || e.key !== 'Tab') return
    const options = menuRef.current!.querySelectorAll('button')
    const first = options[0]
    const last = options[options.length - 1]
    if (e.target === buttonRef.current && !e.shiftKey) {
      e.preventDefault()
      first.focus()
    } else if (e.target === first && e.shiftKey) {
      e.preventDefault()
      buttonRef.current?.focus()
    } else if (e.target === last && !e.shiftKey) {
      // 기본 동작을 막지 않는다: 단추에서 이어 다음 요소로 나가고, 그때 onBlur가 닫는다
      buttonRef.current?.focus()
    }
  }

  useEffect(() => {
    if (!open) return
    // 열려 있는 동안만 Escape를 가로챈다. 캡처에서 전파를 끊어 같은 키가 뒤의 처리(곡선 취소·집중 모드 나가기)까지 가지 않게 한다.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      // 편집기에 남은 초점은 옮기지 않는다
      if (inside(document.activeElement)) buttonRef.current?.focus()
      setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    const offPress = onOutsidePress(inside, () => setOpen(false))
    return () => {
      window.removeEventListener('keydown', onKey, true)
      offPress()
    }
  }, [open])

  const menu = open && (
    <div
      ref={menuRef}
      className={phone ? 'font-menu font-menu-floating' : 'font-menu'}
      style={phone && pos ? { top: pos.top, left: pos.left } : undefined}
      role="group"
      aria-label="글꼴"
    >
      {FONTS.map((f) => (
        <button
          key={f.id}
          type="button"
          aria-pressed={f.id === current.id}
          className="font-option"
          onPointerDown={keepFocus}
          onClick={() => {
            // 키보드로 고르면 초점이 있던 목록이 사라진다(마우스는 keepFocus로 편집기에 남는다)
            if (inside(document.activeElement)) buttonRef.current?.focus()
            onFont(f.id)
            setOpen(false)
          }}
        >
          <span style={{ fontFamily: f.family, fontSize: f.size }}>가나다 Abc</span>
          <span className="font-option-name">{f.name}</span>
        </button>
      ))}
    </div>
  )

  return (
    <div
      className="font-picker"
      ref={ref}
      onKeyDown={onTab}
      onBlur={(e) => {
        // Tab 등으로 초점이 밖의 요소로 옮겨 가면 닫는다
        if (e.relatedTarget && !inside(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className="tool-btn font-btn"
        aria-label={`글꼴: ${current.name}`}
        title={`글꼴: ${current.name}`}
        aria-expanded={open}
        onPointerDown={keepFocus}
        onClick={() => setOpen((v) => !v)}
        style={{ fontFamily: current.family }}
      >
        가
      </button>
      {phone ? menu && createPortal(menu, document.body) : menu}
    </div>
  )
}
