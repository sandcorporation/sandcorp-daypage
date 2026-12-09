import { expect, type Page } from '@playwright/test'
import { apiAs, freshKakaoId } from './helpers'
import { strokeUntilGuarded } from './leavehistory'

/**
 * #413 홈에서 노트로 들어가 연결이 끊긴 채 그은 뒤 브라우저 뒤로를 누른다. 앱 안 링크로 나갈 때와 같은 「저장을 확인하지 못한 변경이 있어요」 창이
 * 뜨고, 머무르면 노트에 남고, 다시 연결돼 보낸 뒤에는 묻지 않고 한 번에 홈으로 간다(가드 항목이 걷혀 있다).
 */
export async function backGuardFlow(page: Page) {
  const owner = await apiAs(page.context(), freshKakaoId())
  await owner('POST', '/api/notes', { name: '뒤로 가드', memberLimit: 2 })
  await page.goto('/')
  await page.getByRole('link', { name: /뒤로 가드/ }).click()
  await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')

  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
  const v = (await page.locator('.page-viewport').boundingBox())!
  await strokeUntilGuarded(page, [
    { x: v.x + 100, y: v.y + 100 },
    { x: v.x + 160, y: v.y + 130 },
    { x: v.x + 200, y: v.y + 150 },
  ])

  const dialog = page.getByRole('alertdialog', { name: '저장을 확인하지 못한 변경이 있어요' })
  await page.goBack()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '머무르기' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/\/note\//)

  // 머문 뒤에도 가드가 다시 서 있어 한 번 더 누르면 또 묻는다
  await page.goBack()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '머무르기' }).click()

  // 다시 연결돼 서버가 받은 뒤에는 묻지 않고 한 번에 홈으로 간다
  await page.context().setOffline(false)
  await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('heading', { name: '새 노트 만들기' })).toBeVisible()
}

/** 끊긴 채 그은 뒤 뒤로 → 「떠나기」를 고르면 홈으로 간다 */
export async function backGuardLeave(page: Page) {
  const owner = await apiAs(page.context(), freshKakaoId())
  await owner('POST', '/api/notes', { name: '뒤로 가드', memberLimit: 2 })
  await page.goto('/')
  await page.getByRole('link', { name: /뒤로 가드/ }).click()
  await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
  const v = (await page.locator('.page-viewport').boundingBox())!
  await strokeUntilGuarded(page, [
    { x: v.x + 100, y: v.y + 100 },
    { x: v.x + 200, y: v.y + 150 },
  ])
  await page.goBack()
  const dialog = page.getByRole('alertdialog', { name: '저장을 확인하지 못한 변경이 있어요' })
  await dialog.getByRole('button', { name: '떠나기' }).click()
  // 오프라인이라 홈 목록은 못 읽어도 주소는 홈이다
  await expect(page).toHaveURL(/\/$/)
}

const GUARD_TITLE = '저장을 확인하지 못한 변경이 있어요'

/** 노트를 열고 오프라인으로 획 하나를 긋는다. `fromHome` 이 거짓이면 노트 주소를 바로 연다(앞 항목 없음) */
async function offlineStroke(page: Page, { fromHome = true } = {}) {
  const owner = await apiAs(page.context(), freshKakaoId())
  const note = await owner('POST', '/api/notes', { name: '뒤로 가드', memberLimit: 2 })
  if (fromHome) {
    await page.goto('/')
    await page.getByRole('link', { name: /뒤로 가드/ }).click()
  } else {
    await page.goto(`/note/${(note as { id: string }).id}`)
  }
  await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')
  await page.context().setOffline(true)
  await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
  const v = (await page.locator('.page-viewport').boundingBox())!
  await strokeUntilGuarded(page, [
    { x: v.x + 100, y: v.y + 100 },
    { x: v.x + 200, y: v.y + 150 },
  ])
}

/** #416 창을 띄운 채 연결이 돌아와 모두 보냈다 → 머무르기 → 뒤로 한 번에 앞 화면(홈) */
export async function backGuardStayAfterSent(page: Page) {
  await offlineStroke(page)
  const dialog = page.getByRole('alertdialog', { name: GUARD_TITLE })
  await page.goBack()
  await expect(dialog).toBeVisible()
  await page.context().setOffline(false)
  // 다 저장되면 제목이 바뀐다(#443)
  const saved = page.getByRole('alertdialog', { name: '모두 저장됐어요' })
  await expect(saved).toBeVisible()
  await saved.getByRole('button', { name: '머무르기' }).click()
  await expect(saved).toHaveCount(0)
  await page.goBack()
  await expect(page.getByRole('heading', { name: '새 노트 만들기' })).toBeVisible()
}

/** #417 창이 뜬 채 뒤로를 한 번 더 눌러도 노트에 남고, 떠나기를 골라야 앞 화면으로 간다 */
export async function backGuardTwice(page: Page) {
  await offlineStroke(page)
  const dialog = page.getByRole('alertdialog', { name: GUARD_TITLE })
  await page.goBack()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/note\//)
  await dialog.getByRole('button', { name: '떠나기' }).click()
  await expect(page).toHaveURL(/\/$/)
}

/** #418 앞 항목이 없는 노트(주소를 바로 연 탭)에서 떠나기를 고르면 첫 화면으로 간다 */
export async function backGuardFirstEntry(page: Page) {
  await offlineStroke(page, { fromHome: false })
  const dialog = page.getByRole('alertdialog', { name: GUARD_TITLE })
  await page.goBack()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '떠나기' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(dialog).toHaveCount(0)
}

/** #424 첫 항목 노트에서 떠난 뒤 「앞으로」: 노트가 열려 머물고(남은 가드 항목에 되튕기지 않고) 뒤로 한 번에 첫 화면이다 */
export async function backGuardForwardAfterLeave(page: Page) {
  await offlineStroke(page, { fromHome: false })
  const dialog = page.getByRole('alertdialog', { name: GUARD_TITLE })
  await page.goBack()
  await dialog.getByRole('button', { name: '떠나기' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.context().setOffline(false)
  await page.goForward()
  await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')
  await expect(page).toHaveURL(/\/note\//)
  await page.goBack()
  await expect(page).toHaveURL(/\/$/)
}
