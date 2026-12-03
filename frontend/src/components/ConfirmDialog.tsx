import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'

type Props = {
  title: string
  children: ReactNode
  confirmLabel: string
  /** 확인 단추를 빨갛게 둔다(되돌릴 수 없는 일). 아니면 보통 주 단추 */
  danger?: boolean
  /** 그대로 두는 단추의 말(기본 「취소」) */
  cancelLabel?: string
  busy?: boolean
  /** 처리하는 동안 확인 단추에 보일 말(기본 「지우는 중…」) */
  busyLabel?: string
  onConfirm: () => void
  onCancel: () => void
  /** 닫을 때 창을 연 단추가 사라졌으면 대신 초점을 둘 자리 */
  fallbackFocus?: () => HTMLElement | null
  /**
   * 끊긴 채 뜨는 창용: 시스템 글꼴로 그린다. 웹폰트는 한글을 조각으로 나눠 받아서, 오프라인에서는 아직 받지 못한
   * 조각의 글자만 대체 글꼴로 나와 한 문장에 글꼴이 섞인다.
   */
  systemFont?: boolean
}

const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'

/**
 * 되돌릴 수 없는 일을 하기 전에 묻는 창. 실수로 누르지 않도록 처음 포커스는 취소에 둔다.
 * 열려 있는 동안 Tab은 창 안에서 돌고, 닫히면 초점을 창을 연 단추로 돌려준다.
 */
export function ConfirmDialog({ title, children, confirmLabel, danger = true, cancelLabel = '취소', busy = false, busyLabel = '지우는 중…', onConfirm, onCancel, fallbackFocus, systemFont = false }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  // 부르는 쪽이 그릴 때마다 새 함수를 넘겨도 초점 효과는 열릴 때와 닫힐 때만 돈다.
  const handlers = useRef({ onCancel, fallbackFocus })
  useLayoutEffect(() => {
    handlers.current = { onCancel, fallbackFocus }
  })

  useEffect(() => {
    const dialog = dialogRef.current!
    const opener = document.activeElement as HTMLElement | null
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Tab') return
      // 뒤에 열린 도구 창이나 화면 단축키가 같은 키를 받지 않게 먼저 잡고 멈춘다
      e.stopPropagation()
      e.preventDefault()
      if (e.key === 'Escape') return handlers.current.onCancel()
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) return dialog.focus()
      const at = items.indexOf(document.activeElement as HTMLElement)
      const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at + 1) % items.length
      items[next].focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      const now = document.activeElement
      // 닫으면서 부르는 쪽이 다른 자리(새 제목 등)로 옮겼으면 그대로 둔다
      if (now && now !== document.body && !dialog.contains(now)) return
      const target = opener?.isConnected && opener !== document.body ? opener : handlers.current.fallbackFocus?.()
      target?.focus()
    }
  }, [])

  // 요청하는 동안 단추는 aria-disabled라 초점이 그대로다. 그래도 초점이 창 밖으로 나갔다면(실패해 창이 남은 경우) 취소로 되돌린다.
  useEffect(() => {
    if (!busy && !dialogRef.current?.contains(document.activeElement)) cancelRef.current?.focus()
  }, [busy])

  return (
    <div
      className="dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget) return
        // 누른 자리(body)로 초점이 옮겨 가지 않게 막는다
        e.preventDefault()
        // 창이 먼저 사라지므로, 뒤에 열린 도구 창이 이 누르기를 바깥 누르기로 보고 닫지 않게 한다
        e.stopPropagation()
        onCancel()
      }}
    >
      <div ref={dialogRef} className={systemFont ? 'dialog card dialog-system' : 'dialog card'} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" tabIndex={-1}>
        <h2 id="confirm-title">{title}</h2>
        <div className="dialog-body">{children}</div>
        <div className="dialog-actions">
          {/* 처리하는 동안 disabled를 쓰면 눌러 둔 단추가 초점을 잃는다: aria-disabled로 두고 누름만 막는다 */}
          <button ref={cancelRef} type="button" className="btn" onClick={() => !busy && onCancel()} aria-disabled={busy || undefined}>
            {cancelLabel}
          </button>
          <button type="button" className={danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={() => !busy && onConfirm()} aria-disabled={busy || undefined}>
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
