// The offline indicator is on every screen there is (#33), in each screen's
// own words where the spec gives them (docs/spec/search-and-library.md
// "Empty, error, loading and offline states").
import { onlineManager } from '@tanstack/react-query'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'

import type { SessionStatus } from './auth/auth-client.ts'
import { createAppRouter } from './router.tsx'

// The router restores scroll, which jsdom does not implement.
window.scrollTo = () => {}

beforeEach(() => onlineManager.setOnline(true))
afterEach(() => onlineManager.setOnline(true))

async function openOffline(path: string, status: SessionStatus) {
  const router = createAppRouter({
    session: {
      status: () => Promise.resolve(status),
      signedIn: () => Promise.resolve(),
      ended: () => {},
      whenSignedOut: () => () => {},
    },
    signIn: () => Promise.resolve({ kind: 'signed-in', userId: 'u1' }),
    installedAppHint: () => false,
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router} />)
  await screen.findByRole('heading', { level: 1 })
  act(() => onlineManager.setOnline(false))
  return screen.getByRole('status').textContent
}

it('says Recipes need a connection on Recipes', async () => {
  expect(await openOffline('/recipes', 'signed-in')).toBe(
    "You're offline. Recipes need a connection.",
  )
})

it('says signing in needs a connection on sign-in', async () => {
  expect(await openOffline('/sign-in', 'signed-out')).toBe(
    "You're offline. Signing in needs a connection.",
  )
})

it('says the phone is offline on a screen still to come', async () => {
  expect(await openOffline('/plan', 'signed-in')).toBe("You're offline")
})
