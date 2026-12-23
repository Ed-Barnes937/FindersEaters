// Relaxed auth rate limits for the Playwright web server, which signs in far
// more often than five times a minute from one address. Test-only: passed
// through code (`apps/web/e2e/server.ts`, the test support module), never read
// from the environment, and `createAuth` refuses them when NODE_ENV is
// production.
import type { AuthConfig } from './auth.ts'

export const testOnlyRateLimits: Pick<
  AuthConfig,
  'signInLimitPerMinute' | 'requestLimitPer10Seconds'
> = {
  // The UI flows sign in more than five times a minute from one address.
  signInLimitPerMinute: 1000,
  // Every browser context shares 127.0.0.1 and every page load checks the
  // session, so a run passes the default 100 checks in 10 seconds. A refused
  // check reads as "unknown" and lets the page in instead of sending it to
  // sign-in.
  requestLimitPer10Seconds: 10000,
}
