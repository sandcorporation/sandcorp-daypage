import { expect, test } from './fixtures'
import { nightlyFor } from './nightly'
import { openNote } from './helpers'

// #414 폰(390): 연결이 끊기면 빨간 점만이 아니라 짧은 말도 보인다. 연결됨은 점만.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

test('#414 390 오프라인이면 짧은 말이 점 옆에 보이고, 연결됨은 점만이다', { tag: '@nightly' }, async ({ page }) => {
  await openNote(page)
  const pill = page.locator('.connection-pill')
  await expect(pill).toContainText('실시간 연결됨 · 자동 저장')
  await expect(pill.locator('.pill-short')).toBeHidden()
  await page.context().setOffline(true)
  await expect(pill.locator('.pill-short')).toBeVisible()
  await expect(pill.locator('.pill-short')).toHaveText('오프라인 · 탭 닫지 마세요')
  // #434 폰은 「오프라인」만 보이고 전체 말은 눌러서 본다
  expect(await pill.locator('.pill-short').innerText()).toBe('오프라인')
  await pill.tap()
  await expect(page.locator('.toast')).toContainText('오프라인 · 탭을 닫지 마세요. 다시 연결되면 맞춰져요')
  const box = (await pill.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= 390)).toBe(true)
  await page.context().setOffline(false)
  await expect(pill.locator('.pill-short')).toBeHidden()
})

for (const width of [360, 390]) {
  test(`#425-9 ${width} 끊김 글이 있어도 아래 막대는 한 줄이다`, nightlyFor(width), async ({ page }) => {
    await page.setViewportSize({ width, height: 780 })
    await openNote(page)
    // 처음 연결이 끝난 뒤에 끊는다(연결 중에 끊으면 늦게 붙은 소켓이 「맞추는 중」으로 되돌린다)
    await expect(page.locator('.connection-pill')).toContainText('실시간 연결됨 · 자동 저장')
    await page.context().setOffline(true)
    await expect(page.locator('.connection-pill .pill-short')).toHaveText('오프라인 · 탭 닫지 마세요')
    await expect(page.locator('.connection-pill .pill-short')).toBeVisible()
    // #434 알약 글은 알약 안에서 한 줄이고, 아래 막대는 화면 안이다
    expect((await page.locator('.connection-pill .pill-short').boundingBox())!.height).toBeLessThan(20)
    const area = (await page.locator('.bottom-area .connection-pill').boundingBox())!
    expect(area.x).toBeGreaterThanOrEqual(0)
    expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll('.bottom-area button')].map((b) => b.getBoundingClientRect().right)) <= window.innerWidth)).toBe(true)
    // 한 줄: 막대 안의 보이는 단추가 모두 같은 높이 가운데에 있다
    const middles = await page.locator('.bottom-area button:visible').evaluateAll((buttons) =>
      buttons.map((b) => Math.round(b.getBoundingClientRect().top + b.getBoundingClientRect().height / 2)),
    )
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(2)
    expect((await page.locator('.bottom-area').boundingBox())!.height).toBeLessThanOrEqual(52)
    await page.context().setOffline(false)
  })
}

test('#442 390 집중 모드에서는 끊긴 동안만 연결 알약이 남는다', { tag: '@nightly' }, async ({ page }) => {
  await openNote(page)
  const pill = page.locator('.connection-pill')
  await expect(pill).toContainText('실시간 연결됨 · 자동 저장')
  await page.getByRole('button', { name: '집중 모드' }).click()
  await expect(pill).toHaveCount(0)
  await page.context().setOffline(true)
  await expect(pill.locator('.pill-short')).toBeVisible()
  await expect(page.getByRole('button', { name: '새 소식' })).toHaveCount(0)
  const box = (await pill.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(844)
  await page.context().setOffline(false)
  await expect(pill).toHaveCount(0)
})

// #443-16 소켓만 끊겨 다시 붙는 동안: 말이 「다시 연결 중…」 그대로이고 알약 폭이 흔들리지 않으며 한 줄이다
for (const width of [360, 390]) {
  test(`#443-16 ${width} 다시 붙는 동안 알약 말과 폭이 그대로고 아래 막대는 한 줄이다`, nightlyFor(width), async ({ page }) => {
    await page.setViewportSize({ width, height: 780 })
    let down = false
    const sockets: { close: () => Promise<void> }[] = []
    await page.routeWebSocket(/\/ws\/notes\//, (socket) => {
      if (down) return void socket.close()
      socket.connectToServer()
      sockets.push(socket)
    })
    await openNote(page)
    const pill = page.locator('.connection-pill')
    await expect(pill).toContainText('실시간 연결됨 · 자동 저장')
    down = true
    await Promise.all(sockets.map((s) => s.close()))
    await expect(pill.locator('.pill-short')).toHaveText('다시 연결 중…')
    const first = (await pill.boundingBox())!.width
    expect((await page.locator('.bottom-area').boundingBox())!.height).toBeLessThanOrEqual(52)
    // offline 사건이 와도 폭은 같다
    await page.evaluate(() => window.dispatchEvent(new Event('offline')))
    await expect(pill.locator('.pill-short')).toContainText('오프라인')
    expect((await pill.boundingBox())!.width).toBe(first)
  })
}

test('#452 1280 집중 모드의 끊김 알약은 짧은 말만 보이고 종이를 덮지 않는다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openNote(page)
  const pill = page.locator('.connection-pill')
  await expect(pill).toContainText('실시간 연결됨 · 자동 저장')
  await page.getByRole('button', { name: '집중 모드' }).click()
  await expect(pill).toHaveCount(0)
  await page.context().setOffline(true)
  await expect(pill.locator('.pill-short')).toBeVisible()
  expect(await pill.locator('.pill-short').innerText()).toMatch(/^(오프라인|다시 연결 중…)$/)
  const box = (await pill.boundingBox())!
  const paper = (await page.locator('.page-frame').boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(paper.x)
  await page.context().setOffline(false)
})
