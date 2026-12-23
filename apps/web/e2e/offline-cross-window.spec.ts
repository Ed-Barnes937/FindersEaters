// Two windows of the app share one session cookie (decision D16, #129). A
// sign-in in one reaches the others at once, so a window that stays online
// and in sight never sends one account's queued change as another: it
// discards the change with the notice instead. Run over BroadcastChannel and
// over the storage-event fallback (browsers without BroadcastChannel).
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test'

import { serverEnv } from '../playwright.config.ts'
import { createHousehold, probeAsTheServer, signInOnScreen } from './helpers.ts'

interface ProbeWindow {
  __fe: { queryClient: import('@tanstack/react-query').QueryClient }
  __probeOutcome?: string
}

/** Queues the offline probe and keeps on the page how it ended: `sent` or the error. */
function queueProbeAndWatch(page: Page, id: string) {
  return page.evaluate((id) => {
    const w = window as unknown as ProbeWindow
    const { queryClient } = w.__fe
    void queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey: ['offline-probe'] })
      .execute({ id })
      .then(
        () => 'sent',
        (error: Error) => error.message,
      )
      .then((outcome) => (w.__probeOutcome = outcome))
  }, id)
}

const probeOutcome = (page: Page) =>
  page.evaluate(() => (window as unknown as ProbeWindow).__probeOutcome)

const transports: [string, (context: BrowserContext) => Promise<void>][] = [
  ['BroadcastChannel', async () => {}],
  [
    'storage events',
    async (context) => {
      await context.addInitScript(() => {
        delete (window as { BroadcastChannel?: unknown }).BroadcastChannel
      })
    },
  ],
]

for (const [transport, setUp] of transports) {
  test(`a sign-in as someone else in another window: this window discards its queued change and never sends it (${transport})`, async ({
    context,
  }) => {
    await setUp(context)
    const received = await probeAsTheServer(context)
    // Ann's first send is caught on a slow connection (registered last, so
    // asked first; everything after it goes to the server).
    let slow: Route | undefined
    await context.route('**/api/offline-probe', async (route) => {
      if (slow === undefined) slow = route
      else await route.fallback()
    })

    const annWindow = await context.newPage()
    await signInOnScreen(annWindow, createHousehold('E2E window Ann'))
    await queueProbeAndWatch(annWindow, 'ann-1')
    await expect.poll(() => slow !== undefined).toBe(true)

    // Ann's session ends elsewhere, and Bob signs in in a second window.
    const signOut = await context.request.post('/api/auth/sign-out', {
      headers: { origin: serverEnv.BETTER_AUTH_URL },
    })
    expect(signOut.status()).toBe(200)
    const bob = createHousehold('E2E window Bob')
    const bobWindow = await context.newPage()
    await signInOnScreen(bobWindow, bob)

    await expect(
      annWindow.getByText('1 offline change from another account was discarded'),
    ).toBeVisible()
    // The connection drops: the queue would retry Ann's change with Bob's cookie.
    await slow?.abort('connectionfailed')
    await expect
      .poll(() => probeOutcome(annWindow))
      .toBe('queued change belongs to another account')

    // The window now holds Bob's session: what is made there is his.
    await queueProbeAndWatch(annWindow, 'after')
    await expect.poll(() => received).toEqual([{ as: bob.email, id: 'after' }])
  })
}
