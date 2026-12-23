// The Better Auth instance (docs/spec/auth.md sections 2, 3 and 6): email and
// password only, no public sign-up, database sessions that slide over 90 days,
// and rate-limited sign-in. Nothing outside `auth/` touches Better Auth: the
// rest of the server sees a typed principal (./principal.ts), so swapping the
// library changes this folder only.
import { account, newId, session, user, verification, type Db } from '@finders-eaters/db'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'

/** The password hasher Better Auth accepts. Only tests supply one (see `AuthConfig`). */
export interface TestOnlyPasswordHasher {
  hash: (password: string) => Promise<string>
  verify: (data: { hash: string; password: string }) => Promise<boolean>
}

export interface AuthConfig {
  /** `BETTER_AUTH_SECRET`: signs the session cookie. */
  secret: string
  /** `BETTER_AUTH_URL`: the app's own origin, the only trusted origin. */
  baseURL: string
  /**
   * Test-only override of the sign-in attempts allowed per address per
   * minute (default 5). Never set by `readConfig`; refused when NODE_ENV is production.
   */
  signInLimitPerMinute?: number
  /**
   * Test-only override of the requests allowed per address to each other
   * auth endpoint in 10 seconds (default 100). Never set by `readConfig`.
   */
  requestLimitPer10Seconds?: number
  /**
   * Test-only cheap password hasher (see the test support module). Never set by
   * `readConfig`, so a deployed server always uses Better Auth's default.
   */
  passwordHasher?: TestOnlyPasswordHasher
}

const DAY_SECONDS = 24 * 60 * 60

/** Sign-in attempts allowed per client address per minute (auth.md section 2). */
export const SIGN_IN_LIMIT_PER_MINUTE = 5

/**
 * Requests allowed per address to each other auth endpoint, such as the
 * session check, in a 10-second window: Better Auth's defaults, stated here so
 * the test-only override has something visible to replace.
 */
export const AUTH_REQUEST_WINDOW_SECONDS = 10
export const AUTH_REQUEST_LIMIT_PER_WINDOW = 100

/** The request header the Fastify bridge sets to the client address it resolved. */
export const CLIENT_IP_HEADER = 'x-fe-client-ip'

export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 128

export function createAuth(db: Db, config: AuthConfig) {
  if (config.passwordHasher && process.env.NODE_ENV === 'production') {
    throw new Error(
      'AuthConfig.passwordHasher is test-only and must never be set when NODE_ENV is production',
    )
  }
  if (
    (config.signInLimitPerMinute !== undefined || config.requestLimitPer10Seconds !== undefined) &&
    process.env.NODE_ENV === 'production'
  ) {
    throw new Error(
      'AuthConfig relaxed rate limits are test-only and must never be set when NODE_ENV is production',
    )
  }
  return betterAuth({
    secret: config.secret,
    baseURL: config.baseURL,
    basePath: '/api/auth',
    trustedOrigins: [new URL(config.baseURL).origin],
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user, session, account, verification },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      ...(config.passwordHasher && { password: config.passwordHasher }),
    },
    session: {
      expiresIn: 90 * DAY_SECONDS,
      updateAge: DAY_SECONDS,
      // No cookie cache: every request reads the session row, so sign-out and
      // revocation are immediate (auth.md section 5).
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: 'memory',
      window: AUTH_REQUEST_WINDOW_SECONDS,
      max: config.requestLimitPer10Seconds ?? AUTH_REQUEST_LIMIT_PER_WINDOW,
      customRules: {
        '/sign-in/email': {
          window: 60,
          max: config.signInLimitPerMinute ?? SIGN_IN_LIMIT_PER_MINUTE,
        },
      },
    },
    advanced: {
      database: { generateId: () => newId() },
      // The bridge overwrites this header with Fastify's resolved client
      // address, so a client cannot choose its own rate-limit bucket.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      defaultCookieAttributes: { sameSite: 'lax', httpOnly: true },
    },
    telemetry: { enabled: false },
  })
}

export type Auth = ReturnType<typeof createAuth>
