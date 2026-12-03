import { expect, test, type Page } from './fixtures'
import { nightlyFor } from './nightly'
import { caretAtEnd, editorFocusSettled, openNote, rotateButton, zoomIn, type Saved, newBoxFocused } from './helpers'

// #291 글자 서식 막대: 바닥에 떠 있는 칩·보기 칸에 가리지 않고, 키보드로 닿고, 편집 중 Shift+화살표는 글을 고른다.

type Rect = { left: number; top: number; right: number; bottom: number }
const overlaps = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** 지면을 키워 스크롤되게 하고, 보이는 지면 가운데에 글 상자 하나를 만든다. */
async function makeBox(page: Page) {
  const saved = await openNote(page)
  await zoomIn(page)
  await page.locator('.page-viewport').evaluate((el) => (el.scrollTop = (el.scrollHeight - el.clientHeight) / 2))
  const vp = (await page.locator('.page-viewport').boundingBox())!
  await page.keyboard.press('t')
  await page.mouse.click(vp.x + vp.width / 2, vp.y + vp.height / 3)
  await newBoxFocused(page)
  await page.keyboard.insertText('hello world')
  await expect.poll(() => saved.boxes().length).toBe(1)
}

/**
 * 상자를 바닥 칩·보기 칸 높이로 내려 둔다(옮기기 손잡이는 칩 사이로 보이는 자리). 서식 막대가 칩·보기 칸에 걸리는 자리다.
 * 폭이 좁아 칩 줄이 손잡이를 덮으면 칩 바로 위에 둔다.
 */
async function boxAtFloor(page: Page) {
  await makeBox(page)
  await page.evaluate(() => {
    const viewport = document.querySelector<HTMLElement>('.page-viewport')!
    const top = () => document.querySelector('.textbox')!.getBoundingClientRect()
    const floor = Math.min(...[...document.querySelectorAll('.bottom-area > *')].map((e) => e.getBoundingClientRect().top))
    viewport.scrollTop -= floor + 8 - top().top
    const grip = document.querySelector('.textbox-grip')!
    const g = grip.getBoundingClientRect()
    if (!grip.contains(document.elementFromPoint(g.left + g.width / 2, g.top + g.height / 2))) {
      viewport.scrollTop -= floor - 4 - top().bottom
    }
  })
}

/** 서식 막대의 단추가 모두 눌리는지(다른 것에 덮이지 않았는지)와, 떠 있는 것과 겹치지 않는지 */
async function barIsClear(page: Page) {
  return page.evaluate(() => {
    const bar = document.querySelector('.format-bar')!
    const r = bar.getBoundingClientRect()
    const floating = [...document.querySelectorAll('.bottom-area > *, .toolbar')].map((e) => e.getBoundingClientRect())
    const covered = [...bar.querySelectorAll('button')].filter((b) => {
      const br = b.getBoundingClientRect()
      const hit = document.elementFromPoint(br.left + br.width / 2, br.top + br.height / 2)
      return !hit || !b.contains(hit)
    })
    return { rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, floating, covered: covered.length }
  })
}

const SIZES = [
  { name: '1280', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  { name: '640x400', viewport: { width: 640, height: 400 }, deviceScaleFactor: 2 }, // 1280×800을 200%로 키운 화면
  { name: '390', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
  { name: '375', viewport: { width: 375, height: 667 }, deviceScaleFactor: 2 },
]

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport, deviceScaleFactor: size.deviceScaleFactor })

    test(`#291 ${size.name}: 바닥 칩 높이의 상자에서 연 서식 막대는 칩·보기 칸·도구 막대에 가리지 않는다`, nightlyFor(size.viewport.width), async ({ page }) => {
      await boxAtFloor(page)
      await page.getByRole('button', { name: /글 상자 옮기기/ }).click()
      await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
      const { rect, floating, covered } = await barIsClear(page)
      await page.screenshot({ path: `test-results/shots-291/${size.name}.png` })
      expect(covered).toBe(0)
      for (const f of floating) expect(overlaps(rect, f)).toBe(false)
    })
  })
}

test('#291 키보드로 연 서식 막대: 첫 단추로 초점, Tab으로 다음 단추, Esc로 닫으면 글 상자로 돌아온다', async ({ page }) => {
  await makeBox(page)
  await page.getByRole('button', { name: /글 상자 옮기기/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '굵게' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '기울임' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('toolbar', { name: '글자 서식' })).toBeHidden()
  await expect(page.getByRole('textbox', { name: '글 상자' })).toBeFocused()
})

test('#291 글 상자 안에서 Shift+화살표·Shift+Home은 글 일부를 고른다(상자를 옮기지 않는다)', async ({ page }) => {
  await makeBox(page)
  await page.getByRole('textbox', { name: '글 상자' }).click()
  await editorFocusSettled(page)
  await page.keyboard.press('End')
  await expect.poll(() => caretAtEnd(page)).toBe(true)
  const before = await page.locator('.textbox').boundingBox()
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('world')
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+Home')
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('hello world')
  expect(await page.locator('.textbox').boundingBox()).toEqual(before)
})

// #294 폰 터치(390·375·412): 맞추기·작은 배율에서 지면 왼쪽·가운데·오른쪽의 상자에서 연 막대의 단추가 모두 화면 안에 있다.
/** 막대 단추 가운데 화면(창과 지면 보이는 칸) 밖으로 나간 수 */
function buttonsOutside(page: Page) {
  return page.evaluate(() => {
    const vp = document.querySelector('.page-viewport')!.getBoundingClientRect()
    const left = Math.max(0, vp.left)
    const right = Math.min(window.innerWidth, vp.right)
    return [...document.querySelectorAll('.format-bar button')].filter((b) => {
      const r = b.getBoundingClientRect()
      return r.left < left || r.right > right || r.top < 0 || r.bottom > window.innerHeight
    }).length
  })
}

const PHONES = [
  { width: 390, height: 844 },
  { width: 375, height: 667 },
  { width: 412, height: 915 },
]

for (const viewport of PHONES) {
  test.describe(`폰 터치 ${viewport.width}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

    // 상자를 만들 자리: 지면 폭에 대한 비율
    for (const at of [0.04, 0.4, 0.8]) {
      test(`#294 ${viewport.width} 맞추기 배율, 지면 ${at} 자리의 상자: 서식 막대 단추가 모두 화면 안`, nightlyFor(viewport.width), async ({ page }) => {
        const saved = await openNote(page)
        const frame = (await page.locator('.page-frame').boundingBox())!
        await page.getByRole('button', { name: /^글씨/ }).first().tap()
        await page.touchscreen.tap(frame.x + frame.width * at, frame.y + frame.height / 3)
        await newBoxFocused(page)
        await page.keyboard.insertText('hello')
        await expect.poll(() => saved.boxes().length).toBe(1)
        await page.getByRole('button', { name: /글 상자 옮기기/ }).tap()
        await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
        await page.screenshot({ path: `test-results/shots-294/${viewport.width}-${at}.png` })
        expect(await buttonsOutside(page)).toBe(0)
        expect((await barIsClear(page)).covered).toBe(0)
      })
    }
  })
}

// #301 폰 터치 390: 글을 쓴 뒤 ⠿로 연 막대의 굵게가 이미 쓴 글에 걸리고(다른 사람 화면에도), 왼쪽 끝 상자의 손잡이가 글을 가리지 않는다.
test.describe('#301 폰 터치 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  test('#301 390 왼쪽 끝 상자: ⠿ → 굵게면 쓴 글이 굵어지고 다른 사람에게도 굵게 보이며, 손잡이는 글과 겹치지 않는다', { tag: '@nightly' }, async ({ page, browser, baseURL }) => {
    const saved = await openNote(page)
    const noteId = new URL(page.url()).pathname.split('/')[2]
    const frame = (await page.locator('.page-frame').boundingBox())!
    await page.getByRole('button', { name: /^글씨/ }).first().tap()
    await page.touchscreen.tap(frame.x + 4, frame.y + frame.height / 3)
    await newBoxFocused(page)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)

    const grip = page.getByRole('button', { name: /글 상자 옮기기/ })
    // 손잡이와 글 상자 첫 글자가 겹치지 않는다
    const firstChar = await page.locator('.textbox-editor p').evaluate((p) => {
      const range = document.createRange()
      range.setStart(p.firstChild!.firstChild ?? p.firstChild!, 0)
      range.setEnd(p.firstChild!.firstChild ?? p.firstChild!, 1)
      const r = range.getBoundingClientRect()
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    })
    const g = (await grip.boundingBox())!
    expect(overlaps({ left: g.x, top: g.y, right: g.x + g.width, bottom: g.y + g.height }, firstChar)).toBe(false)
    // 누름 영역은 그대로이고 손잡이가 다른 것에 가리지 않는다
    expect(g.width).toBeGreaterThanOrEqual(24)
    expect(await grip.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })).toBe(true)

    await grip.tap()
    const bold = page.getByRole('button', { name: '굵게' })
    await expect(bold).toHaveAttribute('aria-pressed', 'false')
    await bold.tap()
    await expect(page.locator('.textbox-editor strong')).toHaveText('hello')
    await expect(bold).toHaveAttribute('aria-pressed', 'true')
    await page.screenshot({ path: 'test-results/shots-301/390-bold.png' })

    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
    const other = await context.newPage()
    await context.request.get('/auth/dev-login?kakao_id=9002&next=/api/me')
    await other.goto(`/note/${noteId}`)
    await expect(other.locator('.textbox-editor strong')).toHaveText('hello')
    await other.screenshot({ path: 'test-results/shots-301/390-other.png' })
    await context.close()
  })
})

// #306 폰 터치 390: 장 왼쪽 아래 구석 상자의 ⠿ 손잡이가 장 안에서 눌리고, 크기가 섞인 상자의 −/+는 다른 조각 크기를 덮지 않는다.
test.describe('#306 폰 터치 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  test('#306 390 왼쪽 아래 구석 상자: 손잡이 → 막대가 열리고, 섞인 크기의 +는 조각마다 2px', { tag: '@nightly' }, async ({ page }) => {
    const saved = await openNote(page)
    await page.locator('.page-viewport').evaluate((el) => (el.scrollTop = el.scrollHeight))
    // 장 아래 끝(바닥 칩에 가리면 그 바로 위)의 왼쪽 끝
    const at = await page.evaluate(() => {
      const f = document.querySelector('.page-frame')!.getBoundingClientRect()
      const floor = Math.min(innerHeight, ...[...document.querySelectorAll('.bottom-area > *')].map((e) => e.getBoundingClientRect().top))
      return { x: f.left + 4, y: Math.min(f.bottom, floor) - 4 }
    })
    await page.getByRole('button', { name: /^글씨/ }).first().tap()
    await page.touchscreen.tap(at.x, at.y)
    await newBoxFocused(page)
    await page.keyboard.insertText('hello')
    await expect.poll(() => saved.boxes().length).toBe(1)

    // 손잡이는 장 안에 있고 다른 것에 가리지 않는다
    const grip = page.getByRole('button', { name: /글 상자 옮기기/ })
    const clear = await grip.evaluate((el) => {
      const r = el.getBoundingClientRect()
      const f = el.closest('.page-frame')!.getBoundingClientRect()
      const inside = r.left >= f.left && r.top >= f.top && r.right <= f.right && r.bottom <= f.bottom
      return inside && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    })
    expect(clear).toBe(true)

    // 'llo'만 골라 +로 34px → 상자 안에 32(폰 기본, #434)·34px이 섞인다
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft')
    await grip.tap()
    const bar = page.getByRole('toolbar', { name: '글자 서식' })
    await bar.waitFor()
    const g = (await grip.boundingBox())!
    const b = (await bar.boundingBox())!
    expect(overlaps({ left: g.x, top: g.y, right: g.x + g.width, bottom: g.y + g.height }, { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height })).toBe(false)
    const plus = page.getByRole('button', { name: '글자 크기 2px 크게' })
    await plus.tap()
    await page.keyboard.press('End')
    await expect(bar.getByText('섞임')).toBeVisible()
    await plus.tap()
    const sizes = () => page.locator('.textbox-editor p span').evaluateAll((els) => els.map((e) => `${e.textContent}:${(e as HTMLElement).style.fontSize}`))
    await expect.poll(sizes).toEqual(['he:34px', 'llo:36px'])
    await page.screenshot({ path: 'test-results/shots-306/390-corner-mixed.png' })
  })
})

// #299 폰 가로(844×390 터치)·낮은 화면: 도구 막대의 단추에 모두 닿고, 보기를 돌려도·도구 막대를 위에 붙여도 서식 막대 단추가 화면 안에서 눌린다.
/** 서식 막대 단추 가운데 화면 밖(창·지면 보이는 칸)이거나 다른 것(머리글·칩·보기 칸·도구 막대)에 가린 수 */
function barButtonsBlocked(page: Page) {
  return page.evaluate(() => {
    const vp = document.querySelector('.page-viewport')!.getBoundingClientRect()
    return [...document.querySelectorAll('.format-bar button')].filter((b) => {
      const r = b.getBoundingClientRect()
      const x = r.left + r.width / 2
      const y = r.top + r.height / 2
      if (x < Math.max(0, vp.left) || x > Math.min(innerWidth, vp.right) || y < Math.max(0, vp.top) || y > Math.min(innerHeight, vp.bottom)) return true
      const hit = document.elementFromPoint(x, y)
      return !hit || !b.contains(hit)
    }).length
  })
}

/** 지면에서 보이고 떠 있는 것에 가리지 않은 칸의 위쪽 1/3 자리에 글 상자를 만든다(돌린 보기에서도) */
async function tapBox(page: Page, saved: Saved) {
  const at = await page.evaluate(() => {
    const f = document.querySelector('.page-frame')!.getBoundingClientRect()
    const v = document.querySelector('.page-viewport')!.getBoundingClientRect()
    const floor = Math.min(...[...document.querySelectorAll('.bottom-area > *')].map((e) => e.getBoundingClientRect().top))
    const left = Math.max(f.left, v.left)
    const right = Math.min(f.right, v.right, innerWidth)
    const top = Math.max(f.top, v.top)
    const bottom = Math.min(f.bottom, v.bottom, floor)
    return { x: left + (right - left) * 0.3, y: top + (bottom - top) / 3 }
  })
  await page.getByRole('button', { name: /^글씨/ }).first().tap()
  await page.touchscreen.tap(at.x, at.y)
  await newBoxFocused(page)
  await page.keyboard.insertText('hello')
  await expect.poll(() => saved.boxes().length).toBe(1)
  await page.getByRole('button', { name: /글 상자 옮기기/ }).tap()
  await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
}

const LANDSCAPE = [
  { name: '844x390', viewport: { width: 844, height: 390 } },
  { name: '667x375', viewport: { width: 667, height: 375 } },
  { name: '640x400', viewport: { width: 640, height: 400 } },
]

for (const size of LANDSCAPE) {
  test.describe(`낮은 화면 터치 ${size.name}`, () => {
    test.use({ viewport: size.viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

    for (const [dock, dockName] of [['left', '왼쪽'], ['top', '위']] as const) {
      // 같은 준비(크기·막대 자리)의 두 단언을 한 시험으로 묶었다(#437): 단추마다 닿을 수 있다 → 글꼴 목록이 막대에 잘리지 않고 눌린다
      test(`#299 ${size.name} ${dockName} 도구 막대: 단추마다 막대를 밀어 닿을 수 있고, 글꼴 목록이 막대에 잘리지 않고 눌린다`, nightlyFor(size.viewport.width), async ({ page }) => {
        await page.addInitScript((d) => localStorage.setItem('daypage:toolbar-dock', d), dock)
        await openNote(page)
        await page.screenshot({ path: `test-results/shots-299/toolbar-${dock}-${size.name}.png` })
        const unreachable = await page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.toolbar button')]
            // 이 폭에서 숨긴 단추(폰의 막대 옮기기 손잡이)는 뺀다
            .filter((b) => b.getClientRects().length > 0)
            .filter((b) => {
              b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
              const r = b.getBoundingClientRect()
              const x = r.left + r.width / 2
              const y = r.top + r.height / 2
              if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return true
              const hit = document.elementFromPoint(x, y)
              return !hit || !b.contains(hit)
            })
            .map((b) => b.getAttribute('aria-label')),
        )
        expect(unreachable).toEqual([])

        await page.getByRole('button', { name: /^글씨/ }).first().tap()
        const font = page.getByRole('button', { name: /^글꼴:/ })
        await font.evaluate((b) => b.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
        await font.tap()
        const option = page.getByRole('group', { name: '글꼴' }).getByRole('button').first()
        const hit = await option.evaluate((b) => {
          const r = b.getBoundingClientRect()
          const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return !!el && b.contains(el)
        })
        expect(hit).toBe(true)
      })

      for (const turns of [0, 1, 2, 3]) {
        test(`#299 ${size.name} ${dockName} 도구 막대, 보기 ${turns * 90}°: 서식 막대 단추가 모두 화면 안에서 눌린다`, nightlyFor(size.viewport.width), async ({ page }) => {
          await page.addInitScript((d) => localStorage.setItem('daypage:toolbar-dock', d), dock)
          const saved = await openNote(page)
          for (let i = 0; i < turns; i++) await (await rotateButton(page, '화면 시계 방향으로 돌리기')).tap()
          await tapBox(page, saved)
          await page.screenshot({ path: `test-results/shots-299/bar-${dock}-${turns * 90}-${size.name}.png` })
          expect(await barButtonsBlocked(page)).toBe(0)
        })
      }
    }
  })
}

// #308 낮은 화면·돌린 보기: 보기 칸·서식 막대·손잡이·도구 막대가 서로 가리지 않는다.

/** 보이는 지면 칸(지면·지면 칸·바닥 칩/보기 칸 위)의 (fx, fy) 자리에 글 상자를 만든다 */
async function boxAt(page: Page, saved: Saved, fx: number, fy: number) {
  const at = await page.evaluate(
    ([fx, fy]) => {
      const f = document.querySelector('.page-frame')!.getBoundingClientRect()
      const v = document.querySelector('.page-viewport')!.getBoundingClientRect()
      const floor = Math.min(innerHeight, ...[...document.querySelectorAll('.bottom-area > *')].map((e) => e.getBoundingClientRect().top))
      const left = Math.max(f.left, v.left, 0) + 4
      const right = Math.min(f.right, v.right, innerWidth) - 4
      const top = Math.max(f.top, v.top) + 4
      const bottom = Math.min(f.bottom, v.bottom, floor) - 4
      return { x: left + (right - left) * fx, y: top + (bottom - top) * fy }
    },
    [fx, fy],
  )
  await page.getByRole('button', { name: /^글씨/ }).first().tap()
  await page.touchscreen.tap(at.x, at.y)
  await newBoxFocused(page)
  await page.keyboard.insertText('hello')
  await expect.poll(() => saved.boxes().length).toBe(1)
}

/** 화면의 사각형 하나: 그 가운데를 누르면 그 요소가 눌리는지 */
async function hits(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false
    const hit = document.elementFromPoint(x, y)
    return !!hit && el.contains(hit)
  })
}

async function rectOf(page: Page, selector: string): Promise<Rect> {
  return page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
  })
}

const turnRight = async (page: Page) => (await rotateButton(page, '화면 시계 방향으로 돌리기')).tap()

test.describe('#308 낮은 화면 터치 844x390', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  test('#308 아래 도구 막대: 단추가 모두 눌리고 보기 칸·칩과 겹치지 않는다', { tag: '@nightly' }, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('daypage:toolbar-dock', 'bottom'))
    await openNote(page)
    await page.screenshot({ path: 'test-results/shots-308/toolbar-bottom-844x390.png' })
    const r = await page.evaluate(() => {
      const box = (e: Element) => e.getBoundingClientRect()
      const toolbar = box(document.querySelector('.toolbar')!)
      const floating = [...document.querySelectorAll('.bottom-area > *')].map(box)
      const blocked = [...document.querySelectorAll<HTMLElement>('.toolbar button')]
        .filter((b) => b.getClientRects().length > 0)
        .filter((b) => {
          const q = b.getBoundingClientRect()
          const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)
          return !hit || !b.contains(hit)
        })
        .map((b) => b.getAttribute('aria-label'))
      return { toolbar: { left: toolbar.left, top: toolbar.top, right: toolbar.right, bottom: toolbar.bottom }, floating, blocked }
    })
    expect(r.blocked).toEqual([])
    for (const f of r.floating) expect(overlaps(r.toolbar, f)).toBe(false)
  })

  test('#308 위 도구 막대, 가운데 상자: 서식 막대가 글·손잡이·보기 칸을 가리지 않는다', { tag: '@nightly' }, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('daypage:toolbar-dock', 'top'))
    const saved = await openNote(page)
    await boxAt(page, saved, 0.5, 0.5)
    await page.getByRole('button', { name: /글 상자 옮기기/ }).tap()
    await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
    await page.screenshot({ path: 'test-results/shots-308/bar-top-center-844x390.png' })
    const bar = await rectOf(page, '.format-bar')
    for (const s of ['.textbox', '.textbox-grip', '.bottom-area > :last-child', '.toolbar']) expect(overlaps(bar, await rectOf(page, s)), s).toBe(false)
    expect(await barButtonsBlocked(page)).toBe(0)
  })

  test('#308 위 도구 막대, 보기 270°: 막대를 연 뒤 손잡이를 다시 누르면 손잡이가 눌려 막대가 닫힌다', { tag: '@nightly' }, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('daypage:toolbar-dock', 'top'))
    const saved = await openNote(page)
    for (let i = 0; i < 3; i++) await turnRight(page)
    await boxAt(page, saved, 0.5, 0.5)
    const grip = page.getByRole('button', { name: /글 상자 옮기기/ })
    await grip.tap()
    await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
    await page.screenshot({ path: 'test-results/shots-308/bar-top-270-844x390.png' })
    expect(await hits(page, '.textbox-grip')).toBe(true)
    await grip.tap()
    await expect(page.getByRole('toolbar', { name: '글자 서식' })).toHaveCount(0)
  })

  test('#308 왼쪽 도구 막대가 넘쳐 스크롤되면 넘친 끝을 흐리게 보인다', { tag: '@nightly' }, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('daypage:toolbar-dock', 'left'))
    await openNote(page)
    const toolbar = page.locator('.toolbar')
    await expect(toolbar).toHaveAttribute('data-more', 'end')
    await page.screenshot({ path: 'test-results/shots-308/toolbar-left-more-844x390.png' })
    await toolbar.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await expect(toolbar).toHaveAttribute('data-more', 'start')
  })
})

test.describe('#308 폰 터치 390', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  for (const fy of [0.02, 0.5, 0.98]) {
    test(`#308 보기 90°, 왼쪽 끝 상자(${fy}): 손잡이가 화면 안에서 눌리고 막대가 열린다`, { tag: '@nightly' }, async ({ page }) => {
      const saved = await openNote(page)
      await turnRight(page)
      await boxAt(page, saved, 0, fy)
      const grip = await rectOf(page, '.textbox-grip')
      expect(grip.left).toBeGreaterThanOrEqual(0)
      expect(grip.right).toBeLessThanOrEqual(390)
      expect(await hits(page, '.textbox-grip')).toBe(true)
      await page.getByRole('button', { name: /글 상자 옮기기/ }).tap()
      await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
      await page.screenshot({ path: `test-results/shots-308/grip-390-90-left-${fy}.png` })
      expect(await barButtonsBlocked(page)).toBe(0)
    })
  }
})

// #319 붙임 저장값 「아래」가 남은 채 좁은 화면으로 바뀌면 막대는 위에 놓인다. 서식 막대는 저장값이 아니라 실제 자리로 비켜서 상자 곁에 선다.
test.describe('#319 844x390 아래 붙임 → 390 세로', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  for (const [turns, spot, fx, fy] of [
    [2, '오른쪽 위', 1, 0],
    [0, '왼쪽 아래', 0, 1],
    [0, '가운데', 0.5, 0.5],
  ] as const) {
    test(`#319 보기 ${turns * 90}° ${spot} 상자: 서식 막대가 상자 곁에 서고 손잡이·글·도구 막대·보기 칸을 가리지 않는다`, { tag: '@nightly' }, async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('daypage:toolbar-dock', 'bottom'))
      const saved = await openNote(page)
      await expect(page.locator('.toolbar')).toHaveAttribute('data-dock', 'bottom')
      await page.setViewportSize({ width: 390, height: 844 })
      for (let i = 0; i < turns; i++) await turnRight(page)
      await boxAt(page, saved, fx, fy)
      await page.getByRole('button', { name: /글 상자 옮기기/ }).tap()
      await page.getByRole('toolbar', { name: '글자 서식' }).waitFor()
      await page.screenshot({ path: `test-results/shots-319/bar-390-${turns * 90}-${fx}-${fy}.png` })
      const bar = await rectOf(page, '.format-bar')
      for (const s of ['.textbox', '.textbox-grip', '.toolbar', '.bottom-area > :last-child']) expect(overlaps(bar, await rectOf(page, s)), s).toBe(false)
      // 상자 곁: 막대와 상자(손잡이 포함) 사이가 손잡이 하나 거리 안
      const box = await rectOf(page, '.textbox')
      const grip = await rectOf(page, '.textbox-grip')
      const span = { left: Math.min(box.left, grip.left), top: Math.min(box.top, grip.top), right: Math.max(box.right, grip.right), bottom: Math.max(box.bottom, grip.bottom) }
      const gap = Math.max(span.top - bar.bottom, bar.top - span.bottom, span.left - bar.right, bar.left - span.right)
      expect(gap).toBeLessThanOrEqual(40)
      expect(await barButtonsBlocked(page)).toBe(0)
    })
  }
})

// #319 낮은 가로 화면의 위·아래 막대는 한 줄이다(줄을 바꾸면 지면이 위쪽 조금만 남는다).
for (const touch of [false, true]) {
  test.describe(`#319 844x390 ${touch ? '터치' : '마우스'} 위·아래 막대`, () => {
    test.use({ viewport: { width: 844, height: 390 }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2 })

    for (const dock of ['bottom', 'top'] as const) {
      test(`#319 ${dock} 막대는 한 줄이고 단추마다 막대를 밀어 닿는다`, { tag: '@nightly' }, async ({ page }) => {
        await page.addInitScript((d) => localStorage.setItem('daypage:toolbar-dock', d), dock)
        // 사진 단추까지 켠 막대(리뷰 화면)
        await page.route('**/api/client-config', async (route) => {
          const res = await route.fetch()
          await route.fulfill({ response: res, json: { ...((await res.json()) as object), photos: true } })
        })
        await openNote(page)
        await expect(page.getByRole('button', { name: '사진', exact: true })).toBeAttached()
        // 글씨 도구를 들면 글꼴 단추가 더 붙는다(리뷰에서 두 줄로 접힌 막대)
        await page.getByRole('button', { name: /^글씨/ }).first().click()
        await expect(page.getByRole('button', { name: /^글꼴:/ })).toBeAttached()
        await page.screenshot({ path: `test-results/shots-319/toolbar-${dock}-${touch ? 'touch' : 'mouse'}-844x390.png` })
        const toolbar = await rectOf(page, '.toolbar')
        // 한 줄: 단추 48 + 안쪽 여백·테두리(두 줄이면 110 넘음)
        expect(toolbar.bottom - toolbar.top).toBeLessThanOrEqual(72)
        const r = await page.evaluate(() => {
          const floating = [...document.querySelectorAll('.bottom-area > *, .note-header')].map((e) => e.getBoundingClientRect())
          const unreachable = [...document.querySelectorAll<HTMLElement>('.toolbar button')]
            .filter((b) => b.getClientRects().length > 0)
            .filter((b) => {
              b.scrollIntoView({ block: 'nearest', inline: 'nearest' })
              const q = b.getBoundingClientRect()
              const hit = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)
              return !hit || !b.contains(hit)
            })
            .map((b) => b.getAttribute('aria-label'))
          return { floating: floating.map((f) => ({ left: f.left, top: f.top, right: f.right, bottom: f.bottom })), unreachable }
        })
        expect(r.unreachable).toEqual([])
        for (const f of r.floating) expect(overlaps(toolbar, f)).toBe(false)
      })
    }
  })
}

// #318 키보드로 고른 글자는 손잡이·서식 막대로 초점이 옮겨가도 남고, 막대의 색은 그 범위에만 걸린다(마우스와 같게).
test('#318 1280 키보드: Shift+화살표로 고른 글자 → Shift+Tab 손잡이 → Enter 막대 → 색 주황이면 고른 부분만 칠해진다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await makeBox(page)
  const editor = page.getByRole('textbox', { name: '글 상자' })
  await editor.click()
  await editorFocusSettled(page)
  await page.keyboard.press('End')
  await expect.poll(() => caretAtEnd(page)).toBe(true)
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: /글 상자 옮기기/ })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '굵게' })).toBeFocused()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: /^글자 색:/ })).toBeFocused()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '글자 색 주황' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor.locator('span[style*="color"]')).toHaveText('world')
  await expect(editor).toHaveText('hello world')
  await page.screenshot({ path: 'test-results/shots-318/keyboard-color-1280.png' })
  // 막대를 닫으면 고른 범위가 편집기에 돌아온다
  await page.keyboard.press('Escape')
  await expect(editor).toBeFocused()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('world')
})

// #324 키보드로 연 막대의 서식 단추는 초점을 그 단추에 남긴다: Tab으로 다음 서식을 이어 건다.
test('#324 1280 키보드: 고른 글자 → 손잡이 Enter → 굵게 Enter → Tab → 색 주황이면 고른 부분에 둘 다 걸리고 막대는 열려 있다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await makeBox(page)
  const editor = page.getByRole('textbox', { name: '글 상자' })
  const bar = page.getByRole('toolbar', { name: '글자 서식' })
  await editor.click()
  await editorFocusSettled(page)
  await page.keyboard.press('End')
  await expect.poll(() => caretAtEnd(page)).toBe(true)
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '굵게' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '굵게' })).toBeFocused()
  await expect(page.getByRole('button', { name: '굵게' })).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '기울임' })).toBeFocused()
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: /^글자 색:/ })).toBeFocused()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '글자 색 주황' })).toBeFocused()
  await page.keyboard.press('Enter')
  // 색 줄이 닫혀도 초점은 막대(글자 색 단추)에 남는다
  await expect(page.getByRole('button', { name: /^글자 색:/ })).toBeFocused()
  await expect(editor.locator('strong')).toHaveText('world')
  await expect(editor.locator('span[style*="color"]')).toHaveText('world')
  await expect(editor).toHaveText('hello world')
  await page.keyboard.press('Tab')
  await expect(bar).toBeVisible()
  await expect(page.getByRole('button', { name: '글자 크기 작게' })).toBeFocused()
  if (process.env.E2E_SHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SHOT_DIR}/324-keyboard-bold-color.png` })
})

// 마우스로 연 막대는 서식 단추를 눌러도 편집기에 초점이 남는다(이어 쓴다)
test('#324 1280 마우스: 글자를 고르고 ⠿ → 굵게를 눌러도 초점은 글 상자에 있다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await makeBox(page)
  const editor = page.getByRole('textbox', { name: '글 상자' })
  await editor.click()
  await page.getByRole('button', { name: /글 상자 옮기기/ }).click()
  await page.getByRole('button', { name: '굵게' }).click()
  await expect(editor).toBeFocused()
  await expect(editor.locator('strong')).toHaveText('hello world')
})

// #322 손잡이에 가 있는 동안 남이 고른 단어 앞에 글자를 쳐도, 막대의 색은 고른 그 단어에만 걸린다.
test('#322 1280 두 사람: A가 「world」를 고르고 손잡이로 → B가 앞에 글자 입력 → A가 색 주황이면 「world」만 칠해진다', async ({ page, browser, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const saved = await openNote(page)
  // B는 A가 상자를 만드는 동안 같은 노트를 연다(시험 시간 한도)
  const opening = (async () => {
    const context = await browser.newContext({ baseURL, viewport: { width: 1280, height: 800 } })
    const other = await context.newPage()
    await context.request.get('/auth/dev-login?kakao_id=9002&next=/api/me')
    await other.goto(page.url())
    await other.locator('.page-frame').waitFor()
    await other.keyboard.press('t')
    return { context, other }
  })()
  const vp = (await page.locator('.page-viewport').boundingBox())!
  await page.keyboard.press('t')
  await page.mouse.click(vp.x + vp.width / 2, vp.y + vp.height / 3)
  await newBoxFocused(page)
  await page.keyboard.insertText('hello world')
  await expect.poll(() => saved.boxes().length).toBe(1)
  // B가 다 열린 뒤에 고른다(B가 들어오며 오는 동기화가 Shift+화살표 사이에 끼면 고른 범위가 줄어든다)
  const { context, other } = await opening
  const editor = page.getByRole('textbox', { name: '글 상자' })
  const theirs = other.getByRole('textbox', { name: '글 상자' })
  await expect(theirs).toHaveText('hello world')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowLeft')
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('world')
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: /글 상자 옮기기/ })).toBeFocused()

  await theirs.click()
  await expect(theirs).toBeFocused()
  await other.keyboard.press('Home')
  await other.keyboard.insertText('ab ')
  await expect(theirs).toHaveText('ab hello world')
  await expect(editor).toHaveText('ab hello world')

  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: '굵게' })).toBeFocused()
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: '글자 색 주황' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(editor.locator('span[style*="color"]')).toHaveText('world')
  await expect(theirs.locator('span[style*="color"]')).toHaveText('world')
  if (process.env.E2E_SHOT_DIR) await page.screenshot({ path: `${process.env.E2E_SHOT_DIR}/322-peer-insert-color.png` })
  await context.close()
})


// #358 키보드로 고른 글자에 Ctrl+B 한 번: 고른 범위 전체가 굵고 고른 범위는 그대로다(Tab으로 들어간 상자든 클릭으로 들어간 상자든).
// 고르자마자 누른다: 편집기가 selectionchange를 읽기 전에 키가 와도 화면 선택에 걸린다. 고른 글자는 Ctrl+B를 받은 그때의 화면 선택으로 확인한다(사이에 기다리지 않는다).
// 새 상자는 편집기가 초점을 받은 뒤 치고, 초점 직후 편집기가 선택을 다시 쓰는 일을 마친 뒤 End를 친다(#367).
for (const via of ['tab', 'click'] as const) {
  for (const c of [
    { text: '오늘은 어디가?', at: '끝', left: 0, pick: 2 },
    { text: '오늘은 어디가?', at: '가운데', left: 4, pick: 3 },
    { text: 'hello world', at: '끝', left: 0, pick: 5 },
    { text: 'hello world', at: '가운데', left: 3, pick: 5 },
  ]) {
    test(`#358 1440 ${via}로 들어간 상자: 「${c.text}」 ${c.at}의 ${c.pick}글자를 Shift+←로 고르고 Ctrl+B 한 번 → 고른 글자 전체가 굵고 선택이 남는다`, { tag: '@nightly' }, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 })
      const saved = await openNote(page)
      const vp = (await page.locator('.page-viewport').boundingBox())!
      await page.keyboard.press('t')
      await page.mouse.click(vp.x + vp.width / 2, vp.y + vp.height / 3)
      await newBoxFocused(page)
      await page.keyboard.insertText(c.text)
      await expect.poll(() => saved.boxes().length).toBe(1)
      const editor = page.getByRole('textbox', { name: '글 상자' })
      if (via === 'tab') {
        await page.keyboard.press('Shift+Tab')
        await expect(page.getByRole('button', { name: /글 상자 옮기기/ })).toBeFocused()
        await page.keyboard.press('Tab')
      } else {
        await editor.click()
      }
      await expect(editor).toBeFocused()
      await editorFocusSettled(page)
      await page.keyboard.press('End')
      await expect.poll(() => caretAtEnd(page)).toBe(true)
      await page.evaluate(() => {
        const w = window as unknown as { pickedAtB?: string }
        document.addEventListener('keydown', (e) => { if (e.key === 'b' && e.ctrlKey) w.pickedAtB ??= window.getSelection()?.toString() }, { capture: true })
      })
      for (let i = 0; i < c.left; i++) await page.keyboard.press('ArrowLeft')
      for (let i = 0; i < c.pick; i++) await page.keyboard.press('Shift+ArrowLeft')
      await page.keyboard.press('Control+b')
      const end = c.text.length - c.left
      const want = c.text.slice(end - c.pick, end)
      expect(await page.evaluate(() => (window as unknown as { pickedAtB?: string }).pickedAtB)).toBe(want)
      await expect(editor.locator('strong')).toHaveText(want)
      await expect(editor).toHaveText(c.text)
      expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(want)
    })
  }
}
