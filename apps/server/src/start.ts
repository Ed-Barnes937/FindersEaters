// Builds and starts the server from a read config. Shared by the production
// entrypoint (./main.ts) and the Playwright web server (web/e2e/server.ts),
// which differs only in the test-only auth settings it adds in code.
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { connect } from '@finders-eaters/db'

import { buildServer } from './app.ts'
import type { Config } from './config.ts'

export async function startServer(config: Config, env: Record<string, string | undefined>) {
  const staticDir = env.STATIC_DIR
    ? resolve(env.STATIC_DIR)
    : fileURLToPath(new URL('../../web/dist', import.meta.url))
  const port = Number(env.PORT ?? 8080)

  // A bounded connect, so `/health` answers 503 instead of hanging when the
  // database cannot be reached (Neon's cold start is well inside this).
  const database = connect(config.databaseUrl, { connectionTimeoutMillis: 10_000 })
  const app = await buildServer({ staticDir, db: database.db, auth: config.auth })
  app.addHook('onClose', () => database.close())
  await app.listen({ port, host: '0.0.0.0' })
  console.log(`server listening on port ${port}`)

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void app.close().then(() => process.exit(0))
    })
  }
  return app
}
