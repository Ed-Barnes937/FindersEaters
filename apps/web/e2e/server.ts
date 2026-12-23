// The Playwright web server: the production entrypoint plus the relaxed auth
// rate limits, passed in code (never through the environment) the way the
// server tests pass `testAuthConfig`. Never part of a deploy.
import { readConfig } from '../../server/src/config.ts'
import { startServer } from '../../server/src/start.ts'
import { testOnlyRateLimits } from '../../server/src/auth/test-only-rate-limits.ts'

const config = readConfig(process.env)
await startServer({ ...config, auth: { ...config.auth, ...testOnlyRateLimits } }, process.env)
