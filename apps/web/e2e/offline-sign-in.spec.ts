// The offline queue and sign-in (docs/spec/auth.md section 6, #80): a change
// queued offline that meets an ended session pauses and sends the person to
// sign in; it replays once if the same user signs in, and is discarded with a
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
  // Refused, and still queued.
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
  expect(received).toEqual([{ as: null, id: 'tick-1' }])

  await signInOnScreen(page, ann)

  await expect(page).toHaveURL(/\/recipes$/)
  await expect.poll(() => persistedMutations(page)).toBe(0)
  expect(received).toEqual([
    { as: null, id: 'tick-1' },
    { as: ann.email, id: 'tick-1' },
  ])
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
  expect(received.filter((r) => r.id === 'tick-1')).toEqual([{ as: null, id: 'tick-1' }])
})
