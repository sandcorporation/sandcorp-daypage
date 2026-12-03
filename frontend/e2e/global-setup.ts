import fs from 'node:fs'
import { chromium, type FullConfig } from '@playwright/test'
import { AUTH_DIR, AUTH_IDS } from './auth'

// 첫 시험이 콜드 스타트(브라우저 첫 기동·번들 첫 서빙·백엔드 첫 요청)를 떠안아 3초 한도를 넘지 않게, 시험 전에 한 번 치러 둔다(#421).
// 같은 때 시험이 쓰는 고정 사람마다 개발 로그인을 한 번 하고 그 쿠키를 적어 둔다(e2e/auth.ts, #437).
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects.find((p) => p.name === 'ipad')?.use.baseURL
  if (!baseURL) return
  fs.rmSync(AUTH_DIR, { recursive: true, force: true })
  fs.mkdirSync(AUTH_DIR, { recursive: true })
  const browser = await chromium.launch()
  try {
    await Promise.all(
      AUTH_IDS.map(async (kakaoId) => {
        const context = await browser.newContext({ baseURL })
        await context.request.get(`/auth/dev-login?kakao_id=${kakaoId}&next=/api/me`)
        const { cookies } = await context.storageState()
        fs.writeFileSync(`${AUTH_DIR}/${kakaoId}.json`, JSON.stringify({ baseURL, cookies }))
        await context.close()
      }),
    )
    const context = await browser.newContext({ baseURL })
    await context.request.get(`/auth/dev-login?kakao_id=9001&next=/api/me`)
    const csrf = (await context.cookies()).find((c) => c.name === 'csrftoken')?.value ?? ''
    const res = await context.request.post('/api/notes', { data: { name: 'e2e', memberLimit: 2 }, headers: { 'X-CSRFToken': csrf } })
    const { id } = (await res.json()) as { id: string }
    const page = await context.newPage()
    await page.goto(`/note/${id}`)
    await page.locator('.page-frame').waitFor()
  } finally {
    await browser.close()
  }
}
