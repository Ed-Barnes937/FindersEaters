// Golden-set report: `pnpm --filter @finders-eaters/engine golden [--set dev|heldout|all] [--allow-heldout] [--json <file>]`.
// Defaults to the dev set; held-out needs --allow-heldout (see report-cli.ts).
// Prints a markdown report per set and exits 1 if the engine throws or produces
// output that fails its schema. It reports; the pass rule that gates on these
// numbers is #44.
//
// Clef: until the cassette client lands (#41), every Clef-dependent decision
// is unknown here, so the numbers are what the pin and rule rungs settle.
import { goldenReport } from './report-cli.ts'

process.exitCode = await goldenReport(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
})
