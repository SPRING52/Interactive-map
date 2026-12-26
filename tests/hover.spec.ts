import { test, expect } from '@playwright/test'

test('forest and sea stay interactive throughout a pointer sweep or tap', async ({ page }, info) => {
  const touch = info.project.name === 'touch'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // Keep the map background constant so an external tile cannot change a frame.
  await page.context().route(/^https:\/\//, (route) => route.abort('internetdisconnected'))
  await page.goto('/')
  await page.waitForFunction(() => performance.getEntriesByName('region-ready').length > 0)
  const espoo = page.locator('.city-049')
  const helsinki = page.locator('.city-091')
  const e = (await espoo.boundingBox())!
  const h = (await helsinki.boundingBox())!
  const x = e.x + e.width / 2
  const y = e.y + e.height
  const scale = (h.x + h.width / 2 - x) / (24.968 - 24.66)
  // Local Mercator scale in latitude is about twice the longitude scale at 60° N.
  const forest = { x: x + (24.515 - 24.66) * scale, y: y - 2 * (60.29 - 60.224) * scale }
  const sea = { x: x + (24.93 - 24.66) * scale, y: y - 2 * (60.05 - 60.224) * scale }
  const heading = page.locator('.heading h1')
  if (touch) {
    await page.touchscreen.tap(forest.x, forest.y)
    await expect(heading).toHaveText('Espoo')
    await page.getByTitle('Назад').tap()
    await expect(espoo).toBeVisible()
    await page.touchscreen.tap(sea.x, sea.y)
  } else {
    const active = page.locator('.city.highlight')
    await page.mouse.move(forest.x, forest.y)
    await expect(active).toContainText('Espoo')
    const changes = await active.evaluateHandle((row) => {
      const mutations: string[] = []
      new MutationObserver(() => mutations.push(row.className)).observe(row, {
        attributes: true,
        attributeFilter: ['class'],
      })
      return mutations
    })
    // Exclude the sidebar and markers from the comparison. Only the borders
    // and fill of the map itself should change when moving to another city.
    const borders = () => page.screenshot({ clip: { x: 570, y: 365, width: 500, height: 300 } })
    const before = await borders()
    await page.mouse.move(x, y + 20, { steps: 48 })
    await page.mouse.move(forest.x, forest.y, { steps: 48 })
    await expect(active).toContainText('Espoo')
    expect(await changes.jsonValue()).toEqual([])
    expect((await borders()).equals(before)).toBe(true)
    await page.mouse.move(sea.x, sea.y)
    await expect(active).toContainText('Helsinki')
    expect((await borders()).equals(before)).toBe(false)
    await page.mouse.click(sea.x, sea.y)
  }
  await expect(heading).toHaveText('Helsinki')
  await expect(page.locator('.map')).toHaveAttribute('data-fitted', 'true')
})
