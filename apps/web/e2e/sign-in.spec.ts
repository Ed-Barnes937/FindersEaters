// The admin creates a household with the CLI, and its user signs in over the
// production server's HTTP API and on the sign-in screen (docs/spec/auth.md
// sections 3 to 6).
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

import { expect, test } from '@playwright/test'

import { serverEnv } from '../playwright.config.ts'

function adminCli(...args: string[]): string {
  return execFileSync('node', ['../server/src/cli.ts', ...args], {
    env: { ...process.env, ...serverEnv },
    encoding: 'utf8',
  })
}

function createHousehold(name: string) {
  const email = `e2e-${randomUUID()}@example.test`
  const out = adminCli('household', 'create', '--name', name, '--email', email, '--user-name', 'Ed')
  const password = /password \(shown once\): (\S+)/.exec(out)?.[1]
  if (!password) throw new Error(`no password in CLI output:\n${out}`)
  return { email, password }
}

test('a CLI-created user signs in and the API knows their household', async ({ request }) => {
  const { email, password } = createHousehold('E2E household')

  const signIn = await request.post('/api/auth/sign-in/email', {
    data: { email, password },
    headers: { origin: serverEnv.BETTER_AUTH_URL },
  })
  expect(signIn.status()).toBe(200)

  const me = await request.get('/trpc/account.me')
  expect(me.status()).toBe(200)
  expect(await me.json()).toMatchObject({
    result: { data: { user: { email, name: 'Ed' }, household: { name: 'E2E household' } } },
  })
})

test('a wrong password gets no session', async ({ request }) => {
  const { email } = createHousehold('E2E wrong password')

  const signIn = await request.post('/api/auth/sign-in/email', {
    data: { email, password: 'not-the-right-password' },
    headers: { origin: serverEnv.BETTER_AUTH_URL },
  })
  expect(signIn.status()).toBe(401)

  expect((await request.get('/trpc/account.me')).status()).toBe(401)
})

test('a CLI-created user signs in on the screen and sees the empty library', async ({ page }) => {
  const { email, password } = createHousehold('E2E screen sign-in')

  await page.goto('/recipes')
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Frecipes$/)
  await expect(page.getByRole('heading', { name: 'Finders Eaters' })).toBeVisible()

  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page).toHaveURL(/\/recipes$/)
  await expect(page.getByRole('navigation')).toBeVisible()

  // A new household has no recipes: the empty library offers the three ways in.
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'No recipes yet' })).toBeVisible()
  await expect(page.getByRole('main').getByRole('button')).toHaveText([
    'Paste a link',
    'Share from your phone',
    'Type one in',
  ])
  await expect(page.getByRole('textbox')).toHaveCount(0)

  // Signed in, the sign-in screen sends this device back to Recipes.
  await page.goto('/sign-in')
  await expect(page).toHaveURL(/\/recipes$/)
})

test('a wrong password says so on the sign-in screen', async ({ page }) => {
  const { email } = createHousehold('E2E screen wrong password')

  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('not-the-right-password')
  await page.getByRole('button', { name: 'Sign in' }).click()

  await expect(page.getByRole('alert')).toHaveText(
    "That email and password don't match. Try again.",
  )
  await expect(page).toHaveURL(/\/sign-in$/)
})
