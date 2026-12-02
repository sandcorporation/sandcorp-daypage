import { expect, test } from '@playwright/test'
import { Hands, openNote, savedStrokes } from './helpers'

// #185 이름 칸 밖 종이를 눌러 이름 편집을 끝낼 때 그 누름이 종이에 점을 찍지 않는다. 이름은 저장된다.
test.use({ viewport: { width: 1280, height: 800 } })

test('#185 이름을 고치다 종이를 눌러 끝내면 이름이 저장되고 점은 찍히지 않는다', async ({ page }) => {
  const saved = await openNote(page)
  const hands = await Hands.on(page)
  await page.getByRole('button', { name: /^노트 이름 바꾸기/ }).click()
  await page.getByRole('textbox', { name: '노트 이름' }).fill('새 이름')
  const at = { x: 640, y: 400 }
  // 종이에 닿는 한 번의 짧은 긋기(점)
  await hands.mouseStroke([at, { x: at.x + 1, y: at.y }])
  await expect(page.getByRole('button', { name: '노트 이름 바꾸기: 새 이름' })).toBeVisible()
  expect(saved.strokes()).toHaveLength(0)
  // 누름을 삼키는 것은 편집을 끝내는 한 번뿐이다: 이어서 그으면 평소처럼 그려진다
  await hands.mouseStroke([at, { x: at.x + 80, y: at.y + 20 }])
  await savedStrokes(page, saved, 1)
})
