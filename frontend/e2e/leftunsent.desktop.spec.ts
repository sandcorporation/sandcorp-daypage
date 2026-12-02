import { expect, test } from '@playwright/test'
import { createNote, freshKakaoId, Hands, sealedPage, sealNow, todayPage } from './helpers'
import { connected, dialogOf } from './leavehistory'

/**
 * #432 연결이 끊겼다고 알았지만 소켓은 살아 있어 「못 보낸」 획이 서버에 닿는 때(브라우저는 offline 사건만 낸다). 같은 자리에
 * 겹쳐 그은 두 획은 한 줄로 보여도 따로 저장·집계된다: 기록의 「획 n개」와 장 보기가 그리는 획 수가 같다.
 */
test('#432 확인하지 못한 변경을 두고 떠났다 돌아오면 알리고, 봉인한 장의 획 수는 그리는 획 수와 같다', async ({ page }) => {
  const request = page.context().request
  const noteId = await createNote(request, { kakaoId: freshKakaoId() })
  await page.goto('/')
  await page.goto(`/note/${noteId}`)
  await connected(page)
  const v = (await page.locator('.page-viewport').boundingBox())!
  const hands = await Hands.on(page)
  const drawBoth = async () => {
    for (const y of [100, 200])
      await hands.mouseStroke([
        { x: v.x + 200, y: v.y + y },
        { x: v.x + 400, y: v.y + y },
      ])
  }
  const saved = async () => (await todayPage(request, noteId)).strokes.length

  await drawBoth()
  await expect.poll(saved, { timeout: 1_500, intervals: [20, 50, 100] }).toBe(2)
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })
    window.dispatchEvent(new Event('offline'))
  })
  await drawBoth()
  await page.goBack()
  await dialogOf(page).getByRole('button', { name: '떠나기' }).click()
  await expect(page).toHaveURL(/\/$/)
  await page.evaluate(() => void delete (navigator as { onLine?: boolean }).onLine)

  await page.goForward()
  await expect(page.getByRole('status').filter({ hasText: '떠날 때 저장을 확인하지 못한 변경 2개가 있었어요' })).toBeVisible()
  await expect.poll(saved, { timeout: 1_000, intervals: [20, 50, 100] }).toBe(4)

  await sealNow(request, noteId)
  const { strokes } = await sealedPage(request, noteId)
  expect(strokes).toHaveLength(4)
  await page.goto(`/note/${noteId}/history`)
  await expect(page.locator('.history-meta').first()).toContainText('획 4개')
})
