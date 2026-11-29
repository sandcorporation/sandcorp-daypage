import { expect, test, type Page } from '@playwright/test'
import { openNote } from './helpers'

// #325 글 상자를 쓰다가 보기 단추(돌리기·확대·잉크 색)를 누르면 단추 동작만 하고 그 상자에 계속 쓴다.
// 「편집 중으로 보이는데 키가 단축키로 가는」 상태가 없다(R 보기 돌리기·E 지우개·F 집중이 먹히지 않는다).

const editor = (page: Page) => page.getByRole('textbox', { name: '글 상자' })

async function expectStillWriting(page: Page) {
  await expect(editor(page)).toBeFocused()
  await expect(page.locator('.textbox.is-focused')).toHaveCount(1)
}

test.describe('#325 1280 마우스', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('#325 1280 쓰다가 돌리기·확대·잉크 색을 누르고 「abc r」을 치면 상자에 들어가고 보기는 그대로다', async ({ page }) => {
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.keyboard.press('t')
    await page.mouse.click(frame.x + frame.width * 0.3, frame.y + frame.height / 3)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)
    await page.getByRole('button', { name: '시계 방향으로 돌리기', exact: true }).click()
    await expect(page.locator('.rotate-control')).toHaveAttribute('data-changed', 'true')
    await page.getByRole('button', { name: '확대', exact: true }).click()
    await expectStillWriting(page)
    await page.keyboard.type('abc r')
    await expect(editor(page)).toHaveText('helloabc r')
    // r(보기 돌리기)가 단축키로 가지 않았다: 한 번 돌린 그대로(원위치 단추로 한 번에 돌아온다)
    await page.getByRole('button', { name: '돌리기·뒤집기 원위치' }).click()
    await expect(page.locator('.rotate-control')).not.toHaveAttribute('data-changed')
    // 잉크 색: 창을 열어 색을 골라도 그 상자에 계속 쓴다
    await page.getByRole('button', { name: /^잉크:/ }).click()
    await page.getByRole('dialog', { name: '잉크' }).locator('.ink-option').nth(1).click()
    await expectStillWriting(page)
    await page.keyboard.type('e')
    await expect(editor(page)).toHaveText('helloabc re')
    await page.screenshot({ path: 'test-results/shots-325/after-view-buttons-1280.png' })
    // 도구를 바꾸면 편집을 마치고 편집 중 모양도 사라진다
    await page.getByRole('button', { name: /^펜/ }).first().click()
    await expect(page.locator('.textbox.is-focused')).toHaveCount(0)
    await expect(editor(page)).not.toBeFocused()
  })

  test('#325 1280 펜 도구에서 Tab으로 글 상자에 와 Enter를 치면 글씨 도구로 바뀌어 고칠 수 있다', async ({ page }) => {
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.keyboard.press('t')
    await page.mouse.click(frame.x + frame.width * 0.3, frame.y + frame.height / 3)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)
    const pen = page.getByRole('button', { name: /^펜/ }).first()
    await pen.click()
    await expect(pen).toHaveAttribute('aria-pressed', 'true')
    for (let i = 0; i < 80 && !(await editor(page).evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(editor(page)).toBeFocused()
    await expect(editor(page)).toHaveAttribute('aria-description', /글씨 도구/)
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: /^글씨/ }).first()).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: /글 상자 옮기기/ })).toBeVisible()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await expect(editor(page)).toHaveText('hello!')
    await expect(editor(page)).not.toHaveAttribute('aria-description')
  })
})

test.describe('#336 1280 키보드', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('#336 1280 키보드로 연 서식 막대에서 「e x r」은 단축키로 가지 않고, Esc 뒤 친 글은 상자에 들어간다', async ({ page }) => {
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.keyboard.press('t')
    await page.mouse.click(frame.x + frame.width * 0.3, frame.y + frame.height / 3)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)
    await page.keyboard.press('Shift+Tab')
    await expect(page.getByRole('button', { name: /글 상자 옮기기/ })).toBeFocused()
    await page.keyboard.press('Enter')
    const bar = page.locator('.format-bar')
    await expect(bar).toBeVisible()
    await expect(bar.getByRole('button', { name: '굵게' })).toBeFocused()
    // 막대는 글 상자 편집 중의 일부: 도구(E)·보기 돌리기(R)·집중(F)이 돌지 않는다
    await page.keyboard.press('e')
    await page.keyboard.press('x')
    await page.keyboard.press('r')
    await page.keyboard.press('f')
    await expect(page.getByRole('button', { name: /^글씨/ }).first()).toHaveAttribute('aria-pressed', 'true')
    await expect(bar).toBeVisible()
    await expect(page.locator('.textbox.is-focused')).toHaveCount(1)
    await expect(page.locator('.rotate-control')).not.toHaveAttribute('data-changed')
    // Esc로 닫으면 초점은 편집기로 가고 친 글은 그 상자로 간다
    await page.keyboard.press('Escape')
    await expect(bar).toHaveCount(0)
    await expectStillWriting(page)
    await page.keyboard.press('End')
    await page.keyboard.type('xr')
    await expect(editor(page)).toHaveText('helloxr')
    // 다시 막대를 열고 도구를 바꾸면 막대와 편집 중 모양이 함께 사라진다
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Enter')
    await expect(bar).toBeVisible()
    await page.getByRole('button', { name: /^펜/ }).first().click()
    await expect(bar).toHaveCount(0)
    await expect(page.locator('.textbox.is-focused')).toHaveCount(0)
    await page.screenshot({ path: 'test-results/shots-336/after-tool-change-1280.png' })
  })
})

test.describe('#325 폰 터치 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  test('#325 390 쓰다가 돌리기·확대를 누르고 「abc r」을 치면 상자에 들어가고 보기는 그대로다', async ({ page }) => {
    const saved = await openNote(page)
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.getByRole('button', { name: /^글씨/ }).first().tap()
    await page.touchscreen.tap(frame.x + frame.width * 0.3, frame.y + frame.height / 3)
    await page.keyboard.type('시험 상자')
    await expect.poll(() => saved.boxes().length).toBe(1)
    await page.getByRole('button', { name: '시계 방향으로 돌리기', exact: true }).tap()
    await page.getByRole('button', { name: '확대', exact: true }).tap()
    await expectStillWriting(page)
    await page.keyboard.type('abc r')
    await expect(editor(page)).toHaveText('시험 상자abc r')
    await page.getByRole('button', { name: '돌리기·뒤집기 원위치' }).tap()
    await expect(page.locator('.rotate-control')).not.toHaveAttribute('data-changed')
    await page.screenshot({ path: 'test-results/shots-325/after-view-buttons-390.png' })
    // 도구를 바꾸면 편집을 마친다: 그 뒤 친 글자는 상자로 가지 않는다
    await page.getByRole('button', { name: /^펜/ }).first().tap()
    await expect(page.locator('.textbox.is-focused')).toHaveCount(0)
    await page.keyboard.type('x')
    await expect(editor(page)).toHaveText('시험 상자abc r')
  })
})
