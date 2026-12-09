import { expect, type Page } from '@playwright/test'
import { apiAs, freshKakaoId, Hands } from './helpers'

/** #424 #426 떠나기 가드의 history 시험(leavehistory*.spec.ts)이 같이 쓰는 것. */

/** 두 폭. 설정 파일을 건드리지 않고 시험 안에서 갈아 끼운다(데스크톱 폭은 터치·모바일 흉내를 끈다) */
export const WIDTHS = [
  { width: 390, use: { viewport: { width: 390, height: 844 } } },
  { width: 1280, use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 } },
] as const

export const dialogOf = (page: Page) => page.getByRole('alertdialog', { name: '저장을 확인하지 못한 변경이 있어요' })
/** 지금 화면이 탭 닫기·새로고침에 브라우저 확인을 거는지 */
export const asksOnUnload = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
export const connected = (page: Page) => expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')

/**
 * 펜으로 획을 긋고, 그 획이 「못 보낸 변경」으로 잡혀 떠나기 경고(beforeunload)가 걸릴 때까지 기다린다.
 * 긋자마자 뒤로를 누르면 가드 항목이 서기 전에 앞 문서로 떠나 창이 뜨지 않는다(#437, 느린 러너에서 #417 이 획~뒤로 13ms 로 졌다).
 */
export async function strokeUntilGuarded(page: Page, points: { x: number; y: number }[]) {
  await (await Hands.on(page)).penStroke(points)
  await expect.poll(() => asksOnUnload(page)).toBe(true)
}

export type Before = { kind: 'none' } | { kind: 'inApp' } | { kind: 'document'; path: string }

/** 앞 항목을 만들고 노트를 열어, 끊긴 채 획 하나를 긋고 뒤로를 눌러 창을 띄운다 */
export async function askingBack(page: Page, before: Before) {
  const owner = await apiAs(page.context(), freshKakaoId())
  const note = (await owner('POST', '/api/notes', { name: '기록 표', memberLimit: 2 })) as { id: string }
  const noteUrl = new RegExp(`/note/${note.id}$`)
  if (before.kind === 'inApp') {
    await page.goto('/')
    await page.getByRole('link', { name: /기록 표/ }).click()
  } else {
    if (before.kind === 'document') await page.goto(before.path)
    await page.goto(`/note/${note.id}`)
  }
  await connected(page)
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
  const v = (await page.locator('.page-viewport').boundingBox())!
  await strokeUntilGuarded(page, [
    { x: v.x + 100, y: v.y + 100 },
    { x: v.x + 200, y: v.y + 150 },
  ])
  await page.goBack()
  await expect(dialogOf(page)).toBeVisible()
  return { noteUrl }
}

/**
 * 떠나는 순간까지 끊긴 채로 「떠나기」를 누른다: 획이 아직 못 보낸 것임을 창과 브라우저 상태로 확인한다(#426).
 * 앞이 다른 문서면 끊긴 채 도착할 수 있게 그 응답만 시험이 준다.
 */
export async function leaveWhileOffline(page: Page, before: Before) {
  if (before.kind === 'document') {
    await page.route(`**${before.path}`, (route) => route.fulfill({ contentType: 'text/plain', body: '다른 문서' }))
  }
  await expect(dialogOf(page)).toContainText('떠나면 사라질 수 있어요')
  // 연결이 돌아오지 않았다. bfcache 에서 되살아난 문서는 끊김 흉내 중에도 navigator.onLine 이 true 라 화면의 연결 표시를 본다
  await expect(page.locator('.connection-pill').first()).not.toContainText('실시간 연결됨')
  await dialogOf(page).getByRole('button', { name: '떠나기' }).click()
}
