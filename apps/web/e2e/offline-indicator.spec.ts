// The offline indicator (#33): when the signal drops, the screen says so in an
// amber banner under its header, and on reconnect says "Back online" for a
// moment. Offline is Playwright's offline context, as in offline.spec.ts.
import { expect, test } from '@playwright/test'

import { signInNewHousehold } from './household.ts'

test('Recipes says it needs a connection while offline, then is back online', async ({
  page,
  context,
}) => {
  await signInNewHousehold(page, 'Offline household')
  const status = page.getByRole('status')
  await expect(status).toHaveText('')

  await context.setOffline(true)
  await expect(status).toHaveText("You're offline. Recipes need a connection.")

  await context.setOffline(false)
  await expect(status).toHaveText('Back online')
  await expect(status).toHaveText('')
})

test('sign-in says signing in needs a connection while offline', async ({ page, context }) => {
  await page.goto('/sign-in')
  await expect(page.getByRole('heading', { level: 1, name: 'Finders Eaters' })).toBeVisible()
  const status = page.getByRole('status')
  await expect(status).toHaveText('')

  await context.setOffline(true)
  await expect(status).toHaveText("You're offline. Signing in needs a connection.")

  await context.setOffline(false)
  await expect(status).toHaveText('Back online')
  await expect(status).toHaveText('')
})

test('the sign-in form stays put while the banner comes and goes', async ({ page, context }) => {
  await page.goto('/sign-in')
  const heading = page.getByRole('heading', { level: 1, name: 'Finders Eaters' })
  await expect(heading).toBeVisible()
  const online = await heading.boundingBox()

  const status = page.getByRole('status')
  await context.setOffline(true)
  await expect(status).not.toHaveText('')
  expect(await heading.boundingBox()).toEqual(online)

  await context.setOffline(false)
  await expect(status).toHaveText('Back online')
  expect(await heading.boundingBox()).toEqual(online)
  await expect(status).toHaveText('')
  expect(await heading.boundingBox()).toEqual(online)
})

test('the banner icon is the small size, beside the first line of a wrapped message', async ({
  page,
  context,
}) => {
  await page.goto('/sign-in')
  await expect(page.getByRole('heading', { level: 1, name: 'Finders Eaters' })).toBeVisible()
  await context.setOffline(true)
  const banner = page.getByRole('status').locator('p')
  await expect(banner).toBeVisible()

  const icon = await banner.locator('svg').boundingBox()
  const text = await banner.locator('span').boundingBox()
  // The prototypes' banners: a 20 px icon, top-aligned with the text.
  expect(icon).toMatchObject({ width: 20, height: 20 })
  expect(text!.height).toBeGreaterThan(icon!.height * 1.5)
  expect(icon!.y).toBe(text!.y)
})

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })

  test('the banner appears without fading in', async ({ page, context }) => {
    await page.goto('/sign-in')
    await expect(page.getByRole('heading', { level: 1, name: 'Finders Eaters' })).toBeVisible()
    await context.setOffline(true)
    const banner = page.getByRole('status').getByText("You're offline", { exact: false })
    await expect(banner).toBeVisible()
    const duration = await banner.evaluate(
      (el) => getComputedStyle(el.parentElement as Element).animationDuration,
    )
    expect(duration).toBe('0s')
  })
})
