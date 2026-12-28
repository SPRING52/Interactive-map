import { test, expect, type Page } from '@playwright/test'
import type { Mark } from '../src/marks'
import { PGlite } from '@electric-sql/pglite'
import { setupMap, applyWalks } from './localDb'

async function setSession(page: Page, id: string) {
  await page.evaluate(
    (id) =>
      localStorage.setItem(
        'sb-helsinki-test-auth-token',
        JSON.stringify({
          access_token: 'fixture-' + id,
          refresh_token: 'fixture',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
          user: { id },
        }),
      ),
    id,
  )
  await page.reload()
}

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
    if (req.url().includes('/rest/v1/team_places')) return route.fulfill({ json: [] })
    if (req.url().includes('/rest/v1/place_marks')) return route.fulfill({ json: [] })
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
  await expect(page).toHaveTitle('To Go')
  await expect(page.locator('.gate .brand')).toHaveText('To Go')
  await expect(page.locator('.gate .version')).toHaveText(/^v\d+\.\d+(?:\.\d+)?$/)
  await expect(page.locator('.map')).toHaveCount(0)
  await page.getByText('Войти через Google').click()
  await expect(page.locator('.gate').getByRole('status')).toContainText('Приватный вход ещё не настроен')
  google = true
  await page.getByText('Повторить').click()
  await page.waitForURL('https://helsinki-test.supabase.co/auth/v1/authorize**')
  expect(new URL(page.url()).searchParams.get('provider')).toBe('google')
  await page.goto('/')
  await setSession(page, 'first')
  await expect(page.getByText(/Не удалось подтвердить доступ/)).toBeVisible()
  await expect(page.locator('.map')).toHaveCount(0)
  invited = true
  await page.getByText('Повторить').click()
  await expect(page.locator('.top .brand span')).toBeVisible()
  await expect(page.locator('.team-progress')).toBeVisible()
  const viewport = page.viewportSize()!
  const credits = page.locator('.credits')
  for (const [width, height] of [
    [393, 695],
    [320, 700],
    [695, 393],
    [viewport.width, viewport.height],
  ]) {
    await page.setViewportSize({ width, height })
    await press('Скрыть панель')
    await expect(page.locator('#sidebar')).toBeHidden()
    await expect(credits).toBeInViewport({ ratio: 1 })
    const box = (await credits.boundingBox())!
    expect(box.y + box.height).toBeCloseTo(height, 0)
    const controls = (await page.locator('.controls').boundingBox())!
    expect(controls.y + controls.height).toBeLessThanOrEqual(box.y)
    if (touch && width === 393) await page.screenshot({ path: '.cache/credits-hidden.png' })
    await press('Показать панель')
    await expect(page.locator('#sidebar')).toBeVisible()
    const restored = (await credits.boundingBox())!
    expect(restored.y + restored.height).toBeCloseTo(height, 0)
    const action = (await page.locator('#sidebar .primary').boundingBox())!
    if (width <= 760) expect(action.y + action.height).toBeLessThanOrEqual(restored.y)
    await expect(page.locator('.credits button')).toBeInViewport({ ratio: 1 })
    if (width === 695) {
      for (const city of await page.locator('.cities .city').all())
        await expect(city).toBeInViewport({ ratio: 0.99 })
    }
  }
  if (touch) await page.setViewportSize({ width: 320, height: 700 })
  expect(
    await page.locator('.top').evaluate((top) => {
      const logo = top.querySelector('.brand')!.getBoundingClientRect()
      const settings = top.querySelector('.settings')!.getBoundingClientRect()
      return logo.right < settings.left && settings.right <= innerWidth
    }),
  ).toBe(true)
  await press('Профиль')
  await expect(page.getByRole('dialog')).toContainText('Otso')
  expect(
    await page.locator('.team').evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth),
  ).toBe(true)
  await page.getByLabel('Никнейм').fill('Sisu')
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await press('Профиль')
  await expect(page.getByRole('dialog')).toContainText('Sisu')
  await page.getByText('Выйти', { exact: true }).click()
  await expect(page.getByText('Войти через Google')).toBeVisible()
  await expect(page.locator('.map')).toHaveCount(0)
  await expect(page.getByText('Sisu')).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('Войти через Google')).toBeVisible()
  await expect(page.locator('.map')).toHaveCount(0)
})

test('a late join and profile edits sync across sessions, revoked access closes the map', async ({
  page,
  browser,
  baseURL,
}, info) => {
  const touch = info.project.name === 'touch'
  const friend = await browser.newPage({
    baseURL,
    hasTouch: !touch,
    isMobile: !touch,
    viewport: touch ? { width: 1366, height: 800 } : { width: 390, height: 844 },
  })
  const first = { id: 'first', nickname: 'Aurora', color: '#1274ee', avatar: 'star' }
  const second = { id: 'second', nickname: 'Otso', color: '#149c78', avatar: 'trees' }
  const profiles = [first]
  let revoked = false
  const listeners = new Map<Page, (event: 'INSERT' | 'UPDATE') => void>()
  const markListeners = new Map<Page, (event: 'INSERT' | 'UPDATE') => void>()
  const placeListeners = new Map<Page, (event: 'INSERT' | 'UPDATE') => void>()
  const shared = {
    id: -1,
    name: 'Test Bike',
    lon: 24.711,
    lat: 60.215,
    owner: 'second',
    kind: 'park',
    revision: 1,
    archived: false,
  }
  let added = false
  const records: Mark[] = []
  let rejectNext = true
  async function connect(client: Page, profile: typeof first) {
    // Simulate the Phoenix v2 wire protocol, leaving the SDK subscription and handlers in place.
    await client.routeWebSocket('wss://helsinki-test.supabase.co/**', (ws) => {
      ws.onMessage((raw) => {
        const [join, ref, topic, event, payload] = JSON.parse(String(raw))
        const send = (name: string, value: unknown, reply: string | null = null) =>
          ws.send(JSON.stringify([join, reply, topic, name, value]))
        if (event === 'phx_join') {
          const filters = payload.config.postgres_changes.map(
            (filter: { event: string }, index: number) => ({ ...filter, id: index + 1 }),
          )
          send('phx_reply', { status: 'ok', response: { postgres_changes: filters } }, ref)
          const table = filters[0].table
          if (table === 'walk_updates') return
          const subscribers =
            table === 'profiles' ? listeners : table === 'team_places' ? placeListeners : markListeners
          subscribers.set(client, (type) => {
            const ids = filters
              .filter((f: { event: string }) => f.event === type)
              .map((f: { id: number }) => f.id)
            send('postgres_changes', {
              ids,
              data: { type, schema: 'public', table, columns: [], record: {} },
            })
          })
        } else if (event === 'heartbeat' || event === 'phx_leave') {
          if (event === 'phx_leave')
            (topic.endsWith('team-marks')
              ? markListeners
              : topic.endsWith('team-places')
                ? placeListeners
                : listeners
            ).delete(client)
          send('phx_reply', { status: 'ok', response: {} }, ref)
        }
      })
    })
    await client.route('https://helsinki-test.supabase.co/**', async (route) => {
      const request = route.request()
      if (request.url().includes('/rest/v1/team_places'))
        return route.fulfill({ json: added ? [shared] : [] })
      if (request.url().includes('/rest/v1/place_marks')) {
        if (request.method() === 'GET')
          return route.fulfill({ json: revoked && profile === first ? [] : records })
        const body = request.postDataJSON()
        expect(body).not.toHaveProperty('user_id')
        if (rejectNext) {
          rejectNext = false
          return route.fulfill({ status: 409, json: { message: 'conflict' } })
        }
        let row = records.find((r) => r.user_id === profile.id)
        const insert = request.method() === 'POST'
        if (insert) {
          expect(body.place_id).toBe(51342)
          expect(row).toBeUndefined()
          row = {
            user_id: profile.id,
            place_id: 51342,
            visited: false,
            wanted: false,
            favorite: false,
            revision: 0,
          }
          records.push(row)
        } else {
          const params = new URL(request.url()).searchParams
          expect(params.get('user_id')).toBe('eq.' + profile.id)
          expect(params.get('place_id')).toBe('eq.51342')
          expect(params.get('revision')).toBe('eq.' + row!.revision)
        }
        Object.assign(row!, body, { revision: row!.revision + 1 })
        await route.fulfill({ json: row })
        for (const notify of markListeners.values()) notify(insert ? 'INSERT' : 'UPDATE')
        return
      }
      if (!request.url().includes('/rest/v1/profiles')) return route.fulfill({ status: 403 })
      if (revoked && profile === first) return route.fulfill({ json: [] })
      if (request.method() === 'PATCH') {
        expect(request.url()).toContain('id=eq.' + profile.id)
        Object.assign(profile, request.postDataJSON())
        await route.fulfill({ json: { id: profile.id } })
        for (const notify of listeners.values()) notify('UPDATE')
        return
      }
      return route.fulfill({ json: profiles })
    })
    await client.goto('/')
    await setSession(client, profile.id)
    await expect.poll(() => listeners.has(client)).toBe(true)
    await expect.poll(() => markListeners.has(client)).toBe(true)
    const button = client.getByTitle('Профиль')
    if (client === page ? touch : !touch) await button.tap()
    else await button.click()
    await expect(client.locator('.member').filter({ hasText: 'Вы' })).toContainText(profile.nickname)
  }
  try {
    await connect(page, first)
    await expect(page.locator('.solo')).toBeVisible()
    await page.getByLabel('Никнейм').fill('Unsaved')
    profiles.push(second)
    listeners.get(page)!('INSERT')
    await expect(page.locator('.member')).toHaveCount(2)
    await expect(page.locator('.solo')).toHaveCount(0)
    await connect(friend, second)
    await friend.getByLabel('Никнейм').fill('Sisu')
    const save = friend.getByRole('button', { name: 'Сохранить' })
    if (touch) await save.click()
    else await save.tap()
    await expect(page.locator('.member').last()).toContainText('Sisu')
    await expect(page.getByLabel('Никнейм')).toHaveValue('Unsaved')
    await page.getByTitle('Закрыть').first().click()
    async function press(client: Page, name: string) {
      const el = client.getByRole('button', { name, exact: true })
      if (client === page ? touch : !touch) await el.tap()
      else await el.click()
    }
    async function openOodi(client: Page) {
      await client.getByRole('searchbox').fill('Oodi')
      await client.locator('.rows .row').filter({ hasText: 'Keskustakirjasto Oodi' }).first().click()
    }
    const state = (client: Page, name: string) =>
      expect(client.locator('.selected-pin')).toHaveAttribute('data-visit', name)
    await openOodi(page)
    await openOodi(friend)
    await state(page, 'nobody')
    await press(page, 'Отметить визит')
    await expect(page.getByRole('alert')).toContainText('Сохранение не подтверждено')
    await press(page, 'Повторить')
    await state(page, 'mine')
    await state(friend, 'friend')
    await press(friend, 'Отметить визит')
    await state(page, 'both')
    await state(friend, 'both')
    await page.screenshot({ path: '.cache/marks-' + info.project.name + '.png' })
    await press(page, 'Любимые')
    await expect(friend.getByRole('button', { name: 'Любимые' })).toContainText('Aurora')
    await press(friend, 'Хотим посетить')
    await expect(page.getByRole('button', { name: 'Хотим посетить' })).toContainText('Sisu')
    await press(page, 'Отменить мой визит')
    await state(page, 'friend')
    await state(friend, 'mine')
    await page.reload()
    await expect(page.locator('.team-progress')).toContainText('1/196')
    await page.getByTitle('Категории').click()
    const filter = page.getByLabel('Визиты и списки', { exact: true })
    await filter.selectOption('wanted')
    await expect(page.locator('.rows .row')).toHaveCount(1)
    await filter.selectOption('favorite')
    await expect(page.locator('.rows .row')).toContainText('Keskustakirjasto Oodi')
    await filter.selectOption('friend')
    await expect(page.locator('.map')).toHaveAttribute('data-pin-count', '1', { timeout: 15000 })
    await press(friend, 'Отменить мой визит')
    await expect(page.locator('.rows .row')).toHaveCount(0)
    await filter.selectOption('')
    await expect(page.locator('.team-progress')).toContainText('0/196')
    added = true
    placeListeners.get(page)!('INSERT')
    await expect(page.locator('.team-progress')).toContainText('0/197')
    shared.archived = true
    shared.revision++
    placeListeners.get(page)!('UPDATE')
    await expect(page.locator('.team-progress')).toContainText('0/196')
    await page.locator('.language select').selectOption('don')
    revoked = true
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await expect(page.locator('.gate').getByRole('status')).toContainText(
      'Не вдалося підтвердити доступ',
    )
    await expect(page.locator('.map, .member')).toHaveCount(0)
    await expect(friend.locator('.map')).toBeVisible()
  } finally {
    await friend.close()
  }
})

test('switching accounts discards private state before revalidation and an idle map rechecks access', async ({
  page,
}) => {
  await page.clock.install()
  await page.routeWebSocket('wss://helsinki-test.supabase.co/**', () => {})
  const profiles = [
    { id: 'first', nickname: 'Aurora', color: '#1274ee', avatar: 'star' },
    { id: 'second', nickname: 'Otso', color: '#149c78', avatar: 'trees' },
  ]
  let blocked = false
  let revoked = false
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('https://helsinki-test.supabase.co/**', async (route) => {
    if (route.request().url().includes('/rest/v1/team_places')) return route.fulfill({ json: [] })
    if (route.request().url().includes('/rest/v1/place_marks')) return route.fulfill({ json: [] })
    if (!route.request().url().includes('/rest/v1/profiles')) return route.fulfill({ status: 403 })
    if (blocked) await pending
    return route.fulfill({ json: revoked ? [] : profiles })
  })
  await page.goto('/')
  await setSession(page, 'first')
  await page.getByTitle('Профиль').click()
  await page.getByLabel('Никнейм').fill('Private draft')
  blocked = true
  try {
    // Same event as a sign-in from another tab using the shared Auth storage.
    await page.evaluate(() => {
      const key = 'sb-helsinki-test-auth-token'
      const session = JSON.parse(localStorage.getItem(key)!)
      session.user.id = 'second'
      session.access_token = 'fixture-second'
      localStorage.setItem(key, JSON.stringify(session))
      const channel = new BroadcastChannel(key)
      channel.postMessage({ event: 'SIGNED_IN', session })
      channel.close()
    })
    await expect(page.locator('.gate').getByRole('status')).toContainText('Проверяем доступ')
    await expect(page.locator('.map, .member, .team')).toHaveCount(0)
  } finally {
    blocked = false
    release()
  }
  await page.getByTitle('Профиль').click()
  await expect(page.getByLabel('Никнейм')).toHaveValue('Otso')
  revoked = true
  await page.clock.fastForward(61000)
  await expect(page.locator('.gate').getByRole('status')).toContainText('Не удалось подтвердить доступ')
  await expect(page.locator('.map, .member, .team')).toHaveCount(0)
})

test('team place preview, search, GPS, edit, archive and restore', async ({ page }, info) => {
  const touch = info.project.name === 'touch'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.context().grantPermissions(['geolocation'])
  await page.context().setGeolocation({ longitude: 24.711, latitude: 60.215 })
  const press = async (name: string) => {
    const b = page.getByRole('button', { name, exact: true })
    if (touch) await b.tap()
    else await b.click()
  }
  let saved: Record<string, unknown> | undefined
  let owner = 'first'
  await page.routeWebSocket('wss://helsinki-test.supabase.co/**', () => {})
  await page.route('https://helsinki-test.supabase.co/**', async (route) => {
    const req = route.request()
    if (req.url().includes('/rest/v1/profiles'))
      return route.fulfill({
        json: [
          { id: 'first', nickname: 'A', color: '#abcdef', avatar: 'star' },
          { id: 'second', nickname: 'B', color: '#111111', avatar: 'bike' },
        ],
      })
    if (req.url().includes('/rest/v1/place_marks')) return route.fulfill({ json: [] })
    if (!req.url().includes('/rest/v1/team_places')) return route.fulfill({ status: 403 })
    if (req.method() === 'GET') return route.fulfill({ json: saved ? [{ ...saved, owner }] : [] })
    const body = req.postDataJSON()
    expect(body).not.toHaveProperty('owner')
    if (req.method() === 'POST') {
      expect(saved).toBeUndefined()
      saved = { ...body, id: -1, owner: 'first', revision: 1, archived: false }
    } else {
      expect(req.url()).toContain('revision=eq.' + saved!.revision)
      saved = { ...saved, ...body, revision: Number(saved!.revision) + 1 }
    }
    await route.fulfill({ json: saved })
  })
  await page.goto('/')
  await setSession(page, 'first')
  await press('Добавить место')
  const dialog = page.locator('.editor')
  await dialog.getByRole('searchbox').fill('Mannerheimvägen 30')
  await press('Mannerheimintie 30 · Helsinki')
  await expect(page.locator('.pick-bar')).toContainText('Helsinki')
  const bar = (await page.locator('.pick-bar').boundingBox())!
  expect(bar.y + bar.height).toBeLessThanOrEqual((await page.locator('.credits').boundingBox())!.y)
  await press('Отмена')
  await dialog.getByRole('searchbox').fill('Oodi')
  await press('Keskustakirjasto Oodi')
  await expect(page.locator('.pick-bar')).toContainText('Kluuvi')
  await press('Выбрать точку')
  await expect(dialog.getByRole('checkbox')).toBeVisible()
  await press('Моя позиция')
  await expect(page.locator('.pick-bar')).toContainText('Kauniainen · Granibacken')
  expect(saved).toBeUndefined()
  await press('Выбрать точку')
  await press('На карте')
  const view = page.viewportSize()!
  const x = view.width / 2 + 45,
    y = view.height / 2 - 55
  if (touch) await page.touchscreen.tap(x, y)
  else await page.mouse.click(x, y)
  await press('Выбрать точку')
  await dialog.getByLabel('Название места').fill('Test Park')
  await dialog.locator('select').selectOption('custom')
  await dialog.getByLabel('Название категории').fill('Ride')
  await dialog.getByTitle('Велосипед').click()
  if (await dialog.getByRole('checkbox').count()) await dialog.getByRole('checkbox').check()
  await page.screenshot({ path: '.cache/editor-' + info.project.name + '.png' })
  await press('Сохранить')
  await expect(page.locator('.heading h1')).toHaveText('Test Park')
  expect(saved?.lon).toBeGreaterThan(24.711)
  expect(saved?.symbol).toBe('bike')
  await expect(page.locator('nav')).toContainText('Kauniainen')
  await press('Изменить место')
  await dialog.getByLabel('Название места').fill('Ride Stop')
  if (await dialog.getByRole('checkbox').count()) await dialog.getByRole('checkbox').check()
  await press('Сохранить')
  await expect(page.locator('.heading h1')).toHaveText('Ride Stop')
  await page.reload()
  await expect(page.locator('.team-progress')).toContainText('/197')
  await page.getByRole('searchbox').fill('Ride Stop')
  await page.locator('.row').first().click()
  await press('Изменить место')
  await press('В архив')
  await press('В архив')
  await expect(page.locator('.team-progress')).toContainText('/196')
  await press('Добавить место')
  await dialog.locator('summary').click()
  await press('Вернуть · Ride Stop')
  await expect(page.locator('.heading h1')).toHaveText('Ride Stop')
  owner = 'second'
  await page.reload()
  await expect(page.locator('.team-progress')).toContainText('/197')
  await page.getByRole('searchbox').fill('Ride Stop')
  await page.locator('.row').first().click()
  await expect(page.locator('.heading h1')).toHaveText('Ride Stop')
  await expect(page.locator('.edit-place')).toHaveCount(0)
})

test('team photos require sharing, survive reload and only the author can delete', async ({
  page,
}, info) => {
  const touch = info.project.name === 'touch'
  const profiles = [
    { id: 'first', nickname: 'Aurora', color: '#1274ee', avatar: 'star' },
    { id: 'second', nickname: 'Otso', color: '#149c78', avatar: 'trees' },
  ]
  const objects = new Map<string, Buffer>()
  let fail = true
  await page.routeWebSocket('wss://helsinki-test.supabase.co/**', () => {})
  await page.route('https://helsinki-test.supabase.co/**', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname === '/rest/v1/profiles') return route.fulfill({ json: profiles })
    if (url.pathname.startsWith('/rest/v1/')) return route.fulfill({ json: [] })
    if (!url.pathname.startsWith('/storage/v1/object/')) return route.fulfill({ status: 403, json: {} })
    const owner = req.headers().authorization?.split('fixture-')[1]
    expect(['first', 'second']).toContain(owner)
    if (url.pathname.endsWith('/list/team-photos')) {
      const { prefix, search } = req.postDataJSON()
      const json = [...objects.keys()]
        .filter((k) => k.startsWith(prefix + '/') && (!search || k.endsWith(search)))
        .map((k) => ({ name: k.split('/').pop(), created_at: '2026-12-28T12:00:00Z' }))
      return route.fulfill({ json })
    }
    const path = url.pathname.split('/team-photos/')[1]
    if (req.method() === 'GET') {
      const body = objects.get(path)
      return body
        ? route.fulfill({ body, contentType: 'image/jpeg' })
        : route.fulfill({ status: 404, json: {} })
    }
    if (req.method() === 'DELETE') {
      const { prefixes } = req.postDataJSON() as { prefixes: string[] }
      const removed = prefixes.filter((key) => key.startsWith(owner + '/') && objects.delete(key))
      return route.fulfill({ json: removed.map((name) => ({ name })) })
    }
    expect(req.method()).toBe('POST')
    expect(path).toMatch(/^first\/places\/51342\/(thumb|full)\/[a-f0-9-]{36}\.jpg$/)
    expect(owner).toBe('first')
    if (fail && path.includes('/full/')) {
      fail = false
      return route.fulfill({ status: 403, json: { message: 'failure fixture' } })
    }
    const form = await new Response(new Uint8Array(req.postDataBuffer()!), {
      headers: { 'Content-Type': req.headers()['content-type'] },
    }).formData()
    const blob = form.get('') as File
    expect(blob.type).toBe('image/jpeg')
    const bytes = Buffer.from(await blob.arrayBuffer())
    expect(bytes.includes('GPS-test-marker')).toBe(false)
    expect(bytes[0]).toBe(255)
    objects.set(path, bytes)
    return route.fulfill({ json: { Key: 'team-photos/' + path, Id: 'test' } })
  })
  const gallery = page.locator('.gallery')
  async function press(name: string) {
    const button = page.getByRole('button', { name, exact: true })
    if (touch) await button.tap()
    else await button.click()
  }
  async function open(id: string) {
    await setSession(page, id)
    await page.getByRole('searchbox').fill('Oodi')
    await page.locator('.rows .row').filter({ hasText: 'Keskustakirjasto Oodi' }).first().click()
    await press('Фото команды')
    await expect(gallery).toBeVisible()
  }
  if (touch) await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/')
  await open('first')
  await expect(gallery).toContainText('Здесь ещё нет')
  const input = gallery.locator('input')
  await input.setInputFiles({ name: 'invalid.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('bad') })
  await expect(gallery.getByRole('alert')).toContainText('JPEG')
  const jpeg = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 2048
    canvas.height = 1024
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#2667ee'
    ctx.fillRect(0, 0, 2048, 1024)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  const raw = Buffer.from(jpeg, 'base64')
  const marker = Buffer.from('Exif\0\0GPS-test-marker')
  const buffer = Buffer.concat([
    raw.subarray(0, 2),
    Buffer.from([255, 225, 0, marker.length + 2]),
    marker,
    raw.subarray(2),
  ])
  await input.setInputFiles({ name: 'private-name.jpg', mimeType: 'image/jpeg', buffer })
  const width = (selector: string) =>
    gallery.locator(selector).evaluate((img: HTMLImageElement) => img.naturalWidth)
  await expect.poll(() => width('.photo-view img')).toBe(1600)
  expect(await gallery.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  await page.screenshot({ path: '.cache/v03-gallery-' + info.project.name + '.png' })
  expect(objects.size).toBe(0)
  await press('Поделиться')
  await expect(gallery.getByRole('alert')).toContainText('Не удалось отправить')
  expect(objects.size).toBe(0)
  await press('Повторить')
  await expect.poll(() => width('.photo-tile img')).toBe(320)
  expect(objects.size).toBe(2)
  await expect(gallery.locator('.photo-tile')).toHaveCount(1)
  await press('Закрыть')
  await open('second')
  await expect(gallery.locator('.photo-tile')).toContainText('Aurora')
  await gallery.locator('.photo-tile button').click()
  await expect.poll(() => width('.photo-view img')).toBe(1600)
  await expect(gallery.getByText('Удалить фото')).toHaveCount(0)
  expect(await gallery.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  await press('Закрыть')
  await open('first')
  await gallery.locator('.photo-tile button').click()
  await press('Удалить фото')
  await press('Отмена')
  expect(objects.size).toBe(2)
  await press('Удалить фото')
  await press('Удалить фото')
  await expect(gallery).toContainText('Здесь ещё нет')
  expect(objects.size).toBe(0)
  await press('Закрыть')
  for (const lang of ['uk', 'don']) {
    await page.locator('.language select').selectOption(lang)
    await press('Фото команди')
    await expect(gallery).toContainText('Тут ще немає')
    await press('Закрити')
  }
})

test('shared walk, late confirmation, diary and statistics with two sessions and PostgreSQL', async ({
  page,
  browser,
  baseURL,
}, info) => {
  const db = new PGlite()
  const touch = info.project.name === 'touch'
  const other = await browser.newPage({
    baseURL,
    hasTouch: !touch,
    isMobile: !touch,
    viewport: touch ? { width: 1280, height: 800 } : { width: 390, height: 844 },
  })
  const id = (n: number) => '22222222-2222-4222-8222-22222222222' + n
  const senders = new Map<Page, () => void>()
  const failures: string[] = []
  const press = async (client: Page, selector: string) => {
    const el = client.locator(selector)
    if (client === page ? touch : !touch) await el.tap()
    else await el.click()
  }
  const dialog = (client: Page) => client.locator('.walk-dialog')
  async function connect(client: Page, n: number) {
    client.on('pageerror', (e) => failures.push(e.message))
    await client.routeWebSocket('wss://helsinki-test.supabase.co/**', (ws) => {
      ws.onMessage((raw) => {
        const [join, ref, topic, event, payload] = JSON.parse(String(raw))
        const send = (name: string, value: unknown, reply: string | null = null) =>
          ws.send(JSON.stringify([join, reply, topic, name, value]))
        if (event === 'phx_join') {
          const filters = payload.config.postgres_changes.map((f: object, i: number) => ({
            ...f,
            id: i + 1,
          }))
          send('phx_reply', { status: 'ok', response: { postgres_changes: filters } }, ref)
          if (filters[0]?.table === 'walk_updates')
            senders.set(client, () =>
              send('postgres_changes', {
                ids: [1],
                data: {
                  type: 'UPDATE',
                  schema: 'public',
                  table: 'walk_updates',
                  columns: [],
                  record: { id: 1 },
                },
              }),
            )
        } else if (event === 'heartbeat' || event === 'phx_leave')
          send('phx_reply', { status: 'ok', response: {} }, ref)
      })
    })
    await client.route('https://helsinki-test.supabase.co/**', async (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      const cmd = req.method() === 'POST' ? req.postDataJSON() : null
      const api = path.endsWith('/rpc/walk_api')
      const mark = path.endsWith('/place_marks') && req.method() === 'POST'
      if (!['/rest/v1/profiles', '/rest/v1/place_marks', '/rest/v1/team_places'].includes(path) && !api)
        return route.fulfill({ status: 403, json: {} })
      try {
        const data = await db.transaction(async (tx) => {
          await tx.exec("set local role authenticated;set local request.jwt.claim.sub='" + id(n) + "'")
          if (api)
            return (
              await tx.query<{ result: unknown }>('select public.walk_api($1::jsonb) as result', [
                JSON.stringify(cmd.cmd),
              ])
            ).rows[0].result
          if (mark)
            return (
              await tx.query(
                'insert into public.place_marks(place_id,visited) values($1,true) returning *',
                [cmd.place_id],
              )
            ).rows[0]
          return (await tx.query('select * from public.' + path.split('/').pop())).rows
        })
        await route.fulfill({ json: data })
        if (mark || (api && cmd.cmd.op !== 'read')) senders.forEach((send) => send())
      } catch (e) {
        failures.push(String(e))
        await route.fulfill({ status: 409, json: { message: 'conflict' } })
      }
    })
    await client.goto('/')
    await setSession(client, id(n))
    await expect(client.locator('.start-walk')).toBeEnabled()
  }
  try {
    await setupMap(db)
    await db.exec(`insert into private.invites(slot,email) values(1,'first@example.test'),(2,'second@example.test');
      insert into auth.users values('${id(1)}','first@example.test','{"provider":"google"}',now()),('${id(2)}','second@example.test','{"provider":"google"}',now());
      insert into auth.identities select id,'google',jsonb_build_object('email',email,'email_verified',true) from auth.users;`)
    await applyWalks(db)
    if (touch) await page.setViewportSize({ width: 320, height: 700 })
    await connect(page, 1)
    await connect(other, 2)
    await page.screenshot({ path: '.cache/walk-home-' + info.project.name + '.png' })
    await press(page, '.start-walk')
    await press(page, '.walk-dialog footer button:first-child')
    await expect(page.locator('.walk-live')).toHaveCount(0)
    await press(page, '.start-walk')
    await press(page, '.walk-dialog .walk-accent')
    await expect(other.locator('.walk-live time')).toBeVisible()
    await page.reload()
    await expect(page.locator('.walk-live')).toContainText('Прогулка в процессе')
    await page.getByRole('searchbox').fill('Oodi')
    await page.locator('.rows .row').filter({ hasText: 'Keskustakirjasto Oodi' }).first().click()
    await press(page, '.mark-buttons button:first-child')
    await expect(other.locator('.walk-toast')).toContainText('Oodi')
    await press(page, '.repeat-visit')
    await expect(page.locator('.repeat-visit')).toContainText('1')
    await expect(other.locator('.walk-bell b')).toHaveText('2')
    await press(other, '.walk-toast button:last-child')
    await press(other, '.walk-toggle')
    await other.screenshot({ path: '.cache/walk-live-' + info.project.name + '.png' })
    await press(other, '.walk-expanded .walk-accent')
    await press(other, '.walk-dialog footer button:first-child')
    await expect(other.locator('.walk-live')).toBeVisible()
    await press(other, '.walk-toggle')
    await press(other, '.walk-expanded .walk-accent')
    await press(other, '.walk-dialog footer .walk-accent')
    await expect(dialog(other)).toContainText('Итоги прогулки')
    await expect(page.locator('.walk-live')).toHaveCount(0)
    await press(other, '.walk-dialog header button:last-child')
    await expect(page.locator('.walk-toast')).toContainText('Итоги прогулки')
    await press(page, '.walk-toast button:last-child')
    await other.reload()
    await press(other, '.walk-bell')
    await expect(other.locator('.walk-notice')).toHaveCount(2)
    await press(other, '.walk-dialog .walk-subtle')
    await expect(other.locator('.walk-bell b')).toHaveCount(0)
    await press(other, '.walk-notice:last-child .walk-accent')
    await expect(dialog(other)).toContainText('Вы подтвердили визит')
    await expect(other.locator('.walk-notice .walk-accent')).toHaveText('Подтвердить повторный визит')
    await press(other, '.walk-notice .walk-accent')
    await expect(other.locator('.walk-notice .walk-accent')).toHaveCount(0)
    await press(other, '.walk-dialog header button:last-child')
    await press(page, '.account')
    await press(page, '.walk-links button:first-child')
    await press(page, '.walk-card')
    await press(page, '.walk-dialog .walk-accent')
    await dialog(page).locator('input').first().fill('Oodi & Esplanadi')
    await dialog(page).locator('textarea').fill('Зайти ещё раз')
    await press(page, '.walk-dialog form button')
    await expect(dialog(page)).toContainText('Зайти ещё раз')
    await press(page, '.walk-dialog header button:first-child')
    await press(page, '.walk-tabs button:last-child')
    await expect(page.locator('.walk-calendar [data-walk=true]')).toHaveCount(1)
    await page.screenshot({ path: '.cache/walk-diary-' + info.project.name + '.png' })
    await press(page, '.walk-calendar [data-walk=true]')
    await expect(page.locator('.walk-card')).toContainText('Oodi & Esplanadi')
    await press(other, '.account')
    await press(other, '.walk-links button:first-child')
    await expect(other.locator('.walk-card')).toContainText('Oodi & Esplanadi')
    await press(page, '.walk-dialog header button:last-child')
    await press(page, '.account')
    await press(page, '.walk-links button:last-child')
    await expect(page.locator('.walk-metrics dd').last()).toHaveText('2')
    await press(page, '.walk-tabs button:last-child')
    await expect(page.locator('.walk-table tbody tr')).toHaveCount(1)
    expect(await page.locator('.walk-table').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    )
    expect(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    await page.screenshot({ path: '.cache/walk-stats-' + info.project.name + '.png' })
    await press(page, '.walk-dialog header button:last-child')
    for (const lang of ['uk', 'don']) {
      await page.locator('.language select').selectOption(lang)
      await press(page, '.walk-bell')
      await expect(dialog(page)).toContainText('Сповіщення')
      await press(page, '.walk-dialog header button:last-child')
    }
    expect(failures).toEqual([])
  } finally {
    await other.close()
    await db.close()
  }
})
