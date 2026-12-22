// A household with one user, made with the admin CLI as docs/spec/auth.md
// section 3 makes them, and that user signed in on the sign-in screen.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

import { expect, type Page } from '@playwright/test'

import { serverEnv } from '../playwright.config.ts'

export function createHousehold(name: string) {
  const email = `e2e-${randomUUID()}@example.test`
  const out = execFileSync(
    'node',
    [
      '../server/src/cli.ts',
      'household',
      'create',
      '--name',
      name,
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

/** Signs a new household's user in and waits for Recipes. */
export async function signInNewHousehold(page: Page, name: string) {
  const { email, password } = createHousehold(name)
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Recipes' })).toBeVisible()
}
