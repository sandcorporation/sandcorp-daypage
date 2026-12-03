import { expect, test, type Page } from './fixtures'
import { openNote, type Saved, newBoxFocused } from './helpers'

// #309 ⠿로 서식을 바꾼 뒤 도구 막대 되돌리기는 그 서식만 되돌린다(상자를 지우지 않는다). 편집기 안 Ctrl+Z도 같은 이력.

const undoButton = (page: Page) => page.locator('.toolbar').getByRole('button', { name: '되돌리기', exact: true })

/** 되돌리기 뒤: 상자는 남고 글은 그대로, 굵게만 풀렸다 */
async function onlyBoldUndone(page: Page, saved: Saved) {
  await expect(page.locator('.textbox-editor strong')).toHaveCount(0)
  await expect(page.locator('.textbox-editor')).toHaveText('hello')
  expect(saved.boxes().length).toBe(1)
}

test.describe('1280 마우스', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('#309 1280: ⠿ → 굵게 → 도구 막대 되돌리기면 굵게만 풀리고, 다시하기면 다시 굵다', async ({ page }) => {
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.keyboard.press('t')
    await page.mouse.click(frame.x + frame.width / 3, frame.y + frame.height / 3)
    await newBoxFocused(page)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)

    await page.getByRole('button', { name: /글 상자 옮기기/ }).click()
    await page.getByRole('button', { name: '굵게' }).click()
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')

    await undoButton(page).click()
    await onlyBoldUndone(page, saved)
    await page.locator('.toolbar').getByRole('button', { name: '다시하기', exact: true }).click()
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')
  })

  test('#309 1280 키보드: 서식 막대로 굵게 한 뒤 되돌리기가 켜지고, 편집기 안 Ctrl+Z는 굵게만 되돌린다', async ({ page }) => {
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.keyboard.press('t')
    await page.mouse.click(frame.x + frame.width / 3, frame.y + frame.height / 3)
    await newBoxFocused(page)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)
    await page.getByRole('button', { name: /글 상자 옮기기/ }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: '굵게' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')
    await expect(undoButton(page)).not.toHaveAttribute('aria-disabled', 'true')

    await page.keyboard.press('Escape')
    await expect(page.getByRole('textbox', { name: '글 상자' })).toBeFocused()
    await page.keyboard.press('ControlOrMeta+z')
    await onlyBoldUndone(page, saved)
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')
  })

  test('#316 1280 바꾼 단축키표: 글 상자 안에서 바꾼 키(되돌리기)·표준 키(다시하기)가 페이지 되돌리기로 간다', async ({ page }) => {
    // 계정 단축키: 되돌리기를 Alt+Z 하나로
    await page.route('**/api/me/shortcuts', (route) => route.fulfill({ json: { undo: ['Alt+Z'] } }))
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.keyboard.press('t')
    await page.mouse.click(frame.x + frame.width / 3, frame.y + frame.height / 3)
    await newBoxFocused(page)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.press('ControlOrMeta+b')
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')

    await page.keyboard.press('Alt+z')
    await onlyBoldUndone(page, saved)
    await page.keyboard.press('ControlOrMeta+y')
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')
    await page.keyboard.press('ControlOrMeta+z')
    await onlyBoldUndone(page, saved)
  })
})

test.describe('390 터치', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  test('#309 390: ⠿ → 굵게 → 도구 막대 되돌리기면 상자는 남고 굵게만 풀린다', { tag: '@nightly' }, async ({ page }) => {
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.getByRole('button', { name: /^글씨/ }).first().tap()
    await page.touchscreen.tap(frame.x + frame.width / 3, frame.y + frame.height / 3)
    await newBoxFocused(page)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)

    await page.getByRole('button', { name: /글 상자 옮기기/ }).tap()
    await page.getByRole('button', { name: '굵게' }).tap()
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')

    await undoButton(page).tap()
    await onlyBoldUndone(page, saved)
  })
})
