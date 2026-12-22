// The offline indicator's states (#33) on sign-in and the empty Recipes
// screen, light and dark: no banner while online, offline, and the
// back-online moment. Files: indicator-<state>-<screen>-<theme>-<engine>.png.
import { join } from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { signInNewHousehold } from '../household.ts'

const dir = process.env.SHOTS_DIR ?? 'test-results/shots'

const screens = {
  'sign-in': {
    open: async (page: Page) => {
      await page.goto('/sign-in')
      await expect(page.getByRole('heading', { level: 1, name: 'Finders Eaters' })).toBeVisible()
    },
    offline: "You're offline. Signing in needs a connection.",
  },
  recipes: {
    open: (page: Page) => signInNewHousehold(page, 'Shots household'),
    offline: "You're offline. Recipes need a connection.",
  },
}

for (const theme of ['light', 'dark'] as const) {
  for (const [name, screen] of Object.entries(screens)) {
    test.describe(`${name} ${theme}`, () => {
      test.use({ colorScheme: theme })

      test('online, offline, back online', async ({ page, context, browserName }) => {
        const shot = (state: string) =>
          page.screenshot({
            path: join(dir, `indicator-${state}-${name}-${theme}-${browserName}.png`),
            animations: 'disabled',
          })
        const status = page.getByRole('status')

        await screen.open(page)
        await expect(status).toHaveText('')
        await shot('online')

        await context.setOffline(true)
        await expect(status).toHaveText(screen.offline)
        await shot('offline')

        await context.setOffline(false)
        await expect(status).toHaveText('Back online')
        await shot('back-online')
      })
    })
  }
}
