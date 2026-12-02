import { afterEach, expect, test, vi } from 'vitest'
import { loadFullInvite } from './preview'

const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

afterEach(() => vi.unstubAllGlobals())

test('미리보기를 읽으면 초대 화면 값을 준다', async () => {
  vi.stubGlobal('fetch', reply(200, { name: '우리집', online: 2, isFull: true }))
  expect(await loadFullInvite('n1')).toEqual({ kind: 'invite', preview: { name: '우리집', online: 2, isFull: true } })
})

test('정원 참과 닫힘이 겹치면 닫힘을 까닭으로 돌려주고 던지지 않는다(#406)', async () => {
  vi.stubGlobal('fetch', reply(403, { code: 'note_closed', message: '닫힌 노트예요' }))
  expect(await loadFullInvite('n1')).toEqual({ kind: 'blocked', reason: 'closed', detail: '닫힌 노트예요' })
})

test('그 밖의 실패는 정원 참으로 보고, 네트워크가 끊겨도 던지지 않는다', async () => {
  vi.stubGlobal('fetch', reply(500, {}))
  expect(await loadFullInvite('n1')).toEqual({ kind: 'invite', preview: { name: '노트', online: 0, isFull: true } })
  vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
  expect((await loadFullInvite('n1')).kind).not.toBe('blocked')
})
