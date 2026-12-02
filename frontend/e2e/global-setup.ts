import { chromium, type FullConfig } from '@playwright/test'

// 첫 시험이 콜드 스타트(브라우저 첫 기동·번들 첫 서빙·백엔드 첫 요청)를 떠안아 3초 한도를 넘지 않게, 시험 전에 한 번 치러 둔다(#421).
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects.find((p) => p.name === 'ipad')?.use.baseURL
  if (!baseURL) return
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ baseURL })
    await context.request.get('/auth/dev-login?kakao_id=9001&next=/api/me')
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
