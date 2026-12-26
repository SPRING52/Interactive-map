import { test, expect } from '@playwright/test'
test('private mode gates the map, loads the team and clears it on exit', async ({ page }, info) => {
  // No external login, real emails or database credentials. Only the browser contract is simulated.
  const touch = info.project.name === 'touch'
  const press = async (name: string) => {
    const button = page.getByTitle(name)
    if (touch) await button.tap()
    else await button.click()
  }
  let invited = false
  let google = false
  const profiles = [
    { id: 'first', nickname: 'Aurora', color: '#1274ee', avatar: 'star' },
    { id: 'second', nickname: 'Otso', color: '#149c78', avatar: 'trees' },
  ]
  await page.routeWebSocket('wss://helsinki-test.supabase.co/**', () => {})
  await page.route('https://helsinki-test.supabase.co/**', async (route) => {
    const req = route.request()
    if (req.url().includes('/auth/v1/settings')) return route.fulfill({ json: { external: { google } } })
    if (req.url().includes('/rest/v1/profiles')) {
      if (req.method() === 'PATCH') {
        expect(req.url()).toContain('id=eq.first')
        Object.assign(profiles[0], req.postDataJSON())
        return route.fulfill({ json: { id: 'first' } })
      }
      return route.fulfill({ json: invited ? profiles : [] })
    }
    if (req.url().includes('/auth/v1/logout')) return route.fulfill({ status: 204 })
    if (req.url().includes('/auth/v1/authorize')) return route.fulfill({ body: 'OAuth fixture' })
    return route.fulfill({ status: 403, json: { message: 'Blocked by test' } })
  })
  await page.goto('/')
  await expect(page.locator('.map')).toHaveCount(0)
  await page.getByText('Войти через Google').click()
  await expect(page.getByRole('status')).toContainText('Приватный вход ещё не настроен')
  google = true
  await page.getByText('Повторить').click()
  await page.waitForURL('https://helsinki-test.supabase.co/auth/v1/authorize**')
  expect(new URL(page.url()).searchParams.get('provider')).toBe('google')
  await page.goto('/')
  await page.evaluate(() =>
    localStorage.setItem(
      'sb-helsinki-test-auth-token',
      JSON.stringify({
        access_token: 'fixture',
        refresh_token: 'fixture',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'first' },
      }),
    ),
  )
  await page.reload()
  await expect(page.getByText(/Не удалось подтвердить доступ/)).toBeVisible()
  await expect(page.locator('.map')).toHaveCount(0)
  invited = true
  await page.reload()
  await press('Профиль')
  await expect(page.getByRole('dialog')).toContainText('Otso')
  await page.getByLabel('Никнейм').fill('Sisu')
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await press('Профиль')
  await expect(page.getByRole('dialog')).toContainText('Sisu')
  await page.getByText('Выйти', { exact: true }).click()
  await expect(page.getByText('Войти через Google')).toBeVisible()
  await expect(page.locator('.map')).toHaveCount(0)
  await expect(page.getByText('Sisu')).toHaveCount(0)
})
