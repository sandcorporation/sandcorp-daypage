import { describe, expect, test } from 'vitest'
import { ApiError } from '../api/client'
import { refreshStop } from './refreshStop'

describe('장 교체 뒤 다시 읽기가 멈추는 화면(#404)', () => {
  test.each([
    [404, 'not_found', 'notFound'],
    [401, undefined, 'unauthorized'],
    [403, 'not_member', 'left'],
    [403, 'kicked', 'kicked'],
    [403, 'note_closed', 'closed'],
    [403, 'suspended', 'suspended'],
  ])('%i %s → %s', (status, code, want) => {
    expect(refreshStop(new ApiError(status, code, 'x'))).toBe(want)
  })

  test('까닭 없는 403·서버 오류·네트워크 오류는 멈추지 않고 다시 시도한다', () => {
    expect(refreshStop(new ApiError(403, undefined, 'x'))).toBeNull()
    expect(refreshStop(new ApiError(500, undefined, 'x'))).toBeNull()
    expect(refreshStop(new TypeError('Failed to fetch'))).toBeNull()
  })
})
