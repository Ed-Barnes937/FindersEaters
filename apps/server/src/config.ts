// Environment for the server and the admin CLI. Fails fast, naming every
// missing variable, rather than starting half-configured.
import type { AuthConfig } from './auth/auth.ts'

export interface Config {
  databaseUrl: string
  auth: AuthConfig
}

const REQUIRED = ['DATABASE_URL', 'BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'] as const

export function readConfig(env: Record<string, string | undefined>): Config {
  const missing = REQUIRED.filter((name) => !env[name])
  if (missing.length > 0) throw new Error(`Missing environment variables: ${missing.join(', ')}`)
  const secret = env.BETTER_AUTH_SECRET!
  const baseURL = env.BETTER_AUTH_URL!
  if (secret.length < 32) throw new Error('BETTER_AUTH_SECRET must be at least 32 characters')
  if (!/^https?:\/\/[^/]+/.test(baseURL)) {
    throw new Error('BETTER_AUTH_URL must be an http or https URL')
  }
  const auth: AuthConfig = { secret, baseURL }
  const signInLimit = env[TEST_SIGN_IN_LIMIT]
  if (signInLimit !== undefined) {
    auth.signInLimitPerMinute = readTestLimit(TEST_SIGN_IN_LIMIT, signInLimit, baseURL)
  }
  const requestLimit = env[TEST_REQUEST_LIMIT]
  if (requestLimit !== undefined) {
    auth.requestLimitPer10Seconds = readTestLimit(TEST_REQUEST_LIMIT, requestLimit, baseURL)
  }
  return { databaseUrl: env.DATABASE_URL!, auth }
}

/**
 * Test-only: let a local Playwright run sign in, and check its session, more
 * often than the production limits allow (all its browsers share one
 * address). Refused unless the server's own URL is localhost, so a deployed
 * app can never run with them.
 */
const TEST_SIGN_IN_LIMIT = 'TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE'
const TEST_REQUEST_LIMIT = 'TEST_ONLY_AUTH_REQUEST_LIMIT_PER_10_SECONDS'

function readTestLimit(name: string, value: string, baseURL: string): number {
  if (new URL(baseURL).hostname !== 'localhost') {
    throw new Error(`${name} is for local test servers only (BETTER_AUTH_URL on localhost)`)
  }
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`${name} must be a positive whole number`)
  return Number(value)
}
