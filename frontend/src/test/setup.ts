// DOM 매처(toBeInTheDocument 등)는 jsdom 환경에서만 필요하다. node 환경(순수 로직 테스트)에서는 건너뛰어 시작을 빠르게 한다.
if (typeof document !== 'undefined') await import('@testing-library/jest-dom/vitest')

// jsdom에는 ClipboardEvent가 없다. 편집기의 붙여넣기(view.pasteText)를 시험할 때 필요하다.
if (typeof globalThis.ClipboardEvent === 'undefined' && typeof Event !== 'undefined') {
  class ClipboardEventShim extends Event {
    clipboardData: DataTransfer | null = null
  }
  ;(globalThis as unknown as { ClipboardEvent: typeof ClipboardEventShim }).ClipboardEvent = ClipboardEventShim
}

// jsdom에는 배치(layout)가 없어 Range의 getClientRects·getBoundingClientRect와 document.elementFromPoint가 없다(#381).
// ProseMirror는 편집기 안 selectionchange(선택을 화면에 보이게 스크롤)와 mousedown(누른 자리 찾기)에서 이것들을 부른다. 실제 브라우저에는 다 있다.
// 배치가 없으니 빈 상자·「그 자리에 아무것도 없음」으로 둔다.
if (typeof Range !== 'undefined') {
  const empty = () => new DOMRect(0, 0, 0, 0)
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = empty
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => Object.assign([] as DOMRect[], { item: () => null }) as unknown as DOMRectList
}
if (typeof document !== 'undefined' && !document.elementFromPoint) document.elementFromPoint = () => null
