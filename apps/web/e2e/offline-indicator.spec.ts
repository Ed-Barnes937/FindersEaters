// The offline indicator (#33): when the signal drops, the screen says so in an
// amber banner under its header, and on reconnect says "Back online" for a
// moment. Offline is Playwright's offline context, as in offline.spec.ts.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

import { expect, test, type Page } from '@playwright/test'

import { serverEnv } from '../playwright.config.ts'

/** A household made with the admin CLI, as docs/spec/auth.md section 3 makes them. */
function createHousehold() {
  const email = `e2e-${randomUUID()}@example.test`
  const out = execFileSync(
    'node',
    [
      '../server/src/cli.ts',
      'household',
      'create',
      '--name',
      'Offline household',
      '--email',
      email,
      '--user-name',
      'Ed',
    ],
    { env: { ...process.env, ...serverEnv }, encoding: 'utf8' },
  )
  const password = /password \(shown once\): (\S+)/.exec(out)?.[1]
  if (!password) throw new Error(`no password in CLI output:\n${out}`)
  return { email, password }
}

async function signIn(page: Page) {
  const { email, password } = createHousehold()
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible()
}

test('Recipes says it needs a connection while offline, then is back online', async ({
  page,
  context,
}) => {
  await signIn(page)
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
