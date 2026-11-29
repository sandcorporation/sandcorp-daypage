import { useEffect, useMemo, useState } from 'react'
import * as Y from 'yjs'
import { changeInStep, createUndoManager, type UndoStep } from './undo'
import type { KeyTarget } from './shortcuts'

export function useUndo(doc: Y.Doc, origin: unknown) {
  const [manager, setManager] = useState<Y.UndoManager | null>(null)
  const [state, setState] = useState({ canUndo: false, canRedo: false })

  // 매니저는 이펙트 안에서 만들고 정리한다(StrictMode의 재실행에도 안전).
  useEffect(() => {
    const m = createUndoManager(doc, origin)
    const sync = () => setState({ canUndo: m.canUndo(), canRedo: m.canRedo() })
    m.on('stack-item-added', sync)
    m.on('stack-item-popped', sync)
    m.on('stack-cleared', sync)
    setManager(m)
    sync()
    return () => {
      m.destroy()
      setManager(null)
    }
  }, [doc, origin])

  return useMemo(
    () => ({
      ...state,
      undo: () => manager?.undo(),
      redo: () => manager?.redo(),
      stopCapturing: () => manager?.stopCapturing(),
      inStep: (prev: UndoStep, change: () => void): UndoStep => {
        if (manager) return changeInStep(manager, prev, change)
        change()
        return null
      },
    }),
    [state, manager],
  )
}

/** 입력 중인 요소(글 상자, 이름 입력 등)에서는 편집기의 단축키를 존중한다. */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
}

/** 글 상자 편집기 안인지(읽기 전용 상자는 편집 칸이 아니다) */
export function isTextBoxTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return !!el?.isContentEditable && !!el.closest('.textbox-editor')
}

/** 키가 일어난 곳의 종류(shortcuts.ts의 keyRoute로 넘긴다, #336) */
export function keyTargetOf(target: EventTarget | null): KeyTarget {
  if (isTextBoxTarget(target)) return 'text-box'
  if (isTypingTarget(target)) return 'input'
  if (target instanceof Element && target.closest('.format-bar')) return 'format-bar'
  return 'page'
}
