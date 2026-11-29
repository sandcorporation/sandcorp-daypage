import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { addTextBox, updateTextBox } from '../page/doc'
import { addPhoto, movePhoto } from '../page/photos'
import { CARRY_START, carryAfter, editGroups, type Carry, type CarryEvent } from './carry'

/** 한 transaction이 건드린 묶음 */
function groupsOf(doc: Y.Doc, change: () => void): string[] {
  let groups: string[] = []
  const take = (tr: Y.Transaction) => void (groups = editGroups(tr))
  doc.on('afterTransaction', take)
  change()
  doc.off('afterTransaction', take)
  return groups
}

const BOX = { id: 't1', x: 0, y: 0, width: 200, color: '#000000', font: 'hand' as const, fontSize: 20, author: 'a' }
const photo = (id: string, order: number) => ({ id, x: 0, y: 0, width: 10, height: 10, src: `${id}.jpg`, author: 'a', createdAt: order, order })

/** 편집 종류마다 그 장 문서와, 끊긴 동안 한 편집 둘(같은 묶음) */
function kinds(): [string, Y.Doc, () => void, () => void][] {
  const stroke = new Y.Doc()
  const strokes = stroke.getMap<Y.Map<unknown>>('strokes')
  strokes.set('abcdefghijklmnop0000', new Y.Map())
  const cut = () =>
    stroke.transact(() => {
      strokes.delete('abcdefghijklmnop0000')
      strokes.set('abcdefghijklmnopAAAA', new Y.Map())
      strokes.set('abcdefghijklmnopBBBB', new Y.Map())
    })
  const cutAgain = () => strokes.delete('abcdefghijklmnopAAAA')

  const text = new Y.Doc()
  addTextBox(text, BOX)
  const content = () => text.getMap<Y.Map<unknown>>('textboxes').get('t1')!.get('content') as Y.XmlFragment
  const type = () => content().insert(0, [new Y.XmlText('hello')])
  const typeMore = () => (content().get(0) as Y.XmlText).insert(5, ' world')

  const format = new Y.Doc()
  addTextBox(format, BOX)
  const yellow = () => updateTextBox(format, 't1', { color: '#A16207' })
  const bigger = () => updateTextBox(format, 't1', { fontSize: 30 })

  const order = new Y.Doc()
  for (const [i, id] of ['p1', 'p2', 'p3'].entries()) addPhoto(order, photo(id, i))
  const toBottom = () => movePhoto(order, 'p3', 0)
  const toTop = () => movePhoto(order, 'p1', 2)

  return [
    ['획(지우개로 자름)', stroke, cut, cutAgain],
    ['글 상자 내용', text, type, typeMore],
    ['글 상자 서식', format, yellow, bigger],
    ['사진 순서', order, toBottom, toTop],
  ]
}

describe('편집이 건드린 묶음(boundary.lost_group과 같은 단위)', () => {
  test.each(kinds())('%s: 한 편집은 묶음 하나', (_, doc, first) => {
    expect(groupsOf(doc, first)).toHaveLength(1)
  })

  test.each(kinds())('%s: 같은 것을 다시 고쳐도 같은 묶음', (_, doc, first, second) => {
    const once = groupsOf(doc, first)
    expect(groupsOf(doc, second)).toEqual(once)
  })

  test('사진을 옮기면 사진마다, 순서만 바꾸면 하나', () => {
    const doc = new Y.Doc()
    for (const [i, id] of ['p1', 'p2'].entries()) addPhoto(doc, photo(id, i))
    const photos = doc.getMap<Y.Map<unknown>>('photos')
    expect(groupsOf(doc, () => doc.transact(() => ['p1', 'p2'].forEach((id) => photos.get(id)!.set('x', 5))))).toHaveLength(2)
  })

  test('장이 정하는 meta는 세지 않고, 레이어 등 다른 맵은 키의 앞 마디로 센다', () => {
    const doc = new Y.Doc()
    expect(groupsOf(doc, () => doc.getMap('meta').set('paper', 'x'))).toEqual([])
    const layers = doc.getMap('layers')
    expect(groupsOf(doc, () => doc.transact(() => ['L1/name', 'L1/hidden'].forEach((k) => layers.set(k, 1))))).toHaveLength(1)
  })
})

/** 사건을 차례로 겪은 뒤 클라이언트가 알린 잃은 수 */
function run(events: CarryEvent[], from: Carry = CARRY_START): number {
  let state = from
  let lost = 0
  for (const e of events) {
    const step = carryAfter(state, e)
    state = step.state
    lost += step.lost
  }
  return lost
}

const offline = (groups: string[]): CarryEvent[] => groups.map((g) => ({ type: 'edit', groups: [g], live: false }))
const SYNCED: CarryEvent = { type: 'synced' }
const ROLLED: CarryEvent = { type: 'rolled' }
const RETIRE: CarryEvent = { type: 'retire' }
const RETIRED: CarryEvent = { type: 'retired' }
const REFUSED: CarryEvent = { type: 'refused' }

/** 다시 연결 경로 × 다시 붙은 뒤 받은 닫힘 → 끊긴 동안의 편집 다음에 겪는 사건(옛 연결이 받는 차례가 다른 꼴 포함) */
const PATHS: Record<string, Record<string, CarryEvent[][]>> = {
  // online이 먼저 새 provider를 만들고, 소켓이 열린 옛 연결은 물러난다
  'online 먼저': {
    '100': [[RETIRE, ROLLED, RETIRED, REFUSED], [RETIRE, REFUSED, ROLLED, RETIRED]],
    '4409': [[RETIRE, REFUSED, RETIRED], [RETIRE, RETIRED, REFUSED]],
    정상: [[RETIRE, SYNCED, RETIRED]],
  },
  // 옛 provider가 스스로 다시 붙는다(소켓이 닫혔다)
  'y-websocket 먼저': {
    '100': [[ROLLED]],
    '4409': [[REFUSED]],
    정상: [[SYNCED]],
  },
  // 옛 provider가 스스로 다시 붙은 데다 online으로 새 provider가 또 붙는다(같은 장 연결이 둘)
  둘다: {
    // 옛 provider가 봉인 직전에 다시 맞춰 편집을 보냈고 그 연결이 100을 받는다. 새 연결은 거절된다
    '100': [[SYNCED, RETIRE, ROLLED, RETIRED, REFUSED], [SYNCED, RETIRE, REFUSED, ROLLED, RETIRED]],
    // 둘 다 거절된다: 한 번만 센다
    '4409': [[REFUSED, REFUSED], [RETIRE, REFUSED, REFUSED, RETIRED]],
    정상: [[SYNCED, RETIRE, SYNCED, RETIRED]],
  },
}

// 잃은 셈: 봉인 전에 끊겨 서버가 받지 못한 채 거절되면 클라이언트가 묶음마다 하나, 그 밖에는 서버가 센다(100·106) 또는 들어갔다
const WANT: Record<string, number> = { '100': 0, '4409': 1, 정상: 0 }

describe('다시 연결 때 서버가 받지 못한 내 편집의 셈(#312) — 끊김 시점 × 다시 연결 경로 × 받은 닫힘 × 편집 종류', () => {
  const cases = kinds().flatMap(([kind, doc, first, second]) => {
    const groups = [...groupsOf(doc, first), ...groupsOf(doc, second)]
    return Object.entries(PATHS).flatMap(([path, byClose]) =>
      Object.entries(byClose).flatMap(([close, orders]) =>
        orders.map((after, i) => ({ kind, path, close, order: i, groups, after })),
      ),
    )
  })

  test.each(cases)('봉인 전 끊김 · $path · $close · $kind (차례 $order)', ({ groups, after, close }) => {
    expect(run([...offline(groups), ...after])).toBe(WANT[close])
  })

  // 봉인 뒤에 끊김: 맞춰진 연결이 이미 100을 받았다. 그 뒤 옛 문서 편집은 rollover.ts가 센다(여기서 또 세지 않는다)
  test.each(cases)('봉인 뒤 끊김 · $path · $close · $kind (차례 $order)', ({ groups, after }) => {
    expect(run([ROLLED, ...offline(groups), ...after])).toBe(0)
  })

  test('맞춰진 연결로 바로 간 편집은 거절돼도 세지 않는다(서버가 받았다)', () => {
    expect(run([{ type: 'edit', groups: ['textboxes\u0000t1'], live: true }, REFUSED])).toBe(0)
  })

  test('다른 것을 고쳤으면 묶음마다 하나씩 센다', () => {
    expect(run([...offline(['textboxes\u0000t1', 'textboxes\u0000t2', 'textboxes\u0000t1']), REFUSED])).toBe(2)
  })

  test('거절된 뒤 정리가 끝나면 그 뒤 옛 문서 편집은 여기서 세지 않는다(rollover.ts가 센다)', () => {
    expect(run([...offline(['textboxes\u0000t1']), REFUSED, ...offline(['textboxes\u0000t2'])])).toBe(1)
  })

  test('물러나는 옛 연결이 있는 동안 한 편집도 그 연결의 소식을 기다려 함께 센다', () => {
    expect(run([...offline(['textboxes\u0000t1']), RETIRE, REFUSED, ...offline(['textboxes\u0000t2']), RETIRED])).toBe(2)
  })
})
