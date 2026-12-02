import { expect, type Page } from '@playwright/test'
import { apiAs, freshKakaoId, Hands } from './helpers'

/**
 * #413 홈에서 노트로 들어가 연결이 끊긴 채 그은 뒤 브라우저 뒤로를 누른다. 앱 안 링크로 나갈 때와 같은 「아직 보내지 못한 변경이 있어요」 창이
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
  const hands = await Hands.on(page)
  await hands.penStroke([
    { x: v.x + 100, y: v.y + 100 },
    { x: v.x + 160, y: v.y + 130 },
    { x: v.x + 200, y: v.y + 150 },
  ])

  const dialog = page.getByRole('alertdialog', { name: '아직 보내지 못한 변경이 있어요' })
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
  await (await Hands.on(page)).penStroke([
    { x: v.x + 100, y: v.y + 100 },
    { x: v.x + 200, y: v.y + 150 },
  ])
  await page.goBack()
  const dialog = page.getByRole('alertdialog', { name: '아직 보내지 못한 변경이 있어요' })
  await dialog.getByRole('button', { name: '떠나기' }).click()
  // 오프라인이라 홈 목록은 못 읽어도 주소는 홈이다
  await expect(page).toHaveURL(/\/$/)
}
