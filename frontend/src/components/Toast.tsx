import { useCallback, useEffect, useRef, useState } from 'react'
import { focusSpot } from './focusSpot'

/** 알림에 붙는 버튼 하나(예: 되돌리기). 누르면 알림을 닫는다. */
export type ToastAction = { label: string; onClick: () => void }

/** 버튼이 달린 알림은 누를 틈을 주려고 더 오래 둔다 */
const ACTION_DURATION = 6000
/** 놓치면 안 되는 알림(keep)은 다음 입력까지 두고, 그 뒤로도 이만큼 둔다(#280) */
export const KEPT_AFTER_INPUT_MS = 10_000

type Message = { text: string; action?: ToastAction }

export function useToast(duration = 2200) {
  // 짧은 알림(brief)은 keep 알림을 잠시 덮을 뿐이라, 끝나면 keep 알림이 다시 보인다(#282)
  const [{ keptMessage, brief }, setMessages] = useState<{ keptMessage: Message | null; brief: Message | null }>({
    keptMessage: null,
    brief: null,
  })
  const keptTimer = useRef<number | undefined>(undefined)
  const briefTimer = useRef<number | undefined>(undefined)

  const keptNow = useRef<string | null>(null)

  const hideKept = useCallback(() => {
    keptNow.current = null
    window.clearTimeout(keptTimer.current)
    setMessages((m) => ({ ...m, keptMessage: null }))
  }, [])
  const hideBrief = useCallback(() => {
    window.clearTimeout(briefTimer.current)
    setMessages((m) => ({ ...m, brief: null }))
  }, [])

  /** keep을 주면 시간이 아니라 다음 입력부터 세어 사라진다. 값은 아직 닫히지 않았는지 kept()로 묻는 이름이다. */
  const show = useCallback(
    (text: string, action?: ToastAction, keep?: string) => {
      window.clearTimeout(briefTimer.current)
      if (keep) {
        keptNow.current = keep
        window.clearTimeout(keptTimer.current)
        setMessages({ keptMessage: { text, action }, brief: null })
        return
      }
      setMessages((m) => ({ ...m, brief: { text, action } }))
      briefTimer.current = window.setTimeout(hideBrief, action ? Math.max(duration, ACTION_DURATION) : duration)
    },
    [duration, hideBrief],
  )
  const kept = useCallback(() => keptNow.current, [])

  useEffect(() => {
    if (!keptMessage) return
    const types = ['pointerdown', 'keydown'] as const
    const stopListening = () => types.forEach((t) => window.removeEventListener(t, onInput, true))
    function onInput() {
      stopListening()
      keptTimer.current = window.setTimeout(hideKept, KEPT_AFTER_INPUT_MS)
    }
    types.forEach((t) => window.addEventListener(t, onInput, true))
    return stopListening
  }, [keptMessage, hideKept])

  useEffect(
    () => () => {
      window.clearTimeout(keptTimer.current)
      window.clearTimeout(briefTimer.current)
    },
    [],
  )

  // 알림의 단추는 알림과 함께 사라진다. 알림으로 오기 전에 있던 자리로 초점을 돌려준다.
  const box = useRef<HTMLDivElement>(null)
  const cameFrom = useRef<Element | null>(null)
  const giveFocusBack = useCallback(() => {
    if (!box.current?.contains(document.activeElement)) return
    const back = cameFrom.current
    if (back instanceof HTMLElement && back.isConnected) back.focus()
    else focusSpot(document.querySelector('main'))
  }, [])

  const message = brief ?? keptMessage
  const closable = !brief && !!keptMessage

  // Escape로 keep 알림을 닫는다. 초점이 알림 안이면 그 Escape는 알림만 닫고, 밖이면 열린 창·글 쓰는 칸의 것은 건드리지 않는다.
  useEffect(() => {
    if (!closable) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      const target = e.target instanceof Element ? e.target : null
      if (box.current?.contains(target)) {
        e.preventDefault()
        e.stopPropagation()
        giveFocusBack()
      } else if (
        e.defaultPrevented ||
        target?.closest('input, textarea, select, [contenteditable="true"]') ||
        document.querySelector('[role="dialog"], [role="alertdialog"]')
      )
        return
      hideKept()
    }
    // 캡처 단계: 창을 닫는 다른 듣개가 창을 거두기 전에 본다
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [closable, giveFocusBack, hideKept])

  const close = brief ? hideBrief : hideKept
  const action = message?.action
  const hasButtons = !!action || closable
  // live 영역은 늘 둔다. 글과 함께 새로 생긴 영역은 화면 낭독기가 읽지 않을 수 있다.
  // 단추는 live 영역 밖에 둬, 문장과 단추 이름이 붙어 읽히지 않게 한다.
  const toast = (
    <div
      ref={box}
      className={!message ? 'visually-hidden' : hasButtons ? 'toast toast-action' : 'toast'}
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) cameFrom.current = e.relatedTarget
      }}
    >
      <span role="status" aria-live="polite">
        {message?.text}
      </span>
      {hasButtons && (
        <span className="toast-buttons">
          {action && (
            <button
              type="button"
              className="toast-btn"
              onClick={() => {
                giveFocusBack()
                close()
                action.onClick()
              }}
            >
              {action.label}
            </button>
          )}
          {closable && (
            <button
              type="button"
              className="toast-close"
              aria-label="알림 닫기"
              title="알림 닫기"
              onClick={() => {
                giveFocusBack()
                hideKept()
              }}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </span>
      )}
    </div>
  )

  return { toast, show, kept }
}
