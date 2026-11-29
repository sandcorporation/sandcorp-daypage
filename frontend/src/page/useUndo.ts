import { useEffect, useMemo, useState } from 'react'
import * as Y from 'yjs'
import { changeInStep, createUndoManager, type UndoStep } from './undo'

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

/** 글 상자 편집기가 받지 않고 창으로 넘기는 되돌리기·다시하기 키(editorExtensions의 PageHistory와 같다) */
const TEXT_BOX_HISTORY_COMBOS = new Set(['Mod+Z', 'Mod+Shift+Z', 'Mod+Y'])

/**
 * 글 상자 편집기 안에서 누른 되돌리기·다시하기 키인지. 이 키는 입력 중이어도 페이지 되돌리기가 받는다(#309).
 * 편집기가 쓰는 다른 키(굵게 등)는 바꾼 단축키와 겹쳐도 넘기지 않는다.
 */
export function isTextBoxHistoryKey(target: EventTarget | null, combo: string | null): boolean {
  const el = target as HTMLElement | null
  return !!combo && TEXT_BOX_HISTORY_COMBOS.has(combo) && !!el?.isContentEditable && !!el.closest('.textbox-editor')
}
