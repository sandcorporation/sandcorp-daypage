import { expect, test, type Locator, type Page } from '@playwright/test'
import { newBoxFocused, openNote, zoomPercent } from './helpers'

// #383 마우스 1280·100%: 폭 손잡이의 넓힌 누르는 영역(손가락용, #337)은 마우스 누름을 가져가지 않는다.
// 쓰는 상자 오른쪽 +8px 빈 곳을 누르고 치면 새 상자가 생긴다. 마우스를 올려 손잡이가 뜬 쓰지 않는 상자의 테두리를 누르면 그 상자 편집기로 간다.
test.use({ viewport: { width: 1280, height: 800 } })

async function at100(page: Page) {
  const saved = await openNote(page)
  await page.keyboard.press('t')
  const zoomIn = page.getByRole('button', { name: '확대', exact: true })
  for (let i = 0; i < 10 && (await zoomPercent(page)) < 100; i++) await zoomIn.click()
  await expect.poll(() => zoomPercent(page)).toBe(100)
  return saved
}

/** 화면 점이 걸리는 요소의 클래스 */
const hitAt = (page: Page, p: { x: number; y: number }) =>
  page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.className ?? '', p)

const textOf = (box: Locator) => box.locator('.textbox-editor')

test('#383 1280 마우스 100%: 쓰는 상자 오른쪽 +8px 빈 곳을 누르고 친 글은 새 상자에 들어간다', async ({ page }) => {
  const saved = await at100(page)
  const vp = page.viewportSize()!
  await page.mouse.click(vp.width * 0.3, vp.height * 0.4)
  await newBoxFocused(page)
  await page.keyboard.insertText('재고1')
  await expect.poll(() => saved.boxes().length).toBe(1)
  const first = page.locator('.textbox', { hasText: '재고1' })
  const r = (await first.boundingBox())!
  const press = { x: r.x + r.width + 8, y: r.y + r.height / 2 }
  // 100%에서 보이는 폭 손잡이는 상자 오른쪽 -2~+10px에 선다: +8px은 손잡이 몸 위다(고치기 전에는 끌지 않은 누름이 아무 일도 하지 않아 초점이 그 상자에 남았다)
  expect(await hitAt(page, press)).toBe('textbox-handle')
  await page.mouse.click(press.x, press.y)
  await newBoxFocused(page)
  await page.keyboard.insertText('문의1')
  await expect.poll(() => saved.boxes().length).toBe(2)
  await expect(textOf(first)).toHaveText('재고1')
  await expect(textOf(page.locator('.textbox', { hasText: '문의1' }))).toHaveText('문의1')

  // 보이는 손잡이 밖(넓힌 누르는 영역에만 걸린 자리, 손잡이 오른쪽 +4px)도 새 상자다: 넓힌 영역은 마우스 누름을 가져가지 않는다
  const second = page.locator('.textbox', { hasText: '문의1' })
  const body = (await second.locator('.textbox-handle').boundingBox())!
  const outer = { x: body.x + body.width + 4, y: body.y + body.height / 2 }
  expect(await hitAt(page, outer)).toBe('textbox-handle')
  await page.mouse.click(outer.x, outer.y)
  await newBoxFocused(page)
  await page.keyboard.insertText('비고1')
  await expect.poll(() => saved.boxes().length).toBe(3)
  await expect(textOf(second)).toHaveText('문의1')
})

test('#383 1280 마우스 100%: 쓰지 않는 상자의 오른쪽 테두리 -1·-2px·왼쪽 +1px를 누르고 친 글은 그 상자의 누른 쪽 끝에 들어간다', async ({ page }) => {
  const saved = await at100(page)
  const vp = page.viewportSize()!
  await page.mouse.click(vp.width * 0.3, vp.height * 0.4)
  await newBoxFocused(page)
  await page.keyboard.insertText('q')
  await expect.poll(() => saved.boxes().length).toBe(1)
  const q = page.locator('.textbox', { hasText: 'q' })
  const r = (await q.boundingBox())!
  const y = r.y + r.height / 2
  const presses: [string, number, string, string][] = [
    ['오른쪽 -1', r.x + r.width - 1, 'textbox-handle', 'qZ'],
    ['오른쪽 -2', r.x + r.width - 2, 'textbox-handle', 'qZZ'],
    // 왼쪽 테두리는 바깥 ⠿가 걸쳐 있다: 서식 막대가 아니라 글 처음으로 간다(펜·손가락처럼)
    ['왼쪽 +1', r.x + 1, 'textbox-grip', 'ZqZZ'],
  ]
  for (const [, x, handle, want] of presses) {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await expect(textOf(q)).not.toBeFocused()
    // 마우스를 올리면 손잡이가 뜬다(handles-hover): 그 손잡이가 테두리를 덮는다
    await page.mouse.move(x, y)
    expect(await hitAt(page, { x, y })).toBe(handle)
    await page.mouse.down()
    await page.mouse.up()
    await expect(textOf(q)).toBeFocused()
    await page.keyboard.insertText('Z')
    await expect(textOf(q)).toHaveText(want)
  }
  await expect(page.locator('.format-bar')).toHaveCount(0)
  expect(saved.boxes()).toHaveLength(1)
})

test('#383 1280 마우스 100%: 쓰지 않는 상자의 위 테두리 가운데를 누르고 친 글은 가장 가까운 글자 자리(글 끝)에 들어간다', async ({ page }) => {
  const saved = await at100(page)
  const vp = page.viewportSize()!
  await page.mouse.click(vp.width * 0.3, vp.height * 0.4)
  await newBoxFocused(page)
  await page.keyboard.insertText('base')
  await expect.poll(() => saved.boxes().length).toBe(1)
  // 커서를 글 맨 앞에 두고 편집을 마친다: 누른 뒤 커서가 글 끝이면 누름이 옮긴 것이다
  await page.keyboard.press('Home')
  const box = page.locator('.textbox', { hasText: 'base' })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await expect(textOf(box)).not.toBeFocused()
  // 글 줄(P)의 맞는 영역이 편집기 위로 넘친다. 넘치는 높이는 글꼴·기계마다 달라(리뷰 기계에서는 몇 px) 같은 모양을 여기서 만든다
  await page.addStyleTag({ content: '.textbox-editor p { position: relative } .textbox-editor p::before { content: ""; position: absolute; left: 0; right: 0; top: -4px; height: 4px }' })
  // 상자 위 테두리 가운데(상자 위 +0.8px)가 편집기 밖인데 맞는 요소가 P인 때를 기다린다. 상자가 몇 px 옮겨 앉을 수 있어(머리말·보기 맞춤)
  // 자리와 맞는 요소를 한 번에 잰다
  const probe = () =>
    page.evaluate(() => {
      const frame = document.querySelector('.textbox')!.getBoundingClientRect()
      const editorTop = document.querySelector('.textbox .textbox-editor')!.getBoundingClientRect().top
      const x = frame.left + frame.width / 2
      const y = frame.top + 0.8
      return { x, y, outside: y < editorTop, tag: document.elementFromPoint(x, y)?.tagName }
    })
  // 두 프레임 사이에 자리가 그대로이고 편집기 밖이며 P가 맞는 때
  const nextFrame = () => page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await expect
    .poll(async () => {
      const a = await probe()
      await nextFrame()
      const b = await probe()
      if (a.x !== b.x || a.y !== b.y) return '움직이는 중'
      return b.outside ? b.tag : '편집기 안'
    }, { intervals: [20, 50, 100] })
    .toBe('P')
  const press = await probe()
  await page.mouse.click(press.x, press.y)
  await expect(textOf(box)).toBeFocused()
  await page.keyboard.insertText('1')
  await expect(textOf(box)).toHaveText('base1')
})
