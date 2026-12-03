import { expect, test } from './fixtures'
import { nightlyFor } from './nightly'
import { openNote } from './helpers'

// 서버가 주는 닉네임 중 가장 긴 꼴(가장 긴 형용사 + 가장 긴 이름씨 + 번호, backend/daypage/nicknames.py)
const LONG_NICKNAME = '보송보송한 고슴도치 12'

// #192 1280 마우스: 닉네임이 길어도 머리말이 한 줄 높이를 지킨다(얼굴 자리를 셋까지만 잡는다). 닉네임은 서버가 무작위로
// 주므로 노트를 읽는 응답의 닉네임을 가장 긴 쪽으로 고정해 심는다.
test.use({ viewport: { width: 1280, height: 800 } })

test('#192 1280: 머리말이 닉네임 길이와 상관없이 한 줄 높이다', async ({ page }) => {
  await page.route(/\/api\/notes\/[^/?]+(\?.*)?$/, async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    const res = await route.fetch()
    const body = (await res.json()) as { me: { nickname: string } }
    await route.fulfill({ response: res, json: { ...body, me: { ...body.me, nickname: LONG_NICKNAME } } })
  })
  await openNote(page)
  await expect(page.getByText(LONG_NICKNAME).first()).toBeAttached()
  const head = await page.evaluate(() => ({
    header: document.querySelector('.note-header')!.getBoundingClientRect().height,
    sub: document.querySelector('.note-sub')!.getBoundingClientRect().height,
    right: document.querySelector('.note-header-right')!.getBoundingClientRect().top < document.querySelector('.note-header-left')!.getBoundingClientRect().bottom,
  }))
  expect(head.right).toBe(true)
  expect(head.header).toBeLessThan(80)
  expect(head.sub).toBeLessThan(24)
})

// #430-4 1024 마우스: 긴 닉네임·긴 노트 이름에도 머리말이 한 줄이다
test.describe('#430 1024', () => {
  test.use({ viewport: { width: 1024, height: 768 } })

  test('머리말이 한 줄이고 접속 수가 보인다', { tag: '@nightly' }, async ({ page }) => {
    await page.route(/\/api\/notes\/[^/?]+(\?.*)?$/, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      const res = await route.fetch()
      const body = (await res.json()) as { me: { nickname: string }; page: object }
      await route.fulfill({ response: res, json: { ...body, name: '우리 동네 그림 모임이 함께 쓰는 아주 긴 이름의 노트', page: { ...body.page, seq: 2 }, me: { ...body.me, nickname: LONG_NICKNAME } } })
    })
    await openNote(page)
    await expect(page.getByText('접속 1', { exact: true })).toBeVisible()
    const head = await page.evaluate(() => ({
      header: document.querySelector('.note-header')!.getBoundingClientRect().height,
      sub: document.querySelector('.note-sub')!.getBoundingClientRect().height,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }))
    expect(head.header).toBeLessThan(80)
    // #434 둘째 장의 부제도 한 줄이고, 접속 단추 이름이 내 닉네임을 말한다
    expect(head.sub).toBeLessThan(24)
    expect(head.overflow).toBe(0)
    await expect(page.getByRole('button', { name: `지금 접속 1명(나: ${LONG_NICKNAME}) — 목록 보기` })).toBeVisible()
  })
})

// #434 768 태블릿 세로: 머리말이 한 단이다(부제는 날짜와 남은 시간 두 줄까지)
test.describe('#434 768', () => {
  test.use({ viewport: { width: 768, height: 1024 } })

  test('머리말의 단추 줄이 이름 옆에 선다', async ({ page }) => {
    await openNote(page)
    await expect(page.getByText('접속 1', { exact: true })).toBeVisible()
    const head = await page.evaluate(() => ({
      right: document.querySelector('.note-header-right')!.getBoundingClientRect().top < document.querySelector('.note-header-left')!.getBoundingClientRect().bottom,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }))
    expect(head.right).toBe(true)
    expect(head.overflow).toBe(0)
    await expect(page.getByText('나:')).toHaveCount(0)
  })
})

// #438 768~820 둘째 장: 부제가 잘리지 않고 접속 단추와 겹치지 않는다
for (const width of [768, 820]) {
  test.describe(`#438 ${width}`, () => {
    test.use({ viewport: { width, height: 1024 } })

    test('둘째 장의 부제가 접속 단추 밑으로 들어가지 않는다', nightlyFor(width), async ({ page }) => {
      await page.route(/\/api\/notes\/[^/?]+(\?.*)?$/, async (route) => {
        if (route.request().method() !== 'GET') return route.fallback()
        const res = await route.fetch()
        const body = (await res.json()) as { page: object }
        await route.fulfill({ response: res, json: { ...body, name: '우리 동네 그림 모임이 함께 쓰는 아주 긴 이름의 노트', page: { ...body.page, seq: 2 } } })
      })
      await openNote(page)
      await expect(page.getByText('접속 1', { exact: true })).toBeVisible()
      const fit = await page.evaluate(() => {
        const sub = document.querySelector<HTMLElement>('.note-sub')!
        const countdown = document.querySelector<HTMLElement>('.countdown')!.getBoundingClientRect()
        const chips = document.querySelector<HTMLElement>('.note-header .avatars')!.getBoundingClientRect()
        const box = sub.getBoundingClientRect()
        const apart = (a: DOMRect) => a.right <= chips.left || a.left >= chips.right || a.bottom <= chips.top || a.top >= chips.bottom
        return { clipped: sub.scrollWidth > sub.clientWidth, sub: apart(box), countdown: apart(countdown), overflow: document.documentElement.scrollWidth - window.innerWidth }
      })
      expect(fit).toEqual({ clipped: false, sub: true, countdown: true, overflow: 0 })
      await expect(page.locator('.countdown')).toHaveText(/^새 페이지까지 \d\d:\d\d:\d\d$/)
      // #452-20 숫자 앞에 모래시계가 보이고, 줄인 순번으로 머리말이 한 단이다
      await expect(page.locator('.countdown-icon')).toBeVisible()
      await expect(page.locator('.note-sub-date')).toContainText(' 2장 ·')
      expect(await page.locator('.note-header').evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(80)
    })
  })
}

// #452 바로 봉인으로 열려 부제가 「…부터」로 긴 둘째 장도 768 에서 단추 줄은 이름 옆에 선다
test.describe('#452 768', () => {
  test.use({ viewport: { width: 768, height: 1024 } })

  test('긴 부제는 두 줄로 접고 머리말은 한 단이다', async ({ page }) => {
    await page.route(/\/api\/notes\/[^/?]+(\?.*)?$/, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback()
      const res = await route.fetch()
      const body = (await res.json()) as { page: object }
      await route.fulfill({ response: res, json: { ...body, page: { ...body.page, seq: 2, startedAt: '2026-01-01T09:15:00+09:00' } } })
    })
    await openNote(page)
    await expect(page.locator('.note-sub-date')).toContainText('부터 2장')
    expect(await page.locator('.note-header').evaluate((el) => el.getBoundingClientRect().height)).toBeLessThan(90)
  })
})
