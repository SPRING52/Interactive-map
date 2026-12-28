import { test, expect, type Locator } from '@playwright/test'
test('region, navigation, preview and settings', async ({ page }, info) => {
  const touch = info.project.name === 'touch'
  const offline = process.env.TEST_OFFLINE === '1'
  if (offline) await page.context().route(/^https:\/\//, (route) => route.abort('internetdisconnected'))
  const errors: string[] = []
  const sizes: Promise<number>[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (
      offline &&
      /ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED)/.test(msg.text()) &&
      msg.location().url.startsWith('https://')
    )
      return
    if (msg.type() === 'error') errors.push(msg.text())
  })
  page.on('requestfinished', (r) =>
    sizes.push(
      r
        .sizes()
        .then((s) => s.responseBodySize)
        .catch(() => 0),
    ),
  )
  const press = (l: Locator) => (touch ? l.tap() : l.click())
  const row = (name: string) => page.locator('.row').filter({ hasText: name }).first()
  const title = (name: string) => page.getByTitle(name).first()
  const heading = page.locator('h1').first()
  await page.goto('/')
  await page.waitForFunction(() => performance.getEntriesByName('region-ready').length > 0, null, {
    timeout: 30000,
  })
  const ready = await page.evaluate(() => performance.getEntriesByName('region-ready')[0].startTime)
  console.log(
    'Initial idle ms, response body bytes',
    Math.round(ready),
    (await Promise.all(sizes)).reduce((a, b) => a + b, 0),
  )
  await expect(page.locator('.city-pin')).toHaveCount(4)
  await expect(row('Kauniainen')).toHaveCount(1)
  await press(title('Скрыть панель'))
  await expect(page.locator('.panel')).toBeHidden()
  await press(title('Показать панель'))
  await expect(page.locator('.panel')).toBeVisible()
  await page.waitForTimeout(800)
  if (offline) await expect(page.locator('.problem')).toContainText('Подложка недоступна')
  else await expect(page.locator('.problem')).toHaveCount(0)
  await expect(page.locator('.credits a')).toHaveCount(3)
  await page.screenshot({ path: '.cache/' + info.project.name + '.png' })
  const marker = await page.locator('.city-049').boundingBox()
  const x = marker!.x + marker!.width / 2,
    y = marker!.y + marker!.height + 10
  if (touch) await page.touchscreen.tap(x, y)
  else {
    await page.mouse.move(x, y)
    await expect(row('Espoo')).toHaveClass(/highlight/)
    await page.mouse.click(x, y)
  }
  await expect(heading).toHaveText('Espoo')
  await press(title('Назад'))
  await press(row('Kauniainen'))
  await expect(heading).toHaveText('Kauniainen')
  await expect(page.locator('.rows')).toContainText('7 мест')
  const districts = page.locator('.rows .row').filter({ has: page.locator('.lucide-map-pin') })
  await expect(districts).toHaveText([/^Gallträsk/, /^Granibacken/, /^Kasavuori/, /^Keskusta/])
  await expect(row('Kauniaisten kirjasto')).toContainText('Kauniainen · Keskusta')
  await page.getByRole('searchbox').fill('galltrask')
  await press(row('Gallträsk'))
  await expect(heading).toHaveText('Gallträsk')
  await press(title('Назад'))
  await page.getByRole('searchbox').fill('001')
  await press(row('Keskusta'))
  await expect(heading).toHaveText('Keskusta')
  await press(title('Назад'))
  await expect(heading).toHaveText('Kauniainen')
  await press(title('Назад'))
  if (!touch) {
    await row('Espoo').hover()
    await expect(row('Espoo')).toHaveClass(/highlight/)
  }
  await press(title('Изменить наклон'))
  await expect(page.locator('.map')).toHaveAttribute('data-pitch', '47')
  await press(title('Вернуть север наверх'))
  await expect(page.locator('.map')).toHaveAttribute('data-pitch', '0')
  await page.evaluate(() => {
    const frames: number[] = []
    const start = performance.now()
    function step(time: number) {
      frames.push(time)
      if (time - start < 850) requestAnimationFrame(step)
      else document.body.dataset.frames = String(frames.length)
    }
    requestAnimationFrame(step)
  })
  await press(page.locator('.city-091'))
  await expect(heading).toHaveText('Helsinki')
  await page.waitForFunction(() => document.body.dataset.frames)
  console.log(
    'Animation frame callbacks in 850ms',
    await page.locator('body').getAttribute('data-frames'),
  )
  const frames = Number(await page.locator('.map').getAttribute('data-frames'))
  console.log('Map renders during zoom', frames)
  if (touch) expect(frames).toBe(0)
  else expect(frames).toBeGreaterThan(1)
  for (const name of ['Eteläinen', 'Vironniemi', 'Kluuvi', 'Keskustakirjasto Oodi']) {
    await press(row(name))
    await expect(heading).toHaveText(name)
  }
  await expect(page.locator('.primary')).toHaveAttribute('href', /60.17397,24.938158/)
  await expect(page.locator('article p')).toContainText('Центральная библиотека')
  if (offline) await expect(page.locator('figure')).toHaveCount(0)
  else
    await expect
      .poll(
        () =>
          page
            .locator('figure img')
            .evaluateAll((imgs) => (imgs[0] as HTMLImageElement)?.naturalWidth ?? 0),
        { timeout: 10000 },
      )
      .toBeGreaterThan(0)
  await page.waitForTimeout(1400)
  await page.screenshot({ path: '.cache/' + info.project.name + '-oodi.png' })
  await press(page.locator('.demo'))
  await expect(page.locator('.demo')).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(1400)
  const pin = await page.locator('.selected-pin').boundingBox()
  expect(pin!.x).toBeGreaterThan(touch ? 0 : 364)
  expect(pin!.y).toBeLessThan(touch ? 490 : 750)
  await page.screenshot({ path: '.cache/' + info.project.name + '-place.png' })
  await press(title('Назад'))
  await expect(heading).toHaveText('Kluuvi')
  await press(page.locator('.controls button').first())
  for (const name of ['Espoo', 'Vantaa', 'Helsinki']) {
    const target = row(name)
    if (touch) await press(target)
    else {
      await target.focus()
      await page.keyboard.press('Enter')
    }
    await expect(heading).toHaveText(name)
    await expect(page.locator('.rows .row').first()).toBeVisible()
    await press(title('Назад'))
  }
  await press(title('Категории'))
  await press(page.getByText('Пляжи', { exact: true }))
  await expect(page.locator('.rows .beach').first()).toBeVisible()
  await press(page.getByText('Все', { exact: true }))
  await press(title('Категории'))
  await page.getByRole('searchbox').fill('Ahertajantie 5')
  await expect(page.locator('.rows .row')).toHaveCount(2)
  if (touch) await press(title('Свернуть или развернуть'))
  await expect(page.locator('.map')).toHaveAttribute('data-pin-count', '2', { timeout: 15000 })
  await page.screenshot({ path: '.cache/' + info.project.name + '-cluster.png' })
  const view = page.viewportSize()!
  const px = (24.796156 - 24.49) / (25.26 - 24.49)
  const py = (60.405 - 60.178574) / (60.405 - 59.895)
  const scale = Math.min(
    (view.width - (touch ? 60 : 482)) / 0.77,
    (view.height - (touch ? 434 : 118)) / 1.025,
  )
  const cx = (view.width + (touch ? -12 : 310)) / 2 + (px - 0.5) * 0.77 * scale
  const cy = (view.height + (touch ? -290 : 26)) / 2 + (py - 0.5) * 1.025 * scale
  if (touch) await page.touchscreen.tap(cx, cy)
  else await page.mouse.click(cx, cy)
  await expect(page.getByRole('searchbox')).toHaveCount(0)
  await expect(page.locator('.rows .row')).toHaveCount(2)
  await press(title('Назад'))
  await page.getByRole('searchbox').fill('Grankulla bibliotek')
  await press(row('Kauniaisten kirjasto'))
  await expect(heading).toHaveText('Kauniaisten kirjasto')
  await expect(page.locator('nav')).toContainText('Keskusta')
  await press(title('Сменить тему'))
  await page.locator('select').selectOption('don')
  await expect(page.locator('.primary')).toContainText('Гайда')
  await page.locator('select').selectOption('uk')
  await expect(page.locator('.primary')).toContainText('Маршрут у Google Maps')
  await page.reload()
  await expect(heading).toHaveText('Оберіть місто')
  await expect(page.locator('main')).toHaveClass(touch ? '' : 'dark')
  await press(title('Джерела'))
  await expect(page.getByRole('dialog')).toContainText('City of Helsinki Service Map')
  await press(title('Закрити'))
  await page.getByRole('searchbox').fill('Sorlammen luontopolku')
  await press(row('Sorlammen luontopolku'))
  await expect(page.locator('.detail')).toContainText('відкриє весь район')
  await press(page.locator('.demo'))
  await expect(page.locator('.demo')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.map')).toHaveAttribute('data-fitted', 'true')
  await press(page.locator('.controls button').first())
  await press(page.locator('.primary'))
  await expect(page.locator('.selected-pin')).toBeVisible()
  expect(errors).toEqual([])
})
