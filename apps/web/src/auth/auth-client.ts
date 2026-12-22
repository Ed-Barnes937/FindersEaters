// The web app's view of the server's auth API (docs/spec/auth.md sections 3
// and 6): Better Auth's sign-in and session endpoints. Only this module knows
// them, so the rest of the app never depends on the auth library.

export type SignInResult =
  | { kind: 'signed-in'; userId: string }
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
  if (res.ok) {
    const userId = await userIdOf(res)
    return userId === undefined ? { kind: 'unreachable' } : { kind: 'signed-in', userId }
  }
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

/** The user a Better Auth answer names (`{ user: { id } }`), if any. */
async function userIdOf(res: Response): Promise<string | undefined> {
  try {
    const id = ((await res.json()) as { user?: { id?: unknown } } | null)?.user?.id
    return typeof id === 'string' ? id : undefined
  } catch {
    return undefined
  }
}

/**
 * How long every screen waits for the session check. On a weak connection a
 * request can hang for a minute or more; past this the device is let in as
 * unknown, as when it is offline.
 */
const SESSION_CHECK_TIMEOUT_MS = 3_000

/**
 * While the answer is unknown and the device is online (rate limited, server
 * failing, no answer in time), the check is repeated after this backoff, so
 * changes the offline queue holds go without a reload.
 */
const recheckDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 60_000)

/** Unknown is a network or server failure, or no answer in time: the app may be offline. */
export type SessionStatus = 'signed-in' | 'signed-out' | 'unknown'

export interface Session {
  status(): Promise<SessionStatus>
  /** Records a sign-in made on this device. */
  signedIn(userId: string): Promise<void>
  /** The API refused a request for want of a session: the next status() asks the server. */
  ended(): void
  /**
   * Called when a check the device made on its own (back online, back in
   * sight) finds no session, so the screen can send the person to sign in.
   */
  whenSignedOut(listener: () => void): () => void
}

export interface SessionOptions {
  /**
   * Told who the server says is signed in, each time it says so, before the
   * answer is given: the offline queue replays or discards on it (auth.md
   * section 6).
   */
  onSignedIn?: (userId: string) => Promise<void>
}

/**
 * Whether this device is signed in. A signed-in answer is remembered until the
 * page comes back online or into sight, so moving between screens does not ask
 * again; a session that ends meanwhile surfaces as an `UNAUTHORIZED` from the
 * API (auth.md section 6).
 */
export function createSession({ onSignedIn = async () => {} }: SessionOptions = {}): Session {
  let known = false
  const signedOutListeners = new Set<() => void>()
  let recheck: ReturnType<typeof setTimeout> | undefined
  let recheckAttempt = 0

  /** Asks the server; a signed-in answer is passed on before it is given. */
  async function ask(): Promise<SessionStatus> {
    // Signed out is a 200 with a null body, so a signed-out start logs no
    // failed request in the browser console.
    let res: Response
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), SESSION_CHECK_TIMEOUT_MS)
    try {
      res = await fetch('/api/auth/get-session', {
        credentials: 'same-origin',
        signal: abort.signal,
      })
      if (!res.ok) return 'unknown'
      const body: unknown = await res.clone().json()
      if (body === null) return 'signed-out'
    } catch {
      return 'unknown'
    } finally {
      clearTimeout(timer)
    }
    const userId = await userIdOf(res)
    if (userId === undefined) return 'unknown'
    await session.signedIn(userId)
    return 'signed-in'
  }

  const session: Session = {
    async status() {
      if (known) return 'signed-in'
      const status = await ask()
      if (status !== 'unknown') {
        clearTimeout(recheck)
        recheck = undefined
        recheckAttempt = 0
      } else if (recheck === undefined && navigator.onLine) {
        // Offline, the online event asks instead.
        recheck = setTimeout(() => {
          recheck = undefined
          if (!known) askAgain()
        }, recheckDelay(recheckAttempt++))
      }
      return status
    },
    async signedIn(userId) {
      await onSignedIn(userId)
      known = true
    },
    ended() {
      known = false
    },
    whenSignedOut(listener) {
      signedOutListeners.add(listener)
      return () => signedOutListeners.delete(listener)
    },
  }
  // Back online or back in sight, the device asks again: it may have been let
  // in unasked, or another tab sharing its cookies may have signed someone
  // else in meanwhile. The offline queue holds its changes until the answer.
  const askAgain = () => {
    known = false
    void session.status().then((status) => {
      if (status === 'signed-out') signedOutListeners.forEach((listener) => listener())
    })
  }
  window.addEventListener('online', askAgain)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') askAgain()
  })
  return session
}
