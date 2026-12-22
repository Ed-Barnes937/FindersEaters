// The web design foundation (#79): the two typefaces come from the app itself,
// the service worker keeps them for offline use, and the browser chrome takes its
// colours from the tokens.
import { expect, test } from '@playwright/test'

test('the typefaces are served by the app, never a font CDN', async ({ page, baseURL }) => {
  const foreign: string[] = []
  page.on('request', (req) => {
    if (new URL(req.url()).origin !== new URL(baseURL!).origin) foreign.push(req.url())
  })

  await page.goto('/')
  // The start page renders a screen once the session check has answered.
  await expect(page.getByRole('heading', { level: 1, name: 'Finders Eaters' })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)

  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
  )
  expect(loaded).toContain('Atkinson Hyperlegible Next')
  expect(loaded).toContain('Newsreader')
  expect(foreign).toEqual([])
})

test('the service worker precaches the typefaces', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)

  const cachedFonts = await page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) urls.push(req.url)
    }
    return urls.filter((u) => u.includes('.woff2')).map((u) => new URL(u).pathname)
  })
  expect(cachedFonts.filter((u) => u.includes('atkinson-hyperlegible-next')).length).toBe(2)
  expect(cachedFonts.filter((u) => u.includes('newsreader')).length).toBe(2)
})

test('the theme colour follows the scheme, from the background token', async ({ page }) => {
  await page.goto('/')

  const meta = page.locator('meta[name="theme-color"]')
  await expect(meta).toHaveCount(2)
  await expect(meta.and(page.locator('[media="(prefers-color-scheme: light)"]'))).toHaveAttribute(
    'content',
    '#F6F3EE',
  )
  await expect(meta.and(page.locator('[media="(prefers-color-scheme: dark)"]'))).toHaveAttribute(
    'content',
    '#161513',
  )
})
