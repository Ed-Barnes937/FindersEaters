// The sign-in screen (docs/spec/design-brief.md 6.9, docs/design-handoff/BRIEF.md
// 6.1, docs/spec/auth.md section 3) and each of its states.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'

import type { SignInResult } from '../auth/auth-client.ts'
import { SignInPage, type SignInPageProps } from './SignInPage.tsx'

afterEach(() => vi.useRealTimers())

function renderPage({
  result = { kind: 'signed-in', userId: 'u1' },
  installedAppHint = false,
}: { result?: SignInResult | Promise<SignInResult>; installedAppHint?: boolean } = {}) {
  const signIn = vi.fn<SignInPageProps['signIn']>(() => Promise.resolve(result))
  const onSignedIn = vi.fn()
  render(<SignInPage signIn={signIn} onSignedIn={onSignedIn} installedAppHint={installedAppHint} />)
  return { signIn, onSignedIn }
}

async function fillAndSubmit(user = userEvent.setup()) {
  await user.type(screen.getByLabelText('Email'), 'ed@example.test')
  await user.type(screen.getByLabelText('Password'), 'not-my-password')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

it('shows the wordmark, email, password and one Sign in button, with no sign-up', () => {
  renderPage()

  expect(screen.getByRole('heading', { level: 1, name: 'Finders Eaters' })).toBeTruthy()
  const email = screen.getByLabelText('Email')
  expect(email.getAttribute('type')).toBe('email')
  expect(email.getAttribute('autocomplete')).toBe('username')
  const password = screen.getByLabelText('Password')
  expect(password.getAttribute('type')).toBe('password')
  expect(password.getAttribute('autocomplete')).toBe('current-password')
  expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Sign in',
    'Forgotten your password?',
  ])
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.queryByText(/sign up|create account|register/i)).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.queryByText(/You're in Safari/)).toBeNull()
})

it('signs in with what was typed, and waits while the server answers', async () => {
  let answer!: (result: SignInResult) => void
  const { signIn, onSignedIn } = renderPage({
    result: new Promise<SignInResult>((resolve) => (answer = resolve)),
  })

  await fillAndSubmit()

  expect(signIn).toHaveBeenCalledWith('ed@example.test', 'not-my-password')
  const button = screen.getByRole('button', { name: 'Sign in' })
  expect(button.getAttribute('aria-busy')).toBe('true')
  expect(button.hasAttribute('data-disabled')).toBe(true)
  expect(onSignedIn).not.toHaveBeenCalled()

  act(() => answer({ kind: 'signed-in', userId: 'u1' }))

  await waitFor(() => expect(onSignedIn).toHaveBeenCalledExactlyOnceWith('u1'))
})

it('says the email and password do not match, on the password field', async () => {
  const { onSignedIn } = renderPage({ result: { kind: 'wrong-password' } })

  await fillAndSubmit()

  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe("That email and password don't match. Try again.")
  expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('true')
  expect(screen.getByRole('button', { name: 'Sign in' }).hasAttribute('data-disabled')).toBe(false)
  expect(onSignedIn).not.toHaveBeenCalled()
})

it('says there were too many attempts and holds Sign in until the limit passes', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  renderPage({ result: { kind: 'too-many-attempts', retryAfterSeconds: 42 } })

  await fillAndSubmit(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }))

  expect((await screen.findByRole('alert')).textContent).toBe(
    'Too many attempts, try again in a few minutes',
  )
  expect(screen.getByRole('button', { name: 'Sign in' }).hasAttribute('data-disabled')).toBe(true)

  act(() => {
    vi.advanceTimersByTime(42_000)
  })

  expect(screen.getByRole('button', { name: 'Sign in' }).hasAttribute('data-disabled')).toBe(false)
  expect(screen.queryByRole('alert')).toBeNull()
})

it('says when the server did not answer', async () => {
  renderPage({ result: { kind: 'unreachable' } })

  await fillAndSubmit()

  expect((await screen.findByRole('alert')).textContent).toBe(
    "Finders Eaters didn't answer. Try again in a minute.",
  )
  expect(screen.getByRole('button', { name: 'Sign in' }).hasAttribute('data-disabled')).toBe(false)
})

it('clears the last error when signing in again', async () => {
  let call = 0
  const results: SignInResult[] = [{ kind: 'wrong-password' }, { kind: 'signed-in', userId: 'u1' }]
  const signIn = vi.fn(() => Promise.resolve(results[call++]!))
  render(<SignInPage signIn={signIn} onSignedIn={() => {}} installedAppHint={false} />)
  const user = userEvent.setup()

  await fillAndSubmit(user)
  expect(await screen.findByRole('alert')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Sign in' }))

  expect(screen.queryByRole('alert')).toBeNull()
})

it('says to ask the household admin when the password is forgotten', async () => {
  renderPage()
  const user = userEvent.setup()
  const forgotten = screen.getByRole('button', { name: 'Forgotten your password?' })
  expect(forgotten.getAttribute('aria-expanded')).toBe('false')

  await user.click(forgotten)

  expect(
    screen.getByText("Forgotten your password? Ask your household's admin to reset it."),
  ).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Forgotten your password?' })).toBeNull()
})

it('says to sign in inside the installed app when open in iPhone Safari', () => {
  renderPage({ installedAppHint: true })

  expect(
    screen.getByText(
      "You're in Safari. Sign in inside the installed app on your home screen: Safari and the app don't share a sign-in.",
    ),
  ).toBeTruthy()
})
