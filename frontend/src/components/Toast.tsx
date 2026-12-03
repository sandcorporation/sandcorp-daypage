import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { focusSpot } from './focusSpot'
import { hasOpenLayer } from './openLayer'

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
  const box = useRef<HTMLDivElement>(null)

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
      const wait = action ? Math.max(duration, ACTION_DURATION) : duration
      const expire = () => {
        // 단추가 있는 알림은 초점·포인터가 안에 있는 동안 두고 다시 센다(#452)
        const el = box.current
        if (action && el && (el.contains(document.activeElement) || el.matches(':hover'))) briefTimer.current = window.setTimeout(expire, wait)
        else hideBrief()
      }
      briefTimer.current = window.setTimeout(expire, wait)
    },
    [duration, hideBrief],
  )
  const kept = useCallback(() => keptNow.current, [])
  /** 그 단추를 단 짧은 알림이 아직 떠 있으면 거둔다(단추가 할 일이 없어졌을 때) */
  const drop = useCallback((action: ToastAction) => {
    setMessages((m) => (m.brief?.action === action ? { ...m, brief: null } : m))
  }, [])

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

  // 알림의 단추는 알림과 함께 사라진다. 알림으로 오기 전에 있던 자리로, 없으면 화면의 본문 자리(노트는 종이)로 초점을 돌려준다.
  const cameFrom = useRef<Element | null>(null)
  const returnFocus = useCallback(() => {
    const back = cameFrom.current
    if (back instanceof HTMLElement && back !== document.body && back.isConnected) back.focus()
    const now = document.activeElement
    if (now === document.body || box.current?.contains(now))
      focusSpot(document.querySelector<HTMLElement>('main, [data-focus-fallback]'))
  }, [])
  const giveFocusBack = useCallback(() => {
    if (box.current?.contains(document.activeElement)) returnFocus()
  }, [returnFocus])
  // 닫기를 거치지 않고도(짧은 알림이 덮음, 시간 끝) 단추는 사라진다. 그래서 사라진 까닭을 묻지 않고 그린 뒤에 본다.
  // React는 DOM을 고치는 동안 이벤트를 보내지 않아, 지워진 단추는 onBlur 없이 held에 남는다.
  const held = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (!held.current || held.current.isConnected) return
    held.current = null
    if (document.activeElement === document.body) returnFocus()
  })

  const message = brief ?? keptMessage
  const closable = !brief && !!keptMessage

  // Escape로 keep 알림을 닫는다. 초점이 알림 안이면 그 Escape는 알림만 닫고, 밖이면 열린 창·메뉴·팝오버와 글 쓰는 칸의 것은 건드리지 않는다.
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
        hasOpenLayer()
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
        held.current = e.target
        if (!e.currentTarget.contains(e.relatedTarget)) cameFrom.current = e.relatedTarget
      }}
      onBlur={() => {
        held.current = null
      }}
    >
      <span role="status" aria-live="polite">
        {message?.text}
      </span>
      {hasButtons && (
        <span className="toast-buttons">
          {/* 다른 일의 알림이 덮을 때 초점 있던 단추를 새 일의 단추로 바꿔 쓰지 않게 이름을 key로 준다 */}
          {action && (
            <button
              key={action.label}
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

  return { toast, show, kept, drop }
}
