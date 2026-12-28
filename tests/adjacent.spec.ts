import { test, expect, type Locator } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Areas } from '../src/model'

const areas: Areas = JSON.parse(readFileSync('public/data/areas.json', 'utf8'))
const north = (latitude: number) => (Math.asinh(Math.tan((latitude * Math.PI) / 180)) * 180) / Math.PI

test('switches territories directly on the map and returns through the new parents', async ({
  page,
}, info) => {
  const touch = info.project.name === 'touch'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route(/^https:\/\//, (r) => r.abort('internetdisconnected'))
  await page.goto('/')
  await page.waitForFunction(() => performance.getEntriesByName('region-ready').length > 0)
  const press = (l: Locator) => (touch ? l.tap() : l.click())
  const row = (name: string) => page.locator('.row').filter({ hasText: name }).first()
  const heading = page.locator('.heading h1')
  const back = () => press(page.getByTitle('Назад'))
  const map = page.locator('.map')
  // Project independent, known points using the fitted official bounds at zero tilt.
  async function pick(id: string, lon: number, lat: number, expected: string) {
    const area = areas.features.find((f) => f.properties.id === id)!
    await expect(heading).toHaveText(area.properties.name)
    await expect(map).toHaveAttribute('aria-busy', 'false')
    await expect(map).toHaveAttribute('data-fitted', 'true')
    const panel = (await page.locator('.panel').boundingBox())!
    const { width, height } = page.viewportSize()!
    const left = touch ? 24 : panel.x + panel.width + 32,
      right = width - (touch ? 36 : 86)
    const top = 72,
      bottom = touch ? panel.y - 34 : height - 46
    const [w, s, e, n] = area.bbox!
    const scale = Math.min((right - left) / (e - w), (bottom - top) / (north(n) - north(s)))
    const x = (left + right) / 2 + (lon - (w + e) / 2) * scale
    const y = (top + bottom) / 2 + ((north(n) + north(s)) / 2 - north(lat)) * scale
    if (touch) await page.touchscreen.tap(x, y)
    else await page.mouse.click(x, y)
    await expect(heading).toHaveText(expected)
  }
  const label = page.locator('.city-235')
  await expect(label).toHaveText('Kauniainen')

  await page.screenshot({ path: '.cache/espoo-' + info.project.name + '.png' })
  await press(label)
  await expect(heading).toHaveText('Kauniainen')
  await expect(map).toHaveAttribute('data-pin-count', '7')
  await expect(page.locator('nav')).not.toContainText('Espoo')
  await back()
  await press(row('Espoo'))
  await expect(map).toHaveAttribute('data-pin-count', '55')
  await pick('0-049', 24.895, 60.148, 'Helsinki')
  await press(row('Eteläinen'))
  await pick('1-0911000000', 24.949, 60.185, 'Keskinen')
  await back()
  await expect(heading).toHaveText('Helsinki')
  await press(row('Eteläinen'))
  await press(row('Vironniemi'))
  await pick('2-0911101000', 24.9309, 60.172, 'Kampinmalmi')
  await back()
  await expect(heading).toHaveText('Eteläinen')
  await press(row('Vironniemi'))
  await press(row('Kluuvi'))
  await pick('3-0911101020', 24.9309, 60.172, 'Etu-Töölö')
  await expect(page.locator('nav')).toContainText('Kampinmalmi')
  await back()
  await expect(heading).toHaveText('Kampinmalmi')
  await press(page.locator('nav').getByText('Helsinki'))
  await back()
  await expect(heading).toHaveText('Выберите город')
})
