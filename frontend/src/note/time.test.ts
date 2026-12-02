// @vitest-environment node
import {
  dueAfterOpen,
  formatCountdown,
  formatPageDate,
  seqName,
  seqTail,
  formatUpcoming,
  millisUntil,
  formatHourRange,
  formatPagePeriod,
  formatPageKey,
  parsePageKey,
  sealsImmediately,
  seqSuffix,
} from './time'

test('KST 23:59:50이면 새 장까지 00:00:10이 남는다', () => {
  const now = new Date('2026-10-15T23:59:50+09:00').getTime()
  expect(formatCountdown(millisUntil('2026-10-16T00:00:00+09:00', now))).toBe('00:00:10')
})

test('카운트다운은 시·분·초를 두 자리로 쓴다', () => {
  const now = new Date('2026-10-15T16:01:48+09:00').getTime()
  expect(formatCountdown(millisUntil('2026-10-16T00:00:00+09:00', now))).toBe('07:58:12')
})

test('자정이 지나면 00:00:00에서 멈춘다', () => {
  const now = new Date('2026-10-16T00:00:03+09:00').getTime()
  expect(formatCountdown(millisUntil('2026-10-16T00:00:00+09:00', now))).toBe('00:00:00')
})

test('장 날짜는 시안 형식으로 쓴다', () => {
  expect(formatPageDate('2026-10-15')).toBe('2026. 10. 15 (목)')
  expect(formatPageDate('2026-10-11')).toBe('2026. 10. 11 (일)')
})

describe('페이지 키와 기간 표시', () => {
  test('같은 날짜의 둘째 장부터 「n번째」가 붙는다', () => {
    expect(seqSuffix(1)).toBe('')
    expect(seqSuffix(2)).toBe(' 2번째')
    expect(formatPageKey('2026-10-21')).toBe('10월 21일 (수)')
    expect(formatPageKey('2026-10-21-2')).toBe('10월 21일 (수) 2번째')
    expect(parsePageKey('2026-10-21-3')).toEqual({ date: '2026-10-21', seq: 3 })
  })

  test('폰 머리 꼬리는 「n번째 장」, 읽는 이름은 「두 번째 페이지」(#420-14)', () => {
    expect(seqTail(1)).toBe('')
    expect(seqTail(2)).toBe(' 2번째 장')
    expect(seqName(2)).toBe('두 번째 페이지')
    expect(seqName(3)).toBe('세 번째 페이지')
    expect(seqName(12)).toBe('12번째 페이지')
  })

  test('하루를 다 채우지 않은 페이지만 시간 범위를 보인다', () => {
    expect(formatHourRange('2026-10-21T00:00:00+09:00', '2026-10-22T00:00:00+09:00')).toBeNull()
    expect(formatHourRange('2026-10-21T00:00:00+09:00', '2026-10-21T11:00:00+09:00')).toBe('00:00–11:00')
    expect(formatHourRange('2026-10-21T04:00:00+09:00', '2026-10-22T11:00:00+09:00')).toBe('04:00–10월 22일 11:00')
  })

  test('끝이 다른 날이면 끝에 날짜를 붙인다(밤 10시부터 다음 날 밤 9시 48분)', () => {
    expect(formatHourRange('2026-12-01T22:00:00+09:00', '2026-12-02T21:48:00+09:00')).toBe('22:00–12월 2일 21:48')
    expect(formatHourRange('2026-12-31T22:00:00+09:00', '2027-01-01T09:00:00+09:00')).toBe('22:00–1월 1일 09:00')
    // 같은 날이면 붙이지 않는다
    expect(formatHourRange('2026-12-02T01:00:00+09:00', '2026-12-02T21:48:00+09:00')).toBe('01:00–21:48')
  })

  test('바로 보관한 장은 보관한 시각(분 단위)까지, 그 다음 장은 그때부터 보인다', () => {
    expect(formatHourRange('2026-10-21T00:00:00+09:00', '2026-10-21T14:07:41.123456+09:00')).toBe('00:00–14:07')
    expect(formatHourRange('2026-10-21T14:07:41.123456+09:00', '2026-10-22T08:00:00+09:00')).toBe('14:07–10월 22일 08:00')
  })
})

describe('기록 제목 밑 기간(#415-4)', () => {
  test('자정부터 자정까지 꼬박 하루 장은 기간이 없다', () => {
    expect(formatPagePeriod('2026-10-21T00:00:00+09:00', '2026-10-22T00:00:00+09:00')).toBeNull()
  })
  test('새 페이지 시각이 04:00 인 꼬박 하루 장은 날짜를 넘으므로 기간을 보인다(#419)', () => {
    expect(formatHourRange('2026-12-01T04:00:00+09:00', '2026-12-02T04:00:00+09:00')).toBe('04:00–12월 2일 04:00')
    expect(formatPagePeriod('2026-12-01T04:00:00+09:00', '2026-12-02T04:00:00+09:00')).toEqual({ range: '04:00–12월 2일 04:00', reason: null })
    expect(formatHourRange('2026-12-01T00:00:00+09:00', '2026-12-02T00:00:00+09:00')).toBeNull()
    // UTC 로 적힌 같은 시각도 KST 로 읽는다
    expect(formatHourRange('2026-11-30T19:00:00Z', '2026-12-01T19:00:00Z')).toBe('04:00–12월 2일 04:00')
  })
  test('정시에 끝난 장은 기간만, 끝 날짜가 다르면 날짜까지 보인다', () => {
    expect(formatPagePeriod('2026-10-21T04:00:00+09:00', '2026-10-22T11:00:00+09:00')).toEqual({ range: '04:00–10월 22일 11:00', reason: null })
  })
  test('정시가 아닌 때 끝난 장은 바꾼 순간 보관됐다는 까닭이 붙는다', () => {
    expect(formatPagePeriod('2026-10-21T00:00:00+09:00', '2026-10-21T14:07:41+09:00')).toEqual({
      range: '00:00–14:07',
      reason: '새 페이지 시각을 바꾸는 순간 보관됐어요',
    })
  })
})

describe('새 페이지 시각을 바꾸면 바로 보관인가, 다음 그 시각인가(#366)', () => {
  const at = (kst: string) => `${kst}+09:00`
  /** 저장 결과: 바로 보관이면 '바로', 아니면 서버 시각에서 본 다음 보관 순간 */
  const outcome = (opened: string, hour: number, now: string) => {
    const nowMs = new Date(at(now)).getTime()
    if (sealsImmediately(at(opened), hour, nowMs)) return '바로'
    return formatUpcoming(dueAfterOpen(at(opened), hour), nowMs)
  }

  test.each([
    // 페이지가 열린 뒤 그 시각이 지났으면 바로 — 열리기 전에 지난 오늘의 그 시각은 세지 않는다(리뷰에서 본 꼴)
    ['2026-10-15T20:30:00', 20, '2026-10-15T22:06:00', '내일 20:00'],
    ['2026-10-15T20:30:00', 21, '2026-10-15T22:06:00', '바로'],
    // 지금과 같은 순간도 지난 것이다(서버: due_at <= now)
    ['2026-10-15T00:00:00', 15, '2026-10-15T15:00:00', '바로'],
    ['2026-10-15T00:00:00', 16, '2026-10-15T15:00:00', '오늘 16:00'],
    // 열린 순간과 같은 시각은 다음 날
    ['2026-10-15T01:00:00', 1, '2026-10-15T15:00:00', '내일 01:00'],
    // 자정을 넘긴 뒤
    ['2026-10-15T23:00:00', 0, '2026-10-16T00:30:00', '바로'],
    ['2026-10-15T23:00:00', 23, '2026-10-16T00:30:00', '오늘 23:00'],
    ['2026-10-15T22:00:00', 4, '2026-10-15T23:30:00', '내일 04:00'],
  ])('%s에 연 페이지를 %i시로, 지금 %s → %s', (opened, hour, now, expected) => {
    expect(outcome(opened, hour, now)).toBe(expected)
  })

  test('내일보다 먼 순간은 날짜로 쓴다', () => {
    const now = new Date(at('2026-10-15T15:00:00')).getTime()
    expect(formatUpcoming(new Date(at('2026-10-17T04:00:00')).getTime(), now)).toBe('10월 17일 (토) 04:00')
  })
})
