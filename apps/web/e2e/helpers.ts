// Shared steps for the end-to-end tests: accounts made with the admin CLI,
// signing in on the screen, and the offline queue as the page holds it.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

import { expect, request, type BrowserContext, type Page } from '@playwright/test'

import { serverEnv } from '../playwright.config.ts'

function adminCli(...args: string[]): string {
  return execFileSync('node', ['../server/src/cli.ts', ...args], {
    env: { ...process.env, ...serverEnv },
    encoding: 'utf8',
  })
}

export function createHousehold(name: string) {
  const email = `e2e-${randomUUID()}@example.test`
  const out = adminCli('household', 'create', '--name', name, '--email', email, '--user-name', 'Ed')
  const password = /password \(shown once\): (\S+)/.exec(out)?.[1]
  if (!password) throw new Error(`no password in CLI output:\n${out}`)
  return { email, password }
}

export async function signInOnScreen(
  page: Page,
  { email, password }: { email: string; password: string },
) {
  if (!page.url().includes('/sign-in')) await page.goto('/recipes')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).not.toHaveURL(/\/sign-in/)
}

/**
 * Queues the offline probe mutation (src/offline/mutations.ts) through the
 * page's test handle: no screen has a mutation yet.
 */
export function queueProbe(page: Page, id: string) {
  return page.evaluate((id) => {
    const { queryClient } = (
      window as unknown as { __fe: { queryClient: import('@tanstack/react-query').QueryClient } }
    ).__fe
    void queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey: ['offline-probe'] })
      .execute({ id })
      .catch(() => undefined)
  }, id)
}

/** The persisted queue as the next page load would find it. */
export function persistedMutations(page: Page) {
  return page.evaluate(async () => {
    // Do not create the database by looking for it.
    const databases = await indexedDB.databases()
    if (!databases.some((d) => d.name === 'finders-eaters')) return 0
    return new Promise<number>((resolve, reject) => {
      const open = indexedDB.open('finders-eaters')
      open.onerror = () => reject(new Error('indexedDB open failed'))
      open.onsuccess = () => {
        const db = open.result
        if (!db.objectStoreNames.contains('query-cache')) {
          db.close()
          return resolve(0)
        }
        const req = db.transaction('query-cache').objectStore('query-cache').get('client')
        req.onerror = () => {
          db.close()
          reject(new Error('indexedDB read failed'))
        }
        req.onsuccess = () => {
          db.close()
          const record = req.result as { clientState?: { mutations?: unknown[] } } | undefined
          resolve(record?.clientState?.mutations?.length ?? 0)
        }
      }
    })
  })
}

export interface Received {
  as: string | null
  id: string
}

/**
 * The probe route as the API would answer it: it asks the real server's tRPC
 * API (`account.me`) whose session each request carries, refuses one without
 * a session (401) and records the rest under that user's email.
 */
export async function probeAsTheServer(context: BrowserContext) {
  const received: Received[] = []
  const api = await request.newContext({ baseURL: serverEnv.BETTER_AUTH_URL })
  await context.route('**/api/offline-probe', async (route) => {
    const cookie = await route.request().headerValue('cookie')
    const me = await api.get('/trpc/account.me', { headers: cookie ? { cookie } : {} })
    if (me.status() !== 200 && me.status() !== 401) {
      throw new Error(`account.me answered ${me.status()}: ${await me.text()}`)
    }
    const as =
      me.status() === 200
        ? ((await me.json()) as { result: { data: { user: { email: string } } } }).result.data.user
            .email
        : null
    const { id } = route.request().postDataJSON() as { id: string }
    received.push({ as, id })
    await route.fulfill({ status: as === null ? 401 : 204 })
  })
  return received
}
