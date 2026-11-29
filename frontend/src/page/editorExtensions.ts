import { Extension, type Extensions } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import { Color, FontSize, TextStyle } from '@tiptap/extension-text-style'
import { Plugin } from '@tiptap/pm/state'
import { AddMarkStep, RemoveMarkStep } from '@tiptap/pm/transform'
import StarterKit from '@tiptap/starter-kit'
import { ySyncPluginKey } from '@tiptap/y-tiptap'
import type * as Y from 'yjs'
import { comboOf, getKeymap, historyKey } from './shortcuts'
import { TextLimit } from './textLimit'
import { startOwnUndoStep } from './undo'

export { TEXT_LIMIT } from './textLimit'

/** 글자 크기 3단계. 줄 높이는 32px로 고정이라 크게도 장 줄과 어긋나지 않는다. */
export const TEXT_SIZES = [
  { id: 'small', label: '작게', value: '0.8em' },
  { id: 'normal', label: '보통', value: null },
  { id: 'large', label: '크게', value: '1.15em' },
] as const

/** 글자 색: 잉크 4색. 형광 노랑은 글자로 읽히지 않아 진한 노랑으로 바꿔 쓴다. */
export const TEXT_COLORS = [
  { name: '잉크 파랑', color: '#2A47B0' },
  { name: '연필 검정', color: '#1F2128' },
  { name: '주황', color: '#C2410C' },
  { name: '진한 노랑', color: '#A16207' },
] as const

/** Collaboration의 Mod-z·Mod-y는 편집기 따로의 이력을 쓴다. 어떤 키를 넘겨도 그 이력이 받지 않게 뺀다(#309·#316). */
const SharedText = Collaboration.extend({ addKeyboardShortcuts: () => ({}) })

/**
 * 글 상자 내용·서식은 페이지 되돌리기(도구 막대 단추와 같은 이력)에 쌓인다(#309).
 * 편집기 안의 되돌리기·다시하기 키(shortcuts.ts의 historyKey)는 편집기가 삼키고, 창으로 올라가 페이지 되돌리기가 받는다.
 */
const PageHistory = Extension.create<{ fragment: Y.XmlFragment }>({
  name: 'pageHistory',
  // Collaboration(1000)보다 먼저
  priority: 1001,
  addProseMirrorPlugins() {
    const doc = this.options.fragment.doc
    return [
      new Plugin({
        props: {
          // 삼키면(true) 편집기의 다른 키 처리가 돌지 않고, 이벤트는 창으로 올라간다
          handleKeyDown: (_view, event) => {
            const combo = comboOf(event)
            return !!combo && historyKey(getKeymap(), combo, true) !== null
          },
        },
      }),
      // 서식만 바꾼 변경(굵게·색·크기)은 앞뒤 글 쓰기와 따로 되돌린다
      new Plugin({
        appendTransaction: (trs) => {
          const formatOnly = trs.some(
            (tr) =>
              tr.docChanged &&
              !tr.getMeta(ySyncPluginKey) &&
              tr.steps.every((step) => step instanceof AddMarkStep || step instanceof RemoveMarkStep),
          )
          if (doc && formatOnly) startOwnUndoStep(doc)
          return null
        },
      }),
    ]
  },
})

/**
 * 글 상자 편집기 구성. 굵게·기울임·밑줄·취소선과 글자 색·크기만 허용한다.
 * 스키마에 없는 제목·목록·링크·이미지 등은 붙여넣을 때 걷혀 문단 글자만 남는다.
 */
export function textBoxExtensions(fragment?: Y.XmlFragment): Extensions {
  const extensions: Extensions = [
    StarterKit.configure({
      undoRedo: false,
      heading: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      blockquote: false,
      codeBlock: false,
      code: false,
      horizontalRule: false,
      link: false,
      dropcursor: false,
      gapcursor: false,
    }),
    TextStyle,
    Color,
    FontSize,
    TextLimit,
  ]
  if (fragment) extensions.push(PageHistory.configure({ fragment }), SharedText.configure({ fragment }))
  return extensions
}
