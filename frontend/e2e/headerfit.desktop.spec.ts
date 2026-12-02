import { expect, test } from '@playwright/test'
import { openNote } from './helpers'

// #192 1280 마우스: 노트 이름이 길어도 머리말이 두 줄로 불어 지면을 밀지 않는다(이름이 말줄임으로 줄어든다).
test.use({ viewport: { width: 1280, height: 800 } })

test('#192 1280: 60자 이름이어도 머리말은 한 줄 높이를 지키고 단추 묶음이 이름 옆에 있다', async ({ page }) => {
  await openNote(page)
  const header = page.locator('.note-header')
  const before = (await header.boundingBox())!.height
  await page.getByRole('button', { name: /^노트 이름 바꾸기/ }).click()
  const input = page.getByRole('textbox', { name: '노트 이름' })
  await input.fill('가나다라마바사아자차카타파하 '.repeat(5).slice(0, 60))
  await input.press('Enter')
  await expect(page.getByRole('button', { name: /^노트 이름 바꾸기: 가나다/ })).toBeVisible()
  const after = await page.evaluate(() => {
    const head = document.querySelector('.note-header')!.getBoundingClientRect()
    const left = document.querySelector('.note-header-left')!.getBoundingClientRect()
    const right = document.querySelector('.note-header-right')!.getBoundingClientRect()
    return { height: head.height, sameRow: right.top < left.bottom && left.top < right.bottom, noSideScroll: document.documentElement.scrollWidth <= innerWidth }
  })
  expect(after.height).toBeLessThanOrEqual(before + 1)
  expect(after.sameRow).toBe(true)
  expect(after.noSideScroll).toBe(true)
})
