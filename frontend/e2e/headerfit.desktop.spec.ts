import { expect, test } from '@playwright/test'
import { openNote } from './helpers'

// #192 1280 마우스: 닉네임이 길어도 머리말이 한 줄 높이를 지킨다(얼굴 자리를 셋까지만 잡는다). 닉네임은 칸마다 무작위다.
test.use({ viewport: { width: 1280, height: 800 } })

test('#192 1280: 머리말이 닉네임 길이와 상관없이 한 줄 높이다', async ({ page }) => {
  await openNote(page)
  const head = await page.evaluate(() => ({
    header: document.querySelector('.note-header')!.getBoundingClientRect().height,
    sub: document.querySelector('.note-sub')!.getBoundingClientRect().height,
    right: document.querySelector('.note-header-right')!.getBoundingClientRect().top < document.querySelector('.note-header-left')!.getBoundingClientRect().bottom,
  }))
  expect(head.right).toBe(true)
  expect(head.header).toBeLessThan(80)
  expect(head.sub).toBeLessThan(24)
})
