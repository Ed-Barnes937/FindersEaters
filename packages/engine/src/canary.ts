// Canary entry: `pnpm --filter @finders-eaters/engine canary [check|rebaseline] ...`.
// See packages/engine/README.md.
import { canary } from './clef/canary-cli.ts'

process.exitCode = await canary(process.argv.slice(2), process.env, {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
})
