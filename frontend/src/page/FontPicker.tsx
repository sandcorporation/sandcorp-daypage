import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { onOutsidePress } from '../components/outsidePress'
import { FONTS, fontOf } from './fonts'

type Props = { font: string; onFont: (id: string) => void }

// 누르는 동안 글 상자 편집기의 포커스를 빼앗지 않는다(편집 중인 상자에 바로 적용하려고).
const keepFocus = (e: PointerEvent) => e.preventDefault()

export function FontPicker({ font, onFont }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const current = fontOf(font)

  useEffect(() => {
    if (!open) return
    // 열려 있는 동안만 Escape를 가로챈다. 캡처에서 전파를 끊어 같은 키가 뒤의 처리(곡선 취소·집중 모드 나가기)까지 가지 않게 한다.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      // 편집기에 남은 초점은 옮기지 않는다
      if (ref.current?.contains(document.activeElement)) buttonRef.current?.focus()
      setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    const offPress = onOutsidePress(
      (t) => ref.current?.contains(t) ?? false,
      () => setOpen(false),
    )
    return () => {
      window.removeEventListener('keydown', onKey, true)
      offPress()
    }
  }, [open])

  return (
    <div
      className="font-picker"
      ref={ref}
      onBlur={(e) => {
        // Tab 등으로 초점이 밖의 요소로 옮겨 가면 닫는다
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false)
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
      {open && (
        <div className="font-menu" role="group" aria-label="글꼴">
          {FONTS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={f.id === current.id}
              className="font-option"
              onPointerDown={keepFocus}
              onClick={() => {
                // 키보드로 고르면 초점이 있던 목록이 사라진다(마우스는 keepFocus로 편집기에 남는다)
                if (ref.current?.contains(document.activeElement)) buttonRef.current?.focus()
                onFont(f.id)
                setOpen(false)
              }}
            >
              <span style={{ fontFamily: f.family, fontSize: f.size }}>가나다 Abc</span>
              <span className="font-option-name">{f.name}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
