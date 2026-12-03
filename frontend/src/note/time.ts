const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

export function millisUntil(isoMoment: string, nowMs: number): number {
  return Math.max(0, new Date(isoMoment).getTime() - nowMs)
}

export function formatCountdown(ms: number): string {
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}

const HOUR_MS = 3600 * 1000
const DAY_MS = 24 * HOUR_MS
const KST_OFFSET_MS = 9 * HOUR_MS

/** openedAt에 연 장을 sealHour(KST)에 봉인하기로 바꾸면 봉인될 순간(ms). 서버 `reschedule_open_page`와 같게
 * 연 뒤 처음 오는 그 시각이다(연 순간과 같으면 다음 날). */
export function dueAfterOpen(openedAt: string, sealHour: number): number {
  const opened = new Date(openedAt).getTime()
  const sameDay = new Date(opened + KST_OFFSET_MS).setUTCHours(sealHour, 0, 0, 0) - KST_OFFSET_MS
  return sameDay > opened ? sameDay : sameDay + DAY_MS
}

/** 봉인 시각을 sealHour(KST)로 바꾸면 openedAt에 연 장이 nowMs(서버 시각)에 바로 보관되는가.
 * 연 뒤 처음 오는 그 시각이 이미 왔으면(서버: due_at <= now) 보관된다. */
export function sealsImmediately(openedAt: string, sealHour: number, nowMs: number): boolean {
  return dueAfterOpen(openedAt, sealHour) <= nowMs
}

/** 다가올 순간을 nowMs(서버 시각)에서 본 KST로 `오늘 20:00`·`내일 04:00`, 그보다 멀면 `10월 17일 (토) 04:00`. */
export function formatUpcoming(atMs: number, nowMs: number): string {
  const day = (ms: number) => Math.floor((ms + KST_OFFSET_MS) / DAY_MS)
  const iso = new Date(atMs).toISOString()
  const ahead = day(atMs) - day(nowMs)
  const when = ahead === 0 ? '오늘' : ahead === 1 ? '내일' : formatShortDate(new Date(atMs + KST_OFFSET_MS).toISOString().slice(0, 10))
  return `${when} ${formatClock(iso)}`
}

/** 같은 날짜의 둘째 장부터 붙는 꼬리: ` 2번째`(그날 몇 번째로 열린 장인지) */
export function seqSuffix(seq: number): string {
  return seq > 1 ? ` ${seq}번째` : ''
}

/** 머리의 꼬리: ` 2번째 장`(「2번째」만으로는 무엇의 순번인지 안 읽힌다, #420-14) */
export function seqTail(seq: number): string {
  return seq > 1 ? ` ${seq}번째 장` : ''
}

const SEQ_WORDS: Record<number, string> = { 1: '첫', 2: '두', 3: '세', 4: '네', 5: '다섯', 6: '여섯', 7: '일곱', 8: '여덟', 9: '아홉', 10: '열' }
/** 읽어 주는 이름: `두 번째 페이지` */
export function seqName(seq: number): string {
  return SEQ_WORDS[seq] ? `${SEQ_WORDS[seq]} 번째 페이지` : `${seq}번째 페이지`
}

/** 페이지 키(`2026-10-21`, `2026-10-21-2`)를 (날짜, 순번)으로 */
export function parsePageKey(key: string): { date: string; seq: number } {
  return { date: key.slice(0, 10), seq: key.length > 10 ? Number(key.slice(11)) || 1 : 1 }
}

/** `04:00` 형식(KST). */
export function formatClock(iso: string): string {
  const d = new Date(iso)
  const kst = new Date(d.getTime() + 9 * 3600 * 1000)
  return `${String(kst.getUTCHours()).padStart(2, '0')}:${String(kst.getUTCMinutes()).padStart(2, '0')}`
}

export const kstDay = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10)

/** `2026-12-02` → `12월 2일` */
const monthDay = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`

/**
 * 지금 쓰는 장이 자정(KST)을 넘겼으면 `12월 2일 21:00부터`: 날짜만 보이면 오늘과 달라 보인다(#443-33). 새 페이지 시각은
 * 정시라서, 정시가 아닌 때 열린 장(바로 보관 뒤)은 같은 날이어도 몇 시부터인지 보인다(#452-30). 아니면 null
 */
export function formatSince(startedAt: string, nowMs: number): string | null {
  const day = kstDay(startedAt)
  const clock = formatClock(startedAt)
  return day === kstDay(new Date(nowMs).toISOString()) && clock.endsWith(':00') ? null : `${monthDay(day)} ${clock}부터`
}

/**
 * 하루를 다 채우지 않은 페이지의 시간 범위 `00:00–11:00`. 자정(KST 00:00)부터 자정까지 꼬박 하루면 null.
 * 새 페이지 시각이 04:00 인 노트의 꼬박 하루(04:00–다음 날 04:00)는 날짜를 넘으므로 기간을 보인다(#419).
 * 끝이 시작과 다른 날이면 끝에 날짜를 붙인다(`22:00–12월 2일 21:48`) — 날짜 없이는 22:00부터 21:48까지가 하루 안인지 헷갈린다.
 */
export function formatHourRange(openedAt: string, closedAt: string): string | null {
  const ms = new Date(closedAt).getTime() - new Date(openedAt).getTime()
  if (ms === 24 * 3600 * 1000 && formatClock(openedAt) === '00:00') return null
  const endDay = kstDay(closedAt)
  const endDate = endDay === kstDay(openedAt) ? '' : `${monthDay(endDay)} `
  return `${formatClock(openedAt)}–${endDate}${formatClock(closedAt)}`
}

/**
 * 기록 큰 제목 밑에 보이는 기간(`22:00–12월 2일 21:48`)과, 정시가 아닌 때 보관된 장의 까닭.
 * 새 페이지 시각은 정시라서, 분이 0이 아닌 끝은 시각을 바꾼 순간 바로 보관된 장이다. 꼬박 하루 장은 null.
 */
export function formatPagePeriod(openedAt: string, closedAt: string): { range: string; reason: string | null } | null {
  const range = formatHourRange(openedAt, closedAt)
  if (!range) return null
  const early = !formatClock(closedAt).endsWith(':00')
  return { range, reason: early ? '새 페이지 시각을 바꾸는 순간 보관됐어요' : null }
}

/** 페이지 키를 `10월 21일 (수) 2번째` 형식으로 */
export function formatPageKey(key: string): string {
  const { date, seq } = parsePageKey(key)
  return formatShortDate(date) + seqSuffix(seq)
}

/** `10월 14일 (수)` 형식. */
export function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
  return `${m}월 ${d}일 (${weekday})`
}
