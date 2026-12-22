// End-to-end tests run against the production build: the Fastify server
// serving the built SPA from `dist`, on the 390 px mobile viewport
// (docs/spec/v0.1.md section 17.2). Retries are 0: a flaky test is a bug.
import { defineConfig, devices } from '@playwright/test'

// E2E_PORT lets runs in parallel worktrees share the machine.
const PORT = Number(process.env.E2E_PORT ?? 4173)
// The CI service container, or Docker Compose locally (README "Test").
const DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/finders_eaters'

/**
 * The server's environment, shared with tests that run the admin CLI. The
 * database is the local Compose one (or CI's service container); the auth
 * secret is a fixed test value.
 */
export const serverEnv = {
  PORT: String(PORT),
  STATIC_DIR: 'dist',
  DATABASE_URL,
  // Locally one URL serves both; deployed, the release step gets Neon's direct
  // (unpooled) URL.
  DATABASE_URL_DIRECT: DATABASE_URL,
  BETTER_AUTH_SECRET: 'e2e-only-secret-that-is-long-enough-for-better-auth',
  BETTER_AUTH_URL: `http://localhost:${PORT}`,
  // The UI flows sign in more than five times a minute from one address.
  TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE: '1000',
  // Every browser context shares 127.0.0.1 and every page load checks the
  // session, so a run passes the default 100 checks in 10 seconds. A refused
  // check reads as "unknown" and lets the page in instead of sending it to
  // sign-in.
  TEST_ONLY_AUTH_REQUEST_LIMIT_PER_10_SECONDS: '10000',
}

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'mobile-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
      },
    },
  ],
  // Started the way a deploy starts it: the release step, then the server.
  // Ready when `/health` makes its database round-trip.
  webServer: {
    command: 'node ../server/src/cli.ts release && node ../server/src/main.ts',
    url: `http://localhost:${PORT}/health`,
    env: serverEnv,
    reuseExistingServer: false,
  },
})
