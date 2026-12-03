import { expect, test, type Locator, type Page } from './fixtures'
import { nightlyFor } from './nightly'
import { openNote } from './helpers'

// #172 폰 너비(390px) 터치: 아래 단추들이 겹치지 않고, 이름 입력칸과 참여 팝오버가 화면 안에 보인다

test.use({ viewport: { width: 390, height: 844 } })

/**
 * 맞은 단추 모두에 대해: 화면 안에 온전히 있고, 가운데와 네 귀퉁이 안쪽을 눌렀을 때 자기 자신이 맞는(다른 것에 덮이지 않은) 상태인지.
 * 아니면 까닭을 돌려준다. 단추마다 브라우저와 주고받지 않고 한 번에 다 본다(부하에서 3초 한도를 넘지 않게, #185).
 */
function blockedAll(target: Locator) {
  return target.evaluateAll((els) =>
    els.map((el) => {
      const label = el.getAttribute('aria-label') ?? ''
      const r = el.getBoundingClientRect()
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
        return { label, reason: `화면 밖 ${Math.round(r.left)}..${Math.round(r.right)}` }
      const dx = r.width / 2 - 6
      const dy = r.height / 2 - 6
      for (const [x, y] of [[0, 0], [-dx, 0], [dx, 0], [0, -dy], [0, dy]]) {
        const hit = document.elementFromPoint(r.left + r.width / 2 + x, r.top + r.height / 2 + y)
        if (!hit || !el.contains(hit)) return { label, reason: `덮임: ${hit?.getAttribute('aria-label') ?? hit?.className}` }
      }
      return { label, reason: '' }
    }),
  )
}

const blockedBy = async (target: Locator) => (await blockedAll(target))[0].reason

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= 390)

test('#172 아래 단추들이 모두 화면 안에 있고 서로 덮지 않는다', { tag: '@nightly' }, async ({ page }) => {
  await openNote(page)
  // 선택 도구에서는 손가락·화면 묶음에 '더해 고르기'가 더해져 가장 넓다
  await page.getByRole('button', { name: '선택·이동' }).click()
  const buttons = page.locator('.status-corner button:visible, .view-dock button:visible:enabled')
  const blocked = await blockedAll(buttons)
  expect(blocked.length).toBeGreaterThan(0)
  expect(blocked.filter((b) => b.reason)).toEqual([])
  await page.getByRole('button', { name: '건의' }).tap()
  await expect(page.getByRole('dialog', { name: '기능 건의' })).toBeVisible()
  expect(await noSideScroll(page)).toBe(true)
})

test('#172 이름 입력칸이 보이고 머리말 팝오버가 화면 안에 있다', { tag: '@nightly' }, async ({ page }) => {
  await openNote(page)
  await page.getByRole('button', { name: /^노트 이름 바꾸기/ }).click()
  const input = page.getByRole('textbox', { name: '노트 이름' })
  expect(await blockedBy(input)).toBe('')
  expect((await input.boundingBox())!.width).toBeGreaterThanOrEqual(200)
  await input.press('Escape')

  for (const [opener, dialog] of [[/^참여 /, '참여자와 정원'], [/^매일 |:00/, '새 페이지 시각']] as const) {
    const button = page.locator('.note-header').getByRole('button', { name: opener })
    await button.click()
    const pop = page.getByRole('dialog', { name: dialog })
    const box = (await pop.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
    if (dialog === '참여자와 정원') expect(await blockedBy(pop.getByRole('button', { name: '이 노트 삭제' }))).toBe('')
    await button.click()
  }
  expect(await noSideScroll(page)).toBe(true)
})

// #287 폰의 도구 막대는 가로 스크롤 상자라 그 안의 창은 잘린다. 글꼴 목록은 보이고 탭으로 골라져야 한다.
for (const width of [375, 390, 412]) {
  test(`#287 ${width} 폭에서 글꼴 목록이 보이고 탭으로 글꼴이 바뀐다`, nightlyFor(width), async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await openNote(page)
    await page.getByRole('button', { name: '글씨', exact: true }).tap()
    await page.getByRole('button', { name: /^글꼴:/ }).tap()
    const options = page.getByRole('group', { name: '글꼴' }).getByRole('button')
    expect((await blockedAll(options)).filter((b) => b.reason)).toEqual([])
    await page.screenshot({ path: `test-results/shots-287/font-menu-${width}.png` })
    const second = options.nth(1)
    const name = await second.locator('.font-option-name').innerText()
    await second.tap()
    await expect(page.getByRole('group', { name: '글꼴' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: `글꼴: ${name}` })).toBeVisible()
  })
}

test('#425·#428 360 화면 고정 중에는 「돌리기·배율」로 펼쳐 확대하고, 아래 단추가 모두 화면 안에서 눌린다', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await openNote(page)
  const zoom = page.getByRole('group', { name: '확대·축소' })
  await page.getByRole('button', { name: /^화면 고정/ }).tap()
  await expect(zoom).toHaveCount(0)
  await page.getByRole('button', { name: /^화면 돌리기·배율/ }).tap()
  const fit = zoom.getByRole('button', { name: '폭에 맞추기' })
  const before = parseInt(await fit.innerText(), 10)
  await zoom.getByRole('button', { name: '확대' }).tap()
  await expect.poll(async () => parseInt(await fit.innerText(), 10)).toBeGreaterThan(before)
  const blocked = await blockedAll(page.locator('.status-corner button:visible, .view-dock button:visible'))
  expect(blocked.filter((b) => b.reason)).toEqual([])
})

for (const width of [360, 390]) {
  for (const locked of [false, true]) {
    test(`#428 ${width} 화면 고정 ${locked ? '켬' : '끔'} + 오프라인: 아래 막대는 한 줄이다`, nightlyFor(width), async ({ page }) => {
      await page.setViewportSize({ width, height: 780 })
      await openNote(page)
      if (locked) await page.getByRole('button', { name: /^화면 고정/ }).tap()
      await page.context().setOffline(true)
      await expect(page.getByRole('button', { name: /^오프라인/ })).toBeVisible()
      // 알약 한 줄은 버튼 40px + 위아래 4px
      expect((await page.locator('.bottom-area').boundingBox())!.height).toBe(48)
    })
  }
}
