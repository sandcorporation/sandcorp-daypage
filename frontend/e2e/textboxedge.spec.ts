import { expect, test, type Page } from './fixtures'
import { Hands, openNote } from './helpers'

// #377 390 터치: 새로 연 화면에서 글씨 도구로 첫 톡을 하고 바로 친 글이 새 상자에 들어간다.
// 톡을 누를 때 키보드를 띄우려고 보이지 않는 입력 칸(keyboardProxy)이 초점을 받는다. 뗄 때 상자를 만들고(#365) 그 뗌 처리 안에서
// 초점이 새 편집기로 넘어가야 한다: 다음 일(task)까지 proxy에 남으면 그사이 친 글은 proxy에 들어가 사라진다.
test.describe('390 터치', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('#377 390 터치: 첫 톡 직후 바로 친 「톡」이 새 상자에 들어간다', { tag: '@nightly' }, async ({ page }) => {
    const saved = await openNote(page)
    const hands = await Hands.on(page)
    await page.getByRole('button', { name: /^글씨/ }).first().tap()
    const frame = (await page.locator('.page-frame').boundingBox())!
    // 뗀 바로 다음 일(task)에 친 글: 그때 초점을 가진 칸에 넣는다(시간 대기가 아니라 일 하나 뒤)
    await page.evaluate(() =>
      window.addEventListener(
        'pointerup',
        () => {
          const next = new MessageChannel()
          next.port1.onmessage = () => document.execCommand('insertText', false, '톡')
          next.port2.postMessage(null)
        },
        { once: true },
      ),
    )
    await hands.fingerTap({ x: frame.x + frame.width / 3, y: frame.y + frame.height / 3 })
    await expect(page.locator('.textbox .textbox-editor')).toHaveText('톡')
    await expect(page.locator('.textbox.is-focused .textbox-editor')).toBeFocused()
    await expect.poll(() => saved.boxes().length).toBe(1)
  })
})

// #377 820 펜(화면 맞춤): 글 상자 테두리(편집기 밖) 띠를 펜으로 누르고 친 글이 그 상자에 들어간다.
// 보기 회전은 마우스 칸(textboxedge.desktop)과 단위 시험(boxPress)이 덮는다. 손가락은 단위 시험만 덮는다:
// Chromium은 손가락 누름을 가까운 편집 칸으로 옮겨(touch adjustment) 상자 밖 1px를 눌러도 편집기가 받는다.
/**
 * 글씨 도구로 상자 둘(P·Q)을 만들고, Q의 테두리 띠(장 2px, 편집기·손잡이 밖) 가운데 누를 자리를 돌려준다.
 * 누른 곳(pointerdown 대상)을 적어 두어 정말 테두리를 눌렀는지 본다(typedIntoQ).
 */
async function twoBoxes(page: Page, hands: Hands) {
  const saved = await openNote(page)
  await page.getByRole('button', { name: /^글씨/ }).first().tap()
  const vp = page.viewportSize()!
  const writing = page.locator('.textbox.is-focused .textbox-editor')
  await hands.fingerTap({ x: vp.width * 0.3, y: vp.height * 0.35 })
  await expect(writing).toBeFocused()
  await page.keyboard.insertText('p')
  await hands.fingerTap({ x: vp.width * 0.3, y: vp.height * 0.55 })
  await expect(writing).toHaveText('')
  await page.keyboard.insertText('q')
  await expect.poll(() => saved.boxes().length).toBe(2)
  const q = page.locator('.textbox', { hasText: 'q' })
  // Q 화면 왼쪽·아래·위 변 가운데의 테두리 띠 중 상자 자신이 맞는 곳
  const press = await q.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const d = (parseFloat(getComputedStyle(el).borderLeftWidth) * (r.width / (el as HTMLElement).offsetWidth)) / 2
    const sides = [
      { x: r.left + d, y: r.top + r.height / 2 },
      { x: r.left + r.width / 2, y: r.bottom - d },
      { x: r.left + r.width / 2, y: r.top + d },
    ]
    const w = window as unknown as { pressedOn: string[] }
    w.pressedOn = []
    window.addEventListener('pointerdown', (e) => w.pressedOn.push(e.target === el ? 'frame' : String((e.target as Element).className)), { capture: true })
    return sides.find((p) => document.elementFromPoint(p.x, p.y) === el) ?? null
  })
  expect(press).not.toBeNull()
  return { saved, p: page.locator('.textbox', { hasText: 'p' }), q, press: press! }
}

/** 마지막 누름이 Q 테두리였고, 친 Z가 Q에만 들어갔다 */
async function typedIntoQ(page: Page, { saved, p, q }: Awaited<ReturnType<typeof twoBoxes>>) {
  expect(await page.evaluate(() => (window as unknown as { pressedOn: string[] }).pressedOn.at(-1))).toBe('frame')
  await expect(q.locator('.textbox-editor')).toBeFocused()
  await page.keyboard.insertText('Z')
  await expect(q.locator('.textbox-editor')).toHaveText(/^(Zq|qZ)$/)
  await expect(p.locator('.textbox-editor')).toHaveText('p')
  await expect.poll(() => saved.boxes().length).toBe(2)
}

test.describe('820 펜', () => {
  test.use({ viewport: { width: 820, height: 1180 } })
  test('#377 820 펜, 쓰지 않을 때: Q 테두리를 펜으로 누르고 친 Z가 Q에 들어간다', { tag: '@nightly' }, async ({ page }) => {
    const hands = await Hands.on(page)
    const boxes = await twoBoxes(page, hands)
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await hands.penStroke([boxes.press])
    await typedIntoQ(page, boxes)
  })
})
