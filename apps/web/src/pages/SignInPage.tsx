// The sign-in screen (docs/spec/design-brief.md 6.9, docs/design-handoff/BRIEF.md
// 6.1, docs/spec/auth.md section 3): the working name, email, password and one
// Sign in button. No sign-up: accounts are made by the admin CLI.
import { useEffect, useRef, useState, type FormEvent } from 'react'

import type { SignInResult } from '../auth/auth-client.ts'
import { OfflineBanner } from '../offline/OfflineBanner.tsx'
import { Button } from '../ui/Button.tsx'
import { TextField } from '../ui/TextField.tsx'
import styles from './SignInPage.module.scss'

export interface SignInPageProps {
  signIn: (email: string, password: string) => Promise<SignInResult>
  onSignedIn: (userId: string) => void
  /** Open in an iOS browser rather than the installed app. */
  installedAppHint: boolean
}

type Problem = Exclude<SignInResult['kind'], 'signed-in'>

export function SignInPage({ signIn, onSignedIn, installedAppHint }: SignInPageProps) {
  const [submitting, setSubmitting] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [forgottenShown, setForgottenShown] = useState(false)
  const [retryAfterMs, setRetryAfterMs] = useState(0)
  const forgottenNote = useRef<HTMLParagraphElement>(null)

  // Sign in waits out the rate limit, then the screen is back to its default.
  useEffect(() => {
    if (retryAfterMs === 0) return
    const timer = setTimeout(() => {
      setRetryAfterMs(0)
      setProblem(null)
    }, retryAfterMs)
    return () => clearTimeout(timer)
  }, [retryAfterMs])

  useEffect(() => {
    if (forgottenShown) forgottenNote.current?.focus()
  }, [forgottenShown])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || retryAfterMs > 0) return
    const form = new FormData(event.currentTarget)
    setProblem(null)
    setSubmitting(true)
    const result = await signIn(form.get('email') as string, form.get('password') as string)
    setSubmitting(false)
    if (result.kind === 'signed-in') return onSignedIn(result.userId)
    setProblem(result.kind)
    if (result.kind === 'too-many-attempts') setRetryAfterMs(result.retryAfterSeconds * 1000)
  }

  const banner =
    problem === 'too-many-attempts'
      ? 'Too many attempts, try again in a few minutes'
      : problem === 'unreachable'
        ? "Finders Eaters didn't answer. Try again in a minute."
        : null

  return (
    <main className={styles.page}>
      <OfflineBanner
        offline="You're offline. Signing in needs a connection."
        className={styles.offline}
      />
      <form className={styles.form} onSubmit={(e) => void submit(e)}>
        <h1 className={styles.wordmark}>Finders Eaters</h1>
        {installedAppHint && (
          <p className={styles.note}>
            You&apos;re in Safari. Sign in inside the installed app on your home screen: Safari and
            the app don&apos;t share a sign-in.
          </p>
        )}
        {banner && (
          <p className={styles.problem} role="alert">
            {banner}
          </p>
        )}
        <TextField
          label="Email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          error={
            problem === 'wrong-password' ? (
              <span role="alert">That email and password don&apos;t match. Try again.</span>
            ) : undefined
          }
        />
        <Button
          type="submit"
          size="large"
          fullWidth
          disabled={submitting || retryAfterMs > 0}
          focusableWhenDisabled
          aria-busy={submitting}
        >
          Sign in
        </Button>
        {forgottenShown ? (
          <p className={styles.note} ref={forgottenNote} tabIndex={-1}>
            Forgotten your password? Ask your household&apos;s admin to reset it.
          </p>
        ) : (
          <Button
            variant="quiet"
            className={styles.forgotten}
            aria-expanded={false}
            onClick={() => setForgottenShown(true)}
          >
            Forgotten your password?
          </Button>
        )}
      </form>
    </main>
  )
}
