// Routing around sign-in (docs/spec/auth.md sections 3 and 6): the app's
// screens are behind sign-in, signing in lands on Recipes or on the screen
// the person was sent from, and a signed-in person never sees sign-in.
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'

import type { SessionStatus, SignInResult } from './auth/auth-client.ts'
import type { QueueEvent } from './offline/offline-client.ts'
import { createAppRouter } from './router.tsx'

// The router restores scroll, which jsdom does not implement.
window.scrollTo = () => {}

function renderAt(
  path: string,
  initial: SessionStatus,
  result: SignInResult = { kind: 'signed-in', userId: 'u1' },
) {
  let status = initial
  const signedOutListeners = new Set<() => void>()
  const session = {
    status: vi.fn(() => Promise.resolve(status)),
    signedIn: vi.fn<(userId: string) => Promise<void>>(() => {
      status = 'signed-in'
      return Promise.resolve()
    }),
    ended: vi.fn(() => void (status = 'signed-out')),
    whenSignedOut: (listener: () => void) => {
      signedOutListeners.add(listener)
      return () => void signedOutListeners.delete(listener)
    },
  }
  const listeners = new Set<(event: QueueEvent) => void>()
  const offlineQueue = {
    subscribe: (listener: (event: QueueEvent) => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
  const router = createAppRouter({
    session,
    signIn: () => Promise.resolve(result),
    installedAppHint: () => false,
    offlineQueue,
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router} />)
  const at = (href: string) => waitFor(() => expect(router.state.location.href).toBe(href))
  const queueSays = (event: QueueEvent) => act(() => listeners.forEach((l) => l(event)))
  /** A check the session made on its own (back online, back in sight) found no session. */
  const sessionFoundSignedOut = () =>
    act(() => {
      status = 'signed-out'
      signedOutListeners.forEach((l) => l())
    })
  return { router, at, session, queueSays, sessionFoundSignedOut }
}

async function signInOnScreen() {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Email'), 'ed@example.test')
  await user.type(screen.getByLabelText('Password'), 'a-long-enough-password')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

it('sends a signed-out visit to sign-in, remembering where it was going', async () => {
  const { at } = renderAt('/plan', 'signed-out')

  await at('/sign-in?redirect=%2Fplan')
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
  expect(screen.queryByRole('navigation')).toBeNull()
})

it('lands on Recipes after signing in', async () => {
  const { at } = renderAt('/sign-in', 'signed-out')

  await signInOnScreen()

  await at('/recipes')
  expect(await screen.findByRole('navigation')).toBeTruthy()
})

it('lands on the screen it was sent from after signing in', async () => {
  const { at } = renderAt('/shopping', 'signed-out')
  await at('/sign-in?redirect=%2Fshopping')

  await signInOnScreen()

  await at('/shopping')
})

it('stays on sign-in when the password is wrong', async () => {
  const { at } = renderAt('/sign-in', 'signed-out', { kind: 'wrong-password' })

  await signInOnScreen()

  expect(await screen.findByRole('alert')).toBeTruthy()
  await at('/sign-in')
})

it('never sends a sign-in off to another site', async () => {
  const { at } = renderAt('/sign-in?redirect=%2F%2Fevil.example%2F', 'signed-out')

  await signInOnScreen()

  await at('/recipes')
})

// Browsers read a backslash as a slash, and drop tabs and newlines, so each of
// these is another host.
it.each(['%2F%5Cevil.example', '%2F%09%2Fevil.example'])(
  'never sends a sign-in off to another site through %s',
  async (redirect) => {
    const { at } = renderAt(`/sign-in?redirect=${redirect}`, 'signed-out')

    await signInOnScreen()

    await at('/recipes')
  },
)

it('sends a signed-in visit to sign-in, and the start page, to Recipes', async () => {
  const signInVisit = renderAt('/sign-in', 'signed-in')
  await signInVisit.at('/recipes')
  signInVisit.router.history.destroy()

  const startVisit = renderAt('/', 'signed-in')
  await startVisit.at('/recipes')
})

it('sends a signed-in visit to sign-in on to the screen it was sent from', async () => {
  const { at } = renderAt('/sign-in?redirect=%2Fplan', 'signed-in')

  await at('/plan')
})

it('opens the app when the server cannot be reached, so it works offline', async () => {
  const { at } = renderAt('/shopping', 'unknown')

  await at('/shopping')
  expect(await screen.findByRole('navigation')).toBeTruthy()
})

it('tells the session and the offline queue who signed in before leaving sign-in', async () => {
  const { at, session } = renderAt('/sign-in', 'signed-out')

  await signInOnScreen()

  await at('/recipes')
  expect(session.signedIn).toHaveBeenCalledWith('u1')
})

it('sends the person to sign-in when a queued change meets an ended session, and back after', async () => {
  const { at, session, queueSays } = renderAt('/shopping', 'signed-in')
  await at('/shopping')

  queueSays({ type: 'unauthorized' })

  await at('/sign-in?redirect=%2Fshopping')
  expect(session.ended).toHaveBeenCalledOnce()
  await signInOnScreen()
  await at('/shopping')
})

it('sends the person to sign-in when the check on coming back finds the session gone, and back after', async () => {
  const { at, sessionFoundSignedOut } = renderAt('/shopping', 'signed-in')
  await at('/shopping')

  sessionFoundSignedOut()

  await at('/sign-in?redirect=%2Fshopping')
  await signInOnScreen()
  await at('/shopping')
})
