// Record script entry: `pnpm --filter @finders-eaters/engine record [--dry-run] ...`.
// See packages/engine/README.md.
import { record } from './clef/record.ts'

process.exitCode = await record(process.argv.slice(2), process.env, {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
})
