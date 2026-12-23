// Production entrypoint: `node src/main.ts` (Node 24 runs the TypeScript
// source natively, so the server has no build step). Needs DATABASE_URL (the
// pooled URL; the release step uses DATABASE_URL_DIRECT), BETTER_AUTH_SECRET
// and BETTER_AUTH_URL (./config.ts).
import { readConfig } from './config.ts'
import { startServer } from './start.ts'

await startServer(readConfig(process.env), process.env)
