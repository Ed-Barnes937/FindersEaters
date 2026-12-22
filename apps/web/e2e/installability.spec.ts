// The production build is installable (#33): Chromium's own installability
// check, the one behind its install prompt and the DevTools Application panel,
// finds nothing missing once the service worker controls the page, and every
// icon the page head and the manifest name is served as the type it claims.
import { extname } from 'node:path'

import { expect, test } from '@playwright/test'

const TYPES: Record<string, string> = { '.png': 'image/png', '.ico': 'image/vnd.microsoft.icon' }

test('Chromium finds no installability errors once the service worker controls the page', async ({
  playwright,
  baseURL,
}) => {
  // The check needs full Chromium (new headless) with a profile: the headless
  // shell answers an empty list for any page, and an incognito context, as
  // Playwright's usual one is, always fails it.
  const context = await playwright.chromium.launchPersistentContext('', {
    channel: 'chromium',
    baseURL,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  try {
    const page = context.pages()[0] ?? (await context.newPage())
    await page.goto('/')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

    const cdp = await context.newCDPSession(page)
    const { url, errors } = await cdp.send('Page.getAppManifest')
    expect(url).toBe(`${baseURL}/manifest.webmanifest`)
    expect(errors).toEqual([])
    // The app id is only computed for a manifest Chromium has fully checked.
    expect(await cdp.send('Page.getAppId')).toEqual({ appId: `${baseURL}/`, recommendedId: '/' })
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
    expect(installabilityErrors).toEqual([])
  } finally {
    await context.close()
  }
})

test('every icon in the head and the manifest is served as the type it declares', async ({
  page,
  request,
}) => {
  await page.goto('/')
  const head = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) =>
      links.map((l) => ({ src: l.getAttribute('href')!, type: l.getAttribute('type') })),
    )
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    icons: { src: string; type: string }[]
  }
  const icons = [...head, ...manifest.icons]
  expect(icons.map((i) => i.src)).toContain('/icons/apple-touch-icon-180.png')

  for (const icon of icons) {
    const res = await request.get(icon.src)
    expect(res.status(), icon.src).toBe(200)
    // The ICO and apple-touch-icon links carry no type.
    expect(res.headers()['content-type'], icon.src).toBe(icon.type ?? TYPES[extname(icon.src)])
  }
})
