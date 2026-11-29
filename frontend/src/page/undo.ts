import { ySyncPluginKey } from '@tiptap/y-tiptap'
import * as Y from 'yjs'
import { strokesMap, textboxesMap } from './doc'
import { layersMap } from './layers'
import { photosMap } from './photos'

/**
 * 내 작업만 되돌리는 UndoManager. `origin`을 붙인 변경과, 이 연결의 글 상자 편집기가 쓴 내용·서식
 * (`ySyncPluginKey`)만 추적하므로 다른 사람이 동시에 한 편집은 되돌려지지 않는다.
 * 편집기 안 Ctrl+Z도 이 이력을 쓴다(편집기 따로의 이력은 쓰지 않는다, #309).
 */
export function createUndoManager(doc: Y.Doc, origin: unknown): Y.UndoManager {
  const manager = new Y.UndoManager([strokesMap(doc), textboxesMap(doc), layersMap(doc), photosMap(doc)], {
    trackedOrigins: new Set([origin, ySyncPluginKey]),
    captureTimeout: 300,
    // 편집기가 이력에 넣지 말라고 한 변경(addToHistory: false)은 쌓지 않는다
    captureTransaction: (tr) => tr.meta.get('addToHistory') !== false,
    deleteFilter: keepOthersParagraphs,
  })
  // 다른 일은 짧은 사이에 이어 해도 따로 되돌린다: 페이지 작업(상자 만들기·옮기기·획)과 글 쓰기가 바뀔 때,
  // 그리고 서식 바꾸기는 그 앞뒤 글 쓰기와 합치지 않는다.
  let lastOrigin: unknown = null
  let ownStep = false
  const before = (tr: Y.Transaction) => {
    if (tr.origin === manager || !manager.trackedOrigins.has(tr.origin)) return
    ownStep = ownStepPending.delete(doc)
    if (ownStep || tr.origin !== lastOrigin) manager.stopCapturing()
    lastOrigin = tr.origin
  }
  // UndoManager의 afterTransaction(단계 쌓기)보다 뒤에 돈다
  const after = () => {
    if (!ownStep) return
    ownStep = false
    manager.stopCapturing()
  }
  doc.on('beforeTransaction', before)
  doc.on('afterTransaction', after)
  const destroy = manager.destroy.bind(manager)
  manager.destroy = () => {
    doc.off('beforeTransaction', before)
    doc.off('afterTransaction', after)
    destroy()
  }
  return manager
}

const ownStepPending = new WeakSet<Y.Doc>()

/** 이 문서의 다음 편집기 변경을 앞뒤와 합치지 않는 한 단계로 쌓는다(서식 바꾸기). */
export function startOwnUndoStep(doc: Y.Doc): void {
  ownStepPending.add(doc)
}

/**
 * 편집기 기본과 같이: 되돌리기가 글이 남은 문단·글 조각을 지우지 않게 한다
 * (남이 그 문단에 이어 쓴 글이 같이 사라지지 않게). 비었으면 지운다.
 */
function keepOthersParagraphs(item: Y.Item): boolean {
  if (!(item.content instanceof Y.ContentType)) return true
  const type = item.content.type
  const protectedType = type instanceof Y.XmlText || (type instanceof Y.XmlElement && type.nodeName === 'paragraph')
  return !protectedType || type._length === 0
}
/** 이어지는 작업 한 묶음의 되돌리기 단계. 첫 작업 전에는 null. */
export type UndoStep = Y.UndoManager['undoStack'][number] | null

/**
 * change를 prev 단계에 잇는다(누른 간격과 상관없이 되돌리기 한 번). prev가 맨 위 단계가 아니면
 * (처음이거나, 그사이 되돌렸거나 다른 작업을 했으면) 새 단계로 시작한다. 뒤의 작업은 합치지 않는다.
 * 이어 갈 단계를 돌려준다.
 */
export function changeInStep(manager: Y.UndoManager, prev: UndoStep, change: () => void): UndoStep {
  if (prev && manager.undoStack.at(-1) === prev) manager.lastChange = Date.now()
  else manager.stopCapturing()
  change()
  manager.stopCapturing()
  return manager.undoStack.at(-1) ?? null
}
