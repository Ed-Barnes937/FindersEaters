// The offline queue and sign-in (docs/spec/auth.md section 6, #80): a change
// queued offline waits, on reconnect, for the server to say who is signed in;
// a session that ended meanwhile sends the person to sign in; it replays once if the same user signs in, and is discarded with a
// notice if another user does. Nothing is ever sent as another account.
//
// The probe route stands in for the API: it asks the real server's tRPC API
// (`account.me`) whose session each request carries, refuses one without a
// session (401) and records the rest under that user's email.
import { expect, request, test, type BrowserContext, type Page } from '@playwright/test'

import { serverEnv } from '../playwright.config.ts'
import { createHousehold, persistedMutations, queueProbe, signInOnScreen } from './helpers.ts'

interface Received {
  as: string | null
  id: string
}

async function probeAsTheServer(context: BrowserContext) {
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

/** Ann queues a change offline, then her session ends before it is sent. */
async function queueThenSessionEnds(page: Page, context: BrowserContext) {
  await context.setOffline(true)
  await queueProbe(page, 'tick-1')
  await expect.poll(() => persistedMutations(page)).toBe(1)

  // Signed out elsewhere: the server deletes the session.
  const signOut = await context.request.post('/api/auth/sign-out', {
    headers: { origin: serverEnv.BETTER_AUTH_URL },
  })
  expect(signOut.status()).toBe(200)

  await context.setOffline(false)
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Frecipes$/)
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  // Not sent, and still queued.
  await expect.poll(() => persistedMutations(page)).toBe(1)
}

test('a change queued offline replays once as the same user after the session ends and they sign in again', async ({
  page,
  context,
}) => {
  const received = await probeAsTheServer(context)
  const ann = createHousehold('E2E queue same user')
  await signInOnScreen(page, ann)

  await queueThenSessionEnds(page, context)
  expect(received).toEqual([])

  await signInOnScreen(page, ann)

  await expect(page).toHaveURL(/\/recipes$/)
  await expect.poll(() => persistedMutations(page)).toBe(0)
  expect(received).toEqual([{ as: ann.email, id: 'tick-1' }])
  await expect(page.getByText(/discarded/)).toHaveCount(0)
})

test('a different user signing in discards the queued changes with a notice, and none is sent as them', async ({
  page,
  context,
}) => {
  const received = await probeAsTheServer(context)
  const ann = createHousehold('E2E queue first user')
  const bob = createHousehold('E2E queue second user')
  await signInOnScreen(page, ann)

  await queueThenSessionEnds(page, context)

  await signInOnScreen(page, bob)

  await expect(page).toHaveURL(/\/recipes$/)
  await expect(page.getByText('1 offline change from another account was discarded')).toBeVisible()
  await expect.poll(() => persistedMutations(page)).toBe(0)
  // Bob's own change goes through; by then Ann's would have too, were it sent.
  await queueProbe(page, 'tick-2')
  await expect
    .poll(() => received.filter((r) => r.as === bob.email))
    .toEqual([{ as: bob.email, id: 'tick-2' }])
  expect(received.filter((r) => r.id === 'tick-1')).toEqual([])
})

/**
 * Takes one tab, not the whole context, off the network and back (Chromium
 * only). The emulation lasts as long as the session it was sent on.
 */
async function tabNetwork(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  const set = (offline: boolean) =>
    cdp.send('Network.emulateNetworkConditions', {
      offline,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    })
  return { offline: () => set(true), online: () => set(false) }
}

test('a change queued offline in one tab is not sent as the account another tab signed in meanwhile', async ({
  page: tab2,
  context,
}) => {
  const received = await probeAsTheServer(context)
  const ann = createHousehold('E2E two tabs first user')
  const bob = createHousehold('E2E two tabs second user')
  await signInOnScreen(tab2, ann)

  // Tab 2 queues a change as Ann while it is offline.
  const tab2Network = await tabNetwork(tab2)
  await tab2Network.offline()
  await expect.poll(() => tab2.evaluate(() => navigator.onLine)).toBe(false)
  await queueProbe(tab2, 'tick-1')
  await expect.poll(() => persistedMutations(tab2)).toBe(1)

  // Tab 1, sharing the cookies, signs Ann out and Bob in.
  const signOut = await context.request.post('/api/auth/sign-out', {
    headers: { origin: serverEnv.BETTER_AUTH_URL },
  })
  expect(signOut.status()).toBe(200)
  const tab1 = await context.newPage()
  await signInOnScreen(tab1, bob)

  // Tab 2 comes back: it asks who is signed in before sending anything.
  await tab2Network.online()
  await expect(tab2.getByText('1 offline change from another account was discarded')).toBeVisible()
  // Bob's own change from tab 2 goes through; by then Ann's would have too, were it sent.
  await queueProbe(tab2, 'tick-2')
  await expect
    .poll(() => received.filter((r) => r.id === 'tick-2'))
    .toEqual([{ as: bob.email, id: 'tick-2' }])
  expect(received.filter((r) => r.id === 'tick-1')).toEqual([])
})

test('signing in still goes on when the device cannot store the queue', async ({ page }) => {
  // Storage full or refused: every IndexedDB write fails.
  await page.addInitScript(() => {
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    }
  })
  const ann = createHousehold('E2E no storage')

  await signInOnScreen(page, ann)

  await expect(page).toHaveURL(/\/recipes$/)
})
