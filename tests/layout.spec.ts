import { test, expect } from '@playwright/test'

test('keyboard, pointer and touch navigation fit the active city in both themes and three locales', async ({
  page,
}, info) => {
  const touch = info.project.name === 'touch'
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page).toHaveTitle('To Go')
  await page.waitForFunction(() => performance.getEntriesByName('region-ready').length > 0)
  const map = page.locator('.map')
  for (const [width, height] of touch
    ? [
        [320, 700],
        [844, 390],
      ]
    : [
        [1440, 900],
        [620, 820],
      ]) {
    await page.setViewportSize({ width, height })
    await expect(page.locator('.credits .version')).toBeInViewport()
    expect(
      await page.locator('.credits').evaluate((el) => el.getBoundingClientRect().left),
    ).toBeGreaterThanOrEqual(0)
    if (height > 630) {
      await expect(page.locator('.top .brand')).toHaveText('To Go')
      await expect(page.locator('.top .brand img')).toHaveJSProperty('complete', true)
      expect(
        await page.locator('.top .brand img').evaluate((img: HTMLImageElement) => img.naturalWidth),
      ).toBeGreaterThan(0)
    }
    for (const lang of ['ru', 'uk', 'don']) {
      await page.locator('select').selectOption(lang)
      for (const name of ['Helsinki', 'Vantaa', 'Espoo', 'Kauniainen']) {
        const row = page.locator('.row').filter({ hasText: name }).first()
        if (touch) await row.tap()
        else if (lang === 'uk') await row.click()
        else {
          await row.focus()
          await page.keyboard.press('Enter')
        }
        await expect(page.locator('.heading h1')).toHaveText(name)
        await expect(map).toHaveAttribute('data-fitted', 'true')
        expect(await page.locator('.panel').evaluate((p) => p.scrollWidth <= p.clientWidth + 1)).toBe(
          true,
        )
        if (name !== 'Espoo') await page.locator('.controls button').first().click()
      }
    }
    await page.locator('.settings button').last().click()
    await page.getByRole('searchbox').fill('Sohlberg')
    await page.locator('.rows .row').first().click()
    await expect(page.locator('.heading h1')).toContainText('Sohlberg')
    expect(await page.locator('.panel').evaluate((p) => p.scrollWidth <= p.clientWidth + 1)).toBe(true)
    await page.screenshot({ path: '.cache/long-' + width + '.png' })
    await page.locator('.controls button').first().click()
  }
})
