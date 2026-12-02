import { expect, test, type Page } from '@playwright/test'
import * as encoding from 'lib0/encoding'
import * as syncProtocol from 'y-protocols/sync'
import * as Y from 'yjs'
import { nextFrames, openNote, savedStrokes } from './helpers'

// #170 새 페이지 시각: 키보드로 고르는 동안은 저장하지 않고, Enter로만 바꾼다

test('#170 화살표로 옮기는 동안 PATCH가 없고, Enter로 저장하면 초점이 단추로 돌아온다', async ({ page }) => {
  await openNote(page)
  const patches: (string | null)[] = []
  page.on('request', (r) => {
    if (r.method() === 'PATCH') patches.push(r.postData())
  })
  const trigger = page.getByRole('button', { name: /^새 페이지 \d/ })
  await expect(trigger).toHaveText('새 페이지 00:00')
  await trigger.press('Enter')
  const select = page.getByRole('combobox', { name: '새 페이지 시각' })
  await select.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(select).toHaveValue('2')
  expect(patches).toEqual([])

  await page.keyboard.press('Enter')
  await expect(trigger).toHaveText('새 페이지 02:00')
  await expect(trigger).toBeFocused()
  // #203 저장은 live 영역(Toast) 하나만 알린다. 새 장의 openedAt은 오늘 00:00이라 시각에 따라 보관 문구가 붙는다
  await expect(page.getByRole('status').filter({ hasText: '바꿨어요' })).toHaveText([/^(새 페이지가 열리는 시각을|새 페이지가 열렸어요\. 새 페이지 시각을) 02:00으로 바꿨어요/])
  await expect(page.getByRole('dialog', { name: '새 페이지 시각' })).toBeHidden()
  expect(patches).toEqual(['{"sealHour":2}'])

  // 새로 받아도(서버 저장) 그대로다. 화면 새로고침은 시험 시간 한도를 넘어 API로 읽는다
  const noteId = new URL(page.url()).pathname.split('/')[2]
  const saved = await page.context().request.get(`/api/notes/${noteId}`)
  expect(await saved.json()).toMatchObject({ sealHour: 2 })
})

/** 지금부터 live 영역에 새로 나가는 글을 차례대로 모은다(낭독기가 듣는 순서) */
function listen(page: Page) {
  return page.evaluate(() => {
    const said: string[] = []
    Object.assign(window, { said })
    const regions = () => document.querySelectorAll('[role="status"], [aria-live]')
    const last = new Map<Element, string>()
    regions().forEach((el) => last.set(el, el.textContent ?? ''))
    new MutationObserver(() => {
      for (const el of regions()) {
        const text = el.textContent ?? ''
        if (text && text !== last.get(el)) said.push(text)
        last.set(el, text)
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  })
}
const said = (page: Page) => page.evaluate(() => (window as unknown as { said: string[] }).said)

/** 다음에 여는 웹소켓이 서버의 문서(sync step 2)를 받을 때까지 */
async function nextSync(page: Page) {
  const ws = await page.waitForEvent('websocket', (w) => w.url().includes('/ws/notes/'))
  await ws.waitForEvent('framereceived', ({ payload }) => typeof payload !== 'string' && payload[0] === 0 && payload[1] === 1)
}

// #208 바로 보관하면 함께 있던 사람에게 새 장이 열렸다고 알리고, 바꾼 주인에게도 새 장이 열렸다는 알림 하나만 간다(#425)
// #212 장이 바뀌는 동안 연결 알약은 그대로라, 낭독기에 나가는 글은 그것 하나다. 빈 장은 기록에 남지 않는다고 말한다
test('#208 바로 보관: 함께 있던 사람과 주인이 새 페이지 알림 하나씩 받는다', async ({ page, browser, baseURL }) => {
  const hour = (new Date().getUTCHours() + 9) % 24
  test.skip(hour === 0, 'KST 0시대에는 지난 봉인 시각을 고를 수 없다')
  await openNote(page)
  const guestContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } })
  await guestContext.request.get('/auth/dev-login?kakao_id=9002&next=/api/me')
  const guest = await guestContext.newPage()
  await guest.goto(page.url())
  await expect(guest.getByText(/^참여 2 /)).toBeVisible()
  await expect(guest.getByRole('button', { name: '실시간 연결됨 · 자동 저장' })).toBeAttached()

  await expect(page.getByRole('button', { name: '실시간 연결됨 · 자동 저장' })).toBeAttached()

  await page.getByRole('button', { name: /^새 페이지 \d/ }).press('Enter')
  const select = page.getByRole('combobox', { name: '새 페이지 시각' })
  await select.selectOption(String(hour))
  await listen(page)
  await listen(guest)
  const synced = Promise.all([nextSync(page), nextSync(guest)])
  await select.press('Enter')
  await synced
  await nextFrames(page)
  await nextFrames(guest)

  await expect.poll(() => said(guest)).toEqual(['새 페이지가 열렸어요. 만든 사람이 새 페이지 시각을 바꿨어요'])
  expect(await said(page)).toEqual([expect.stringMatching(/^새 페이지가 열렸어요\. 새 페이지 시각을 \d\d:00으로 바꿨어요\. 빈 페이지라 기록에는 남지 않아요$/)])
  for (const screen of [page, guest]) await expect(screen.getByRole('button', { name: '실시간 연결됨 · 자동 저장' })).toBeAttached()
  await expect(guest.getByRole('link', { name: '기록', exact: true })).toBeVisible()
  await guestContext.close()
})

// #280 선택 도구로 획을 끄는 중(놓기 전)에 장이 넘어가면 그 옮기기는 어느 장에도 남지 않는다
test('#280 획을 끌던 중에 장이 넘어가면 저장되지 않았다고 알리고 단추는 그 장의 기록을 연다', async ({ page }) => {
  const hour = (new Date().getUTCHours() + 9) % 24
  test.skip(hour === 0, 'KST 0시대에는 지난 봉인 시각을 고를 수 없다')
  const saved = await openNote(page)
  const box = (await page.locator('.page-frame').boundingBox())!
  await page.mouse.move(box.x + 60, box.y + 60)
  await page.mouse.down()
  await page.mouse.move(box.x + 200, box.y + 60, { steps: 4 })
  await page.mouse.up()
  await savedStrokes(page, saved, 1)
  await page.getByRole('button', { name: /^선택·이동/ }).click()
  await page.mouse.move(box.x + 130, box.y + 60)
  await page.mouse.down()
  await page.mouse.move(box.x + 130, box.y + 160, { steps: 4 })

  // 만든 사람의 다른 창에서 바꾼 것처럼 API로 바꾼다
  const noteId = new URL(page.url()).pathname.split('/')[2]
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
  await page.context().request.patch(`/api/notes/${noteId}`, { data: { sealHour: hour }, headers: { 'X-CSRFToken': csrf, Referer: page.url() } })
  await expect(page.locator('.toast')).toHaveText(/새 페이지로 넘어가는 순간 쓴 것 중 지난 페이지에 들어가지 않은 것이 있어요/)
  await page.mouse.up()
  await page.getByRole('button', { name: '지난 페이지 보기' }).click()
  await expect(page).toHaveURL(new RegExp(`/note/${noteId}/history/\\d{4}-\\d{2}-\\d{2}`))
})

/** 레이어 둘을 두고 위 줄(레이어 2) 손잡이를 누른 채, 만든 사람의 다른 창에서 새 페이지 시각을 지금으로 바꾼다 */
async function holdLayerAcrossRoll(page: Page, dragBeforeRoll: boolean) {
  const hour = (new Date().getUTCHours() + 9) % 24
  test.skip(hour === 0, 'KST 0시대에는 지난 봉인 시각을 고를 수 없다')
  await openNote(page)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.getByRole('button', { name: '레이어', exact: true }).click()
  await page.getByRole('button', { name: '+ 새 레이어' }).click()
  const names = page.locator('.layer-row .layer-name')
  await expect(names).toHaveText(['레이어 2', '레이어 1'])
  const grip = (await page.getByRole('button', { name: '레이어 2 순서 바꾸기' }).boundingBox())!
  const below = (await page.locator('.layer-row').nth(1).boundingBox())!
  const x = grip.x + grip.width / 2
  const target = below.y + below.height - 4
  await page.mouse.move(x, grip.y + grip.height / 2)
  await page.mouse.down()
  if (dragBeforeRoll) await page.mouse.move(x, target, { steps: 4 })

  const noteId = new URL(page.url()).pathname.split('/')[2]
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
  await page.context().request.patch(`/api/notes/${noteId}`, { data: { sealHour: hour }, headers: { 'X-CSRFToken': csrf, Referer: page.url() } })
  await expect(names).toHaveText(['레이어 1'])
  return { names, errors, x, target }
}

// #288 레이어 순서를 손잡이로 끄는 중에 장이 넘어가면 그 순서는 어느 장에도 남지 않고 저장 안 됨으로 센다
test('#288 레이어 순서를 끌던 중에 장이 넘어가면 저장되지 않았다고 알리고 늦게 놓아도 새 장에 쓰지 않는다', async ({ page }) => {
  const { names, errors } = await holdLayerAcrossRoll(page, true)
  await expect(page.locator('.toast')).toHaveText(/새 페이지로 넘어가는 순간 쓴 것 중 지난 페이지에 들어가지 않은 것이 있어요/)
  await page.mouse.up()
  await expect(names).toHaveText(['레이어 1'])
  await expect(page.locator('.layer-row.dragging, .layer-row.drop-above, .layer-row.drop-below')).toHaveCount(0)
  expect(errors).toEqual([])
})

// #288 손잡이만 누른 채(놓을 자리 없음) 장이 넘어가면 셀 것은 없고, 그 뒤에 끌어 놓아도 옛 순서를 새 장에 쓰지 않는다
test('#288 손잡이를 누른 채 장이 넘어간 뒤 끌어 놓아도 새 장의 레이어는 그대로다', async ({ page }) => {
  const { names, errors, x, target } = await holdLayerAcrossRoll(page, false)
  await expect(page.locator('.toast')).toHaveText(/새 페이지가 열렸어요/)
  await expect(page.locator('.layer-row.dragging')).toHaveCount(0)
  await page.mouse.move(x, target + 40, { steps: 4 })
  await page.mouse.up()
  await expect(names).toHaveText(['레이어 1'])
  await expect(page.locator('.toast')).not.toHaveText(/지난 페이지에 들어가지 않은 것이 있어요/)
  expect(errors).toEqual([])
})

// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

/** 올린 사진(src) 셋을 장 문서에 붙이는 yjs 갱신(서버와 화면 둘 다에 보낸다) */
function photosUpdate(srcs: string[]): Buffer {
  const doc = new Y.Doc()
  doc.transact(() => {
    srcs.forEach((src, i) => {
      const m = new Y.Map<unknown>()
      for (const [k, v] of Object.entries({ x: 40 + i * 30, y: 40, width: 80, height: 60, src, author: '나', createdAt: i + 1, order: i })) m.set(k, v)
      doc.getMap('photos').set(`photo${i}`, m)
    })
  })
  const message = encoding.createEncoder()
  encoding.writeVarUint(message, 0) // MESSAGE_SYNC
  syncProtocol.writeUpdate(message, Y.encodeStateAsUpdate(doc))
  return Buffer.from(encoding.toUint8Array(message))
}

// #295 사진 순서 바꾸기 한 번은 보이는 사진들의 순서를 다시 매기지만, 장이 바뀐 뒤 서버에 닿아 버려져도 1개로 센다(레이어 순서와 같다).
// 봉인 직후·화면이 바뀌기 전에 놓은 것을 흉내 내려고 그동안 오가는 것을 붙잡아 두었다가 봉인 뒤에 보낸다.
test('#295 봉인 직후 서버에 닿은 사진 순서 바꾸기 한 번은 저장되지 않은 1개로 센다', async ({ page }) => {
  const hour = (new Date().getUTCHours() + 9) % 24
  test.skip(hour === 0, 'KST 0시대에는 지난 봉인 시각을 고를 수 없다')
  await page.route('**/api/client-config', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...((await res.json()) as object), photos: true } })
  })
  let hold = false
  const up: (string | Buffer)[] = []
  const down: (string | Buffer)[] = []
  let release = () => {}
  let seed: (srcs: string[]) => Promise<void> = async () => {}
  await page.routeWebSocket(/\/ws\/notes\//, (ws) => {
    const server = ws.connectToServer()
    // 서버는 이 연결로 받은 sync step1에 받은 차례대로 답한다(consumers._answer). 화면이 연결하며 보낸 step1의 답이
    // 시드를 보낸 뒤에 올 수 있어(부하), 몇 번째 답이 시드의 것인지 센다(#323).
    let asked = 0
    let answered = 0
    let committed: { at: number; resolve: () => void } | undefined
    // 화면이 서버의 step1에 보낸 답(step2)도 서버에는 편집이다. 시드의 step1을 그 뒤에 보내야 그 답이 이것까지 덮는다.
    let replied = () => {}
    const clientReplied = new Promise<void>((resolve) => (replied = resolve))
    const isSync = (m: string | Buffer, type: number) => typeof m !== 'string' && m[0] === 0 && m[1] === type
    const toServer = (m: string | Buffer) => {
      if (isSync(m, 0)) asked++
      server.send(m)
      if (isSync(m, 1)) replied()
    }
    ws.onMessage((m) => (hold ? up.push(m) : toServer(m)))
    server.onMessage((m) => {
      if (isSync(m, 1) && ++answered === committed?.at) return void committed.resolve()
      if (hold) down.push(m)
      else ws.send(m)
    })
    // 시드가 앞 장에 저장되기를 기다린다: 기다리지 않으면 순서 바꾸기와 한 저장 묶음이 되어 봉인 전에 받은 것으로 앞 장에 든다
    seed = async (srcs) => {
      await clientReplied
      const update = photosUpdate(srcs)
      server.send(update)
      ws.send(update)
      const step1 = encoding.createEncoder()
      encoding.writeVarUint(step1, 0) // MESSAGE_SYNC
      syncProtocol.writeSyncStep1(step1, new Y.Doc())
      const done = new Promise<void>((resolve) => (committed = { at: asked + 1, resolve })).then(() => void (committed = undefined))
      toServer(Buffer.from(encoding.toUint8Array(step1)))
      return done
    }
    release = () => {
      hold = false
      for (const m of up.splice(0)) toServer(m)
      for (const m of down.splice(0)) ws.send(m)
    }
  })
  await openNote(page)
  const noteId = new URL(page.url()).pathname.split('/')[2]
  const csrf = (await page.context().cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
  const headers = { 'X-CSRFToken': csrf, Referer: page.url() }
  const uploads = Promise.all(
    [0, 1, 2].map(async () => {
      const res = await page.context().request.post(`/api/notes/${noteId}/photos`, { data: PNG, headers: { ...headers, 'Content-Type': 'image/png' } })
      expect(res.ok()).toBe(true)
      return ((await res.json()) as { id: string }).id
    }),
  )
  // 시험 한도(3초) 안에 들도록 올리기·시드 저장(주기 저장을 기다린다)을 기다리는 동안 사진 판을 연다
  await page.getByRole('button', { name: '사진', exact: true }).click()
  const seeded = seed(await uploads)
  const names = page.locator('.photo-panel .layer-name')
  await expect(names).toHaveText(['사진 3', '사진 2', '사진 1'])
  await seeded

  hold = true
  // 맨 아래(사진 1)를 한 칸 위로: 사진 1·2의 순서가 함께 바뀐다
  await page.getByRole('button', { name: '사진 1 순서 바꾸기' }).press('Alt+ArrowUp')
  await expect(names).toHaveText(['사진 3', '사진 1', '사진 2'])
  await page.context().request.patch(`/api/notes/${noteId}`, { data: { sealHour: hour }, headers })
  release()
  await expect(page.locator('.toast')).toHaveText(/새 페이지로 넘어가는 순간 쓴 것 중 지난 페이지에 들어가지 않은 것이 있어요/)
})
