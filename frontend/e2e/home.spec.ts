import { expect, test, type Browser, type Locator, type Page } from './fixtures'
import { apiAs, freshKakaoId, STAFF_KAKAO_ID } from './helpers'

// #171 운영 조치로 막힌 삭제 글이 확인 창 안·화면 안에 뜬다, 정지된 사람의 홈 알림(390). 키보드로 노트 만들기, 이름 없는 단추.

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

/** 새 계정으로 노트 하나를 만들고, 운영자가 그 노트에 조치를 건다. */
async function ownerWithNote(page: Page, name: string) {
  const owner = await apiAs(page.context(), freshKakaoId())
  const { id } = (await owner('POST', '/api/notes', { name, memberLimit: 2 })) as { id: string }
  return id
}

async function asStaff(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL })
  return { staff: await apiAs(ctx, STAFF_KAKAO_ID), close: () => ctx.close() }
}

/** 화면(390) 안에 온전히 있는지 */
const inView = (l: Locator) => l.evaluate((el) => {
  const r = el.getBoundingClientRect()
  return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
})
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

test('#171 390 닫힌 노트를 지우려 하면 운영 사유가 확인 창 안·화면 안에 뜨고, Tab은 창 안에서 돌고 Esc는 휴지통으로 돌아간다', { tag: '@nightly' }, async ({ page, browser }) => {
  const id = await ownerWithNote(page, 'e2e 닫힌 노트')
  const { staff, close } = await asStaff(browser)
  await staff('POST', `/api/admin/notes/${id}/close`, { reason: 'e2e 신고 접수' })
  await close()

  await page.goto('/')
  const trash = page.getByRole('button', { name: '노트 삭제: e2e 닫힌 노트', exact: true })
  // #439 카드 폭 300px 이상이면 아이콘 옆에 「삭제」를 두고, 좁은 카드는 아이콘만이다
  await page.setViewportSize({ width: 320, height: 800 })
  await expect(trash.getByText('삭제')).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(trash.getByText('삭제')).toBeVisible()
  await trash.tap()
  const dialog = page.getByRole('alertdialog', { name: '노트 지우기 — ‘e2e 닫힌 노트’' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '삭제', exact: true }).tap()
  const reason = dialog.getByRole('alert')
  await expect(reason).toHaveText('운영 정책에 따라 닫힌 노트예요. 사유: e2e 신고 접수')
  expect(await inView(reason)).toBe(true)
  // 실패해도 창은 남고 초점은 창 안에서 돈다
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab')
    await expect(dialog.locator(':focus')).toHaveCount(1)
  }
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(trash).toBeFocused()
  expect(await noSideScroll(page)).toBe(true)
})

test('#171 390 정지된 사람: 홈 알림이 화면 안에 있고, 자기 노트를 지우려 하면 정지 사유가 창 안에 뜬다', { tag: '@nightly' }, async ({ page, browser }) => {
  const id = await ownerWithNote(page, 'e2e 정지된 사람 노트')
  const { staff, close } = await asStaff(browser)
  const { ownerId } = (await staff('GET', `/api/admin/notes/${id}`)) as { ownerId: number }
  await staff('POST', `/api/admin/users/${ownerId}/suspend`, { days: 7, reason: 'e2e 7일 정지' })
  await close()

  await page.goto('/')
  const card = page.locator('.suspended-card')
  await expect(card).toContainText('이용이 정지된 계정이에요')
  await expect(card).toContainText('사유: e2e 7일 정지')
  expect(await inView(card.getByRole('heading'))).toBe(true)
  expect(await noSideScroll(page)).toBe(true)

  await page.getByRole('button', { name: '노트 삭제: e2e 정지된 사람 노트', exact: true }).tap()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('button', { name: '삭제', exact: true }).tap()
  await expect(dialog.getByRole('alert')).toContainText('이용이 정지된 계정이에요. 사유: e2e 7일 정지')
  expect(await inView(dialog.getByRole('alert'))).toBe(true)
})

test('키보드만으로 홈에서 노트를 만들면 노트 제목에 초점이 오고, 머리글을 Tab으로 지나 링크 공유까지 간다', { tag: '@nightly' }, async ({ page }) => {
  await apiAs(page.context(), freshKakaoId())
  await page.goto('/')
  const input = page.getByRole('textbox')
  for (let i = 0; i < 6 && !(await input.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(input).toBeFocused()
  await page.keyboard.type('e2e 키보드 노트')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('combobox', { name: /정원/ })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('combobox', { name: '새 페이지 시각' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '노트 만들기' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1, name: 'e2e 키보드 노트' })).toBeFocused()
  const share = page.getByRole('button', { name: '링크 공유' })
  for (let i = 0; i < 10 && !(await share.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
  await expect(share).toBeFocused()
})

test('390 홈·노트·기록·없는 노트에 이름 없는 단추·링크가 없고 옆으로 밀리지 않는다', { tag: '@nightly' }, async ({ page }) => {
  const id = await ownerWithNote(page, 'e2e 이름 시험')
  const unnamed = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, a[href], [role=button]')]
        .filter((e) => e.offsetParent && !(e.getAttribute('aria-label') || e.innerText.trim() || e.getAttribute('title') || e.getAttribute('aria-labelledby')))
        .map((e) => e.outerHTML.slice(0, 80)),
    )
  for (const [url, ready] of [
    ['/', page.getByRole('link', { name: /e2e 이름 시험/ })],
    [`/note/${id}`, page.locator('.page-frame')],
    [`/note/${id}/history`, page.getByText('아직 지난 페이지가 없어요')],
    ['/note/no-such-note', page.getByRole('heading', { level: 1 })],
  ] as const) {
    await page.goto(url)
    await ready.first().waitFor()
    expect(await unnamed(), url).toEqual([])
    expect(await noSideScroll(page), url).toBe(true)
  }
})

test('#439 1280 3열의 좁은 카드도 노트 이름 칸이 넓고, 1024·768 의 「삭제」 글은 단추 이름 안에 있다', async ({ page }) => {
  const owner = await apiAs(page.context(), freshKakaoId())
  const long = '우리 가족 여름 여행 낙서장 2026'
  for (const name of [long, `${long} 둘`, `${long} 셋`]) await owner('POST', '/api/notes', { name, memberLimit: 2 })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  const name = page.getByText(long, { exact: true })
  await expect(name).toHaveAttribute('title', long)
  await expect(page.locator('.note-item')).toHaveCount(3)
  const width = await name.evaluate((el) => el.getBoundingClientRect().width)
  expect(width).toBeGreaterThanOrEqual(120)
  for (const w of [1024, 768]) {
    await page.setViewportSize({ width: w, height: 800 })
    const trash = page.getByRole('button', { name: `노트 삭제: ${long}`, exact: true })
    await expect(trash.getByText('삭제')).toBeVisible()
    await expect(trash).toHaveAccessibleName(new RegExp((await trash.innerText()).trim()))
  }
})
