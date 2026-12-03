import { expect, test } from './fixtures'
import { openNote, newBoxFocused } from './helpers'

// #82 더해 고르기는 터치 기기에서만 보인다(마우스 기기에서는 shift+누르기를 쓴다)

test('#82 마우스 기기에서는 더해 고르기·손가락 단추가 보이지 않는다', async ({ page }) => {
  await openNote(page)
  await page.getByRole('button', { name: '선택·이동' }).click()
  await expect(page.getByRole('group', { name: '손가락·화면' })).toBeHidden()
  await expect(page.getByRole('button', { name: '더해 고르기' })).toBeHidden()
})

// #89 보기 돌리기·뒤집기: 데스크톱 단축키 경로

const matrixOf = (page: import('@playwright/test').Page) =>
  page.locator('.page-stage').evaluate((el) => getComputedStyle(el).transform)

test('#89 R·Shift+R·M·Shift+0 단축키와 버튼, 90도에서 맞춤 배율·스크롤 상자 재계산, 글 입력 중 무시', async ({ page }) => {
  await openNote(page)
  const requests: string[] = []
  page.on('request', (r) => requests.push(`${r.method()} ${new URL(r.url()).pathname}`))
  const storageBefore = await page.evaluate(() => JSON.stringify({ ...localStorage }))
  const frame = page.locator('.page-frame')
  const viewport = page.locator('.page-viewport')

  const box0 = (await frame.boundingBox())!
  expect(box0.height / box0.width).toBeCloseTo(1.5, 2)

  await page.keyboard.press('r') // 시계 방향 90도: 가로·세로가 바뀐다
  await expect.poll(() => matrixOf(page)).toBe('matrix(0, 1, -1, 0, ' + Math.round((await frame.boundingBox())!.width) + ', 0)')
  const box1 = (await frame.boundingBox())!
  expect(box1.width / box1.height).toBeCloseTo(1.5, 2)
  // 맞춤 배율을 다시 계산했다: 보이는 폭에 들어오고 가로 스크롤이 없다
  const fits = await viewport.evaluate((el) => ({ over: el.scrollWidth - el.clientWidth, w: el.clientWidth }))
  expect(fits.over).toBeLessThanOrEqual(0)
  expect(box1.width).toBeLessThanOrEqual(fits.w)

  await page.keyboard.press('Shift+R') // 반시계: 원위치
  await expect.poll(() => matrixOf(page)).toBe('none')
  await page.keyboard.press('Shift+R') // 270도
  await expect.poll(async () => (await frame.boundingBox())!.width > (await frame.boundingBox())!.height).toBe(true)
  await page.keyboard.press('m')
  await page.keyboard.press('Shift+0')
  await expect.poll(() => matrixOf(page)).toBe('none')
  await page.keyboard.press('0') // 폭에 맞추기는 그대로 동작한다
  await expect(page.getByRole('button', { name: '폭에 맞추기' })).toHaveAttribute('aria-pressed', 'true')

  // 버튼: 돌리면 원위치 버튼이 강조된다
  const reset = page.getByRole('button', { name: '원위치' })
  await expect(reset).toHaveAccessibleDescription('지금 원위치예요')
  await page.getByRole('button', { name: '화면 시계 방향으로 돌리기', exact: true }).click()
  await expect(reset).toHaveAccessibleDescription('보기가 돌아가거나 뒤집혀 있어요')
  await page.getByRole('button', { name: '좌우 뒤집기', exact: true }).click()
  await expect(page.getByRole('button', { name: '좌우 뒤집기', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await reset.click()
  await expect.poll(() => matrixOf(page)).toBe('none')

  // 돌리기·뒤집기만으로는 서버 요청도 저장소 쓰기도 없다
  expect(requests.filter((r) => !r.startsWith('GET '))).toEqual([])
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).toBe(storageBefore)

  // 글 입력 중에는 무시한다
  await page.getByRole('button', { name: '글씨' }).click()
  const vp = (await viewport.boundingBox())!
  await page.mouse.click(vp.x + 200, vp.y + 200)
  await newBoxFocused(page)
  await page.keyboard.insertText('r')
  await page.keyboard.press('m')
  expect(await matrixOf(page)).toBe('none')
})

test('#89·#395 폰 폭 390px: 아래 도구가 왼쪽 아래 48px 알약 한 줄로 모이고, 펼친 돌리기 알약은 화면 안에서 겹치지 않으며 Esc로 닫힌다', { tag: '@nightly' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openNote(page)
  await page.keyboard.press('r')
  await expect(page.locator('.zoom-control')).toHaveCount(0)
  const pill = await page.evaluate(() => {
    const area = document.querySelector('.bottom-area')!.getBoundingClientRect()
    const buttons = [...document.querySelectorAll<HTMLElement>('.bottom-area button')]
      .filter((b) => b.offsetParent !== null)
      .map((b) => b.getBoundingClientRect())
    return {
      height: area.height,
      left: area.left,
      right: area.right,
      bottomGap: window.innerHeight - area.bottom,
      count: buttons.length,
      heights: [...new Set(buttons.map((r) => Math.round(r.height)))],
      centers: [...new Set(buttons.map((r) => Math.round(r.top + r.height / 2)))],
    }
  })
  expect(pill.height).toBe(48)
  expect(pill.left).toBe(12)
  expect(pill.right).toBeLessThanOrEqual(390 - 12)
  expect(pill.bottomGap).toBe(12)
  // 연결 점·새 소식·건의·돌리기(마우스 기기라 손가락 묶음은 없다)
  expect(pill.count).toBe(4)
  expect(pill.heights).toEqual([40])
  expect(pill.centers).toHaveLength(1)

  const toggle = page.getByRole('button', { name: '화면 돌리기', exact: true })
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const group = page.getByRole('group', { name: '화면 돌리기·뒤집기' })
  await expect(group).toBeVisible()
  const m = await page.evaluate(() => {
    const r = document.querySelector('.rotate-control')!.getBoundingClientRect()
    const a = document.querySelector('.bottom-area')!.getBoundingClientRect()
    return {
      docOver: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      vpOver: document.querySelector('.page-viewport')!.scrollWidth - document.querySelector('.page-viewport')!.clientWidth,
      inside: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0,
      above: r.bottom <= a.top,
      height: r.height,
    }
  })
  expect(m.docOver).toBeLessThanOrEqual(0)
  expect(m.vpOver).toBeLessThanOrEqual(0)
  expect(m.inside).toBe(true)
  expect(m.above).toBe(true)
  expect(m.height).toBe(48)
  // 돌린 채라 원위치가 강조된다
  await expect(page.getByRole('button', { name: '원위치' })).toHaveAccessibleDescription('보기가 돌아가거나 뒤집혀 있어요')
  await page.getByRole('button', { name: '원위치' }).click()
  await expect.poll(() => matrixOf(page)).toBe('none')
  await page.keyboard.press('Escape')
  await expect(group).toBeHidden()
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
})

// #275 원위치·맞추기는 스크롤을 종이 맨 위로 되돌린다
test('#275 돌린 채 아래로 스크롤해도 원위치·폭에 맞추기를 누르면 종이 맨 위가 보인다', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await openNote(page)
  const viewport = page.locator('.page-viewport')
  const scrollTop = () => viewport.evaluate((el) => el.scrollTop)
  const toBottom = async () => {
    await viewport.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    expect(await scrollTop()).toBeGreaterThan(100)
  }

  await page.keyboard.press('r')
  await expect.poll(() => matrixOf(page)).not.toBe('none')
  await toBottom()
  await page.getByRole('button', { name: '원위치' }).click()
  await expect.poll(() => matrixOf(page)).toBe('none')
  await expect.poll(scrollTop).toBe(0)

  // 이미 맞춤 상태에서 누르는 맞추기(버튼·0)
  await toBottom()
  await page.getByRole('button', { name: '폭에 맞추기' }).click()
  await expect.poll(scrollTop).toBe(0)
  await toBottom()
  await page.keyboard.press('0')
  await expect.poll(scrollTop).toBe(0)

  // 확대해 둔 데서 맞추기
  await page.getByRole('button', { name: '확대' }).click()
  await toBottom()
  await page.keyboard.press('0')
  await expect.poll(scrollTop).toBe(0)
})
