import { expect, test } from '@playwright/test'
import { openNote } from './helpers'

// #414 폰(390): 연결이 끊기면 빨간 점만이 아니라 짧은 말도 보인다. 연결됨은 점만.
test.use({ viewport: { width: 390, height: 844 } })

test('#414 390 오프라인이면 짧은 말이 점 옆에 보이고, 연결됨은 점만이다', async ({ page }) => {
  await openNote(page)
  const pill = page.locator('.connection-pill')
  await expect(pill).toContainText('실시간 연결됨 · 자동 저장')
  await expect(pill.locator('.pill-short')).toBeHidden()
  await page.context().setOffline(true)
  await expect(pill.locator('.pill-short')).toBeVisible()
  await expect(pill.locator('.pill-short')).toHaveText('오프라인 · 탭 닫지 마세요')
  const box = (await pill.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= 390)).toBe(true)
  await page.context().setOffline(false)
  await expect(pill.locator('.pill-short')).toBeHidden()
})
