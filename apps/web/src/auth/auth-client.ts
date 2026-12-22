// The web app's view of the server's auth API (docs/spec/auth.md sections 3
// and 6): Better Auth's sign-in and session endpoints. Only this module knows
// them, so the rest of the app never depends on the auth library.

export type SignInResult =
  | { kind: 'signed-in' }
  | { kind: 'wrong-password' }
  | { kind: 'too-many-attempts'; retryAfterSeconds: number }
  | { kind: 'unreachable' }

/** The server's sign-in rate-limit window, used when it does not say how long. */
const RATE_LIMIT_WINDOW_SECONDS = 60

export async function signIn(email: string, password: string): Promise<SignInResult> {
  let res: Response
  try {
    res = await fetch('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ email, password }),
    })
  } catch {
    return { kind: 'unreachable' }
  }
  if (res.ok) return { kind: 'signed-in' }
  // 400 is a malformed email or a password outside the allowed length: to the
  // person it is the same as a wrong password.
  if (res.status === 401 || res.status === 400) return { kind: 'wrong-password' }
  if (res.status === 429) {
    const seconds = Number(res.headers.get('x-retry-after'))
    return {
      kind: 'too-many-attempts',
      retryAfterSeconds: seconds > 0 ? Math.ceil(seconds) : RATE_LIMIT_WINDOW_SECONDS,
    }
  }
  return { kind: 'unreachable' }
}

/**
 * How long every screen waits for the session check. On a weak connection a
 * request can hang for a minute or more; past this the device is let in as
 * unknown, as when it is offline.
 */
const SESSION_CHECK_TIMEOUT_MS = 3_000

/** Unknown is a network or server failure, or no answer in time: the app may be offline. */
export type SessionStatus = 'signed-in' | 'signed-out' | 'unknown'

export interface Session {
  status(): Promise<SessionStatus>
  /** Records a sign-in made on this device. */
  signedIn(): void
}

/**
 * Whether this device is signed in. A signed-in answer is remembered for the
 * page's life, so moving between screens does not ask again; a session that
 * ends meanwhile surfaces as an `UNAUTHORIZED` from the API (auth.md section 6).
 */
export function createSession(): Session {
  let known = false
  return {
    async status() {
      if (known) return 'signed-in'
      // Signed out is a 200 with a null body, so a signed-out start logs no
      // failed request in the browser console.
      let body: unknown
      const abort = new AbortController()
      const timer = setTimeout(() => abort.abort(), SESSION_CHECK_TIMEOUT_MS)
      try {
        const res = await fetch('/api/auth/get-session', {
          credentials: 'same-origin',
          signal: abort.signal,
        })
        if (!res.ok) return 'unknown'
        body = await res.json()
      } catch {
        return 'unknown'
      } finally {
        clearTimeout(timer)
      }
      if (body === null) return 'signed-out'
      known = true
      return 'signed-in'
    },
    signedIn() {
      known = true
    },
  }
}
