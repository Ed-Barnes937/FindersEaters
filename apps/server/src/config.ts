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
  const testLimit = env[TEST_LIMIT]
  if (testLimit !== undefined) auth.signInLimitPerMinute = readTestLimit(testLimit, baseURL)
  return { databaseUrl: env.DATABASE_URL!, auth }
}

/**
 * Test-only: lets a local Playwright run sign in more often than the
 * production limit allows. Refused unless the server's own URL is localhost,
 * so a deployed app can never run with it.
 */
const TEST_LIMIT = 'TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE'

function readTestLimit(value: string, baseURL: string): number {
  if (new URL(baseURL).hostname !== 'localhost') {
    throw new Error(`${TEST_LIMIT} is for local test servers only (BETTER_AUTH_URL on localhost)`)
  }
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`${TEST_LIMIT} must be a positive whole number`)
  return Number(value)
}
