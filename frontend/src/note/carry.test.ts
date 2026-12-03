import { describe, expect, test } from 'vitest'
import * as Y from 'yjs'
import { addTextBox } from '../page/doc'
import { addPhoto } from '../page/photos'
import { CARRY_START, carryAfter, editCount, type Carry, type CarryEvent } from './carry'

/** 한 transaction이 센 수(editCount) */
function countOf(doc: Y.Doc, change: () => void): number {
  let count = 0
  const take = (tr: Y.Transaction) => void (count = editCount(tr))
  doc.on('afterTransaction', take)
  change()
  doc.off('afterTransaction', take)
  return count
}

const BOX = { id: 't1', x: 0, y: 0, width: 200, color: '#000000', font: 'hand' as const, fontSize: 20, author: 'a' }
const photo = (id: string, order: number) => ({ id, x: 0, y: 0, width: 10, height: 10, src: `${id}.jpg`, author: 'a', createdAt: order, order })
const STROKES = ['abcdefghijklmnop0000', 'abcdefghijklmnop1111', 'abcdefghijklmnop2222', 'abcdefghijklmnop3333']

/** 앞 장: 획 넷, 글 상자 둘, 사진 둘, 레이어 둘(backend/tests/test_sealing_boundary.py old_page와 같은 모양) */
function oldPage(): Y.Doc {
  const doc = new Y.Doc()
  const strokes = doc.getMap<Y.Map<unknown>>('strokes')
  for (const k of STROKES) strokes.set(k, new Y.Map())
  addTextBox(doc, BOX)
  addTextBox(doc, { ...BOX, id: 't2' })
  addPhoto(doc, photo('p0', 0))
  addPhoto(doc, photo('p1', 1))
  const layers = doc.getMap('layers')
  for (const [k, v] of Object.entries({ 'L1/order': 1, 'L1/name': '하나', 'L2/order': 2, 'L2/name': '둘' })) layers.set(k, v)
  return doc
}

const strokesOf = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>('strokes')

// 서버가 닫힌 장으로 온 갱신을 세는 규칙과 같은 동작표(backend/tests/test_sealing_boundary.py ACTIONS, #298·#302·#409):
// 동작 하나(transaction) = 1개. 서버 쪽 시험은 같은 동작이 갱신 하나로 가서 lost 1이 됨을 보인다.
const ACTIONS: Record<string, (doc: Y.Doc) => void> = {
  '획 여럿 옮기기': (doc) => STROKES.forEach((k) => strokesOf(doc).get(k)!.set('points', [5, 6, 0.5])),
  '선택 지우기': (doc) => {
    STROKES.slice(0, 3).forEach((k) => strokesOf(doc).delete(k))
    doc.getMap('textboxes').delete('t1')
  },
  '레이어 지우기': (doc) => {
    STROKES.slice(0, 2).forEach((k) => strokesOf(doc).delete(k))
    for (const k of ['L1/order', 'L1/name']) doc.getMap('layers').delete(k)
  },
  지우개: (doc) => {
    strokesOf(doc).set(`${STROKES[0]}aaaa`, new Y.Map())
    strokesOf(doc).set(`${STROKES[0]}bbbb`, new Y.Map())
    strokesOf(doc).delete(STROKES[0])
  },
  '사진 순서': (doc) => {
    const photos = doc.getMap<Y.Map<unknown>>('photos')
    photos.get('p1')!.set('order', 0)
    photos.get('p0')!.set('order', 1)
  },
  '레이어 순서': (doc) => {
    doc.getMap('layers').set('L1/order', 3)
    doc.getMap('layers').set('L2/order', 0.5)
  },
  '글 상자 둘의 글자': (doc) => {
    for (const id of ['t1', 't2']) {
      const content = doc.getMap<Y.Map<unknown>>('textboxes').get(id)!.get('content') as Y.XmlFragment
      content.insert(0, [new Y.XmlText('!')])
    }
  },
  '앞 장 것과 새 것': (doc) => {
    strokesOf(doc).get(STROKES[0])!.set('points', [9, 9, 0.5])
    strokesOf(doc).set('freshstroke00000', new Y.Map())
  },
}

describe('편집 셈의 단위: 동작(transaction) 하나 = 1개(#409)', () => {
  test.each(Object.entries(ACTIONS))('%s: 몇 개를 건드렸어도 1개', (_, act) => {
    const doc = oldPage()
    expect(countOf(doc, () => doc.transact(() => act(doc)))).toBe(1)
  })

  test('선택해서 다섯 개를 지워도 1개, 따로 다섯 번 지우면 5개', () => {
    const doc = new Y.Doc()
    const strokes = strokesOf(doc)
    const ids = ['a', 'b', 'c', 'd', 'e'].map((c) => `${c}`.repeat(16))
    ids.forEach((k) => strokes.set(k, new Y.Map()))
    expect(countOf(doc, () => doc.transact(() => ids.forEach((k) => strokes.delete(k))))).toBe(1)
    ids.forEach((k) => strokes.set(k, new Y.Map()))
    let total = 0
    for (const k of ids) total += countOf(doc, () => strokes.delete(k))
    expect(total).toBe(5)
  })

  test('장이 정하는 meta만 바꾸면 세지 않는다', () => {
    const doc = new Y.Doc()
    expect(countOf(doc, () => doc.getMap('meta').set('paper', 'x'))).toBe(0)
  })

  test('맨 위 맵이 아닌 것(맨 위 배열 등)과 아무것도 안 바꾼 동작은 세지 않는다', () => {
    const doc = new Y.Doc()
    expect(countOf(doc, () => doc.getArray('misc').push([1]))).toBe(0)
    expect(countOf(doc, () => doc.transact(() => {}))).toBe(0)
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

/** 맞춰진 연결 없이 한 동작 n개 */
const offline = (n: number): CarryEvent[] => Array.from({ length: n }, () => ({ type: 'edit', live: false }))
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
    // #462 지난 장 키로 다시 붙은 연결을 서버가 맞추기 전에 거절하지 않고 받는다: 맞춘 뒤 100이 온다(서버가 행선·106으로 센다)
    '맞춘 뒤 100': [[RETIRE, SYNCED, RETIRED, ROLLED], [RETIRE, SYNCED, ROLLED, RETIRED]],
  },
  // 옛 provider가 스스로 다시 붙는다(소켓이 닫혔다)
  'y-websocket 먼저': {
    '100': [[ROLLED]],
    '4409': [[REFUSED]],
    정상: [[SYNCED]],
    '맞춘 뒤 100': [[SYNCED, ROLLED], [SYNCED, ROLLED, ROLLED]],
  },
  // 옛 provider가 스스로 다시 붙은 데다 online으로 새 provider가 또 붙는다(같은 장 연결이 둘)
  둘다: {
    // 옛 provider가 봉인 직전에 다시 맞춰 편집을 보냈고 그 연결이 100을 받는다. 새 연결은 거절된다
    '100': [[SYNCED, RETIRE, ROLLED, RETIRED, REFUSED], [SYNCED, RETIRE, REFUSED, ROLLED, RETIRED]],
    // 둘 다 거절된다: 한 번만 센다
    '4409': [[REFUSED, REFUSED], [RETIRE, REFUSED, REFUSED, RETIRED]],
    정상: [[SYNCED, RETIRE, SYNCED, RETIRED]],
    '맞춘 뒤 100': [[SYNCED, RETIRE, SYNCED, RETIRED, ROLLED]],
  },
}

// 끊긴 동안 한 동작 수
const ACTION_COUNT = 3

// 잃은 셈: 봉인 전에 끊겨 서버가 받지 못한 채 거절되면 클라이언트가 동작마다 하나, 그 밖에는 서버가 센다(100·106) 또는 들어갔다
// 지난 장 키로 맞춘 뒤 100(#462)이면 끊긴 동안의 편집이 sync로 서버에 갔다: 서버가 센다(여기서는 0). 이제 「잃음」 셈이 세는 것은 맞추기 전에 4409로 거절되는 연결뿐이다
const WANT: Record<string, number> = { '100': 0, '4409': ACTION_COUNT, 정상: 0, '맞춘 뒤 100': 0 }

describe('다시 연결 때 서버가 받지 못한 내 편집의 셈(#312) — 끊김 시점 × 다시 연결 경로 × 받은 닫힘', () => {
  const cases = Object.entries(PATHS).flatMap(([path, byClose]) =>
    Object.entries(byClose).flatMap(([close, orders]) => orders.map((after, i) => ({ path, close, order: i, after }))),
  )

  test.each(cases)('봉인 전 끊김 · $path · $close (차례 $order)', ({ after, close }) => {
    expect(run([...offline(ACTION_COUNT), ...after])).toBe(WANT[close])
  })

  // 봉인 뒤에 끊김: 맞춰진 연결이 이미 100을 받았다. 그 뒤 옛 문서 편집은 rollover.ts가 센다(여기서 또 세지 않는다)
  test.each(cases)('봉인 뒤 끊김 · $path · $close (차례 $order)', ({ after }) => {
    expect(run([ROLLED, ...offline(ACTION_COUNT), ...after])).toBe(0)
  })

  test('맞춰진 연결로 바로 간 편집은 거절돼도 세지 않는다(서버가 받았다)', () => {
    expect(run([{ type: 'edit', live: true }, REFUSED])).toBe(0)
  })

  test('같은 항목을 고쳤어도 동작마다 하나씩 센다(서버가 하나씩 받았다면 센 것과 같다)', () => {
    expect(run([...offline(3), REFUSED])).toBe(3)
  })

  test('거절된 뒤 정리가 끝나면 그 뒤 옛 문서 편집은 여기서 세지 않는다(rollover.ts가 센다)', () => {
    expect(run([...offline(1), REFUSED, ...offline(1)])).toBe(1)
  })

  test('물러나는 옛 연결이 있는 동안 한 편집도 그 연결의 소식을 기다려 함께 센다', () => {
    expect(run([...offline(1), RETIRE, REFUSED, ...offline(1), RETIRED])).toBe(2)
  })
})
