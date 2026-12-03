import type * as Y from 'yjs'

export const ownStepPending = new WeakSet<Y.Doc>()

/** 이 문서의 다음 추적되는 변경(편집기 변경 포함)을 앞뒤와 합치지 않는 한 단계로 쌓는다(서식 바꾸기, 선택 삭제). */
export function startOwnUndoStep(doc: Y.Doc): void {
  ownStepPending.add(doc)
}
