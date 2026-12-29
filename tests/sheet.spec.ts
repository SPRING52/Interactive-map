import { test, expect } from '@playwright/test'

test('sheet follows the pointer, snaps, hides and returns without taking over list scroll', async ({
  page,
}, info) => {
  const touch = info.project.name === 'touch'
  const cdp = touch ? await page.context().newCDPSession(page) : null
  const panel = page.locator('#sidebar')
  const grip = panel.locator('.handle')
  const reveal = page.locator('.reveal')
  const top = async () => (await panel.boundingBox())!.y
  const settled = async () => expect(page.locator('main[data-sliding]')).toHaveCount(0)
  const begin = async (target = grip) => {
    const box = (await target.boundingBox())!
    const x = Math.round(box.x + box.width / 2)
    const y = Math.round(box.y + box.height / 2)
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    else {
      await page.mouse.move(x, y)
      await page.mouse.down()
    }
    return async (dy: number) => {
      if (cdp)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x, y: y + dy }],
        })
      else await page.mouse.move(x, y + dy)
    }
  }
  async function release(cancel = false) {
    if (cdp)
      await cdp.send('Input.dispatchTouchEvent', {
        type: cancel ? 'touchCancel' : 'touchEnd',
        touchPoints: [],
      })
    else await page.mouse.up()
    await settled()
  }

  async function drag(dy: number, target = grip) {
    const move = await begin(target)
    await move(dy)
  }
  await page.goto('/')
  await expect(page.locator('.cities .city')).toHaveCount(4)
  if (!touch) {
    await expect(grip).toBeHidden()
    await page.setViewportSize({ width: 390, height: 844 })
  }
  const middle = await top()
  const up = await begin()
  await up(-48)
  await expect.poll(top).toBeCloseTo(middle - 48, 0)
  await up(-130)
  await expect.poll(top).toBeCloseTo(middle - 130, 0)
  await release()
  const full = await top()
  expect(full).toBeLessThan(middle - 180)
  await drag(100)
  await release()
  expect(await top()).toBeCloseTo(middle, 0)
  await drag(110)
  await release()
  await expect(panel).toBeHidden()
  await expect(reveal).toBeInViewport()
  await expect(page.locator('.credits button')).toBeInViewport()
  await drag(-125, reveal)
  await release()
  expect(await top()).toBeCloseTo(middle, 0)
  if (touch) {
    await grip.tap()
  } else {
    await grip.focus()
    await page.keyboard.press('Enter')
  }
  await expect.poll(top).toBeCloseTo(full, 0)
  await drag(590)
  await release()
  await expect(panel).toBeHidden()
  if (touch) {
    await reveal.tap()
  } else await reveal.click()
  await expect(panel).toBeVisible()
  expect(await top()).toBeCloseTo(middle, 0)
  await expect(page.locator('.cities')).toBeVisible()
  await page.getByTitle('Список мест').click()
  if (touch) {
    const rows = panel.locator('.rows')
    const scroll = await begin(rows)
    for (let i = 1; i <= 8; i++) {
      await page.waitForTimeout(30)
      await scroll(-24 * i)
    }
    await release()
    await expect.poll(() => rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await drag(105, panel.locator('h1'))
    await release(true)
    expect(await top()).toBeCloseTo(full, 0)
  }
  await drag(90)
  await expect(page.locator('main[data-sliding]')).toHaveCount(1)
  await page.setViewportSize({ width: 844, height: 390 })
  await settled()
  await release()
  await expect(grip).toBeHidden()
  await expect(panel).toBeVisible()
  expect((await panel.boundingBox())!.width).toBeLessThan(400)
})
