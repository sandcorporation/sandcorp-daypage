import { expect, test } from '@playwright/test'
import { openNote } from './helpers'

// #415-12 폰(390)의 아이콘 단추는 길게 누르면 이름이 뜬다. 마우스 없는 화면에서는 title 툴팁이 뜨지 않는다.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test('390 머리 줄 「기록」 아이콘을 길게 누르면 이름이 뜨고 기록 화면으로 가지 않는다', async ({ page }) => {
  await openNote(page)
  const box = (await page.getByRole('link', { name: '기록' }).boundingBox())!
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...at, id: 1 }] })
  const bubble = page.locator('.name-bubble')
  await expect(bubble).toHaveText('기록')
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  // 손을 뗀 뒤 클릭이 오면 기록으로 간다. 두 프레임을 지나도 노트에 남아 있어야 한다
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  expect(new URL(page.url()).pathname).not.toMatch(/\/history$/)
})
