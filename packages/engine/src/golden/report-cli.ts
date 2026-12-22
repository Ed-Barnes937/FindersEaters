// The golden report CLI body, testable without a process: argv in, exit code out.
// `--set` defaults to dev. Held-out is opt-in (`--set heldout|all --allow-heldout`,
// as in the record script) so a bare run never prints held-out numbers (#120).
import { writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { defaultConfig } from '../config.ts'
import { unavailableClef } from '../testing.ts'
import { loadGolden, type GoldenSet, type GoldenSetName } from './golden-set.ts'
import { formatReport, runGolden, type GoldenReport } from './harness.ts'

export type { GoldenSetName }

export interface GoldenReportIo {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Seams for tests: the loader, the runner and the formatter. */
export interface GoldenReportOverrides {
  load?: (path?: string) => GoldenSet
  run?: (
    golden: GoldenSet,
    set: GoldenSetName,
    deps: Parameters<typeof runGolden>[2],
  ) => Promise<GoldenReport>
  format?: (report: GoldenReport) => string
}

const USAGE = `Usage: pnpm --filter @finders-eaters/engine golden [--set dev|heldout|all] [--allow-heldout]
  [--golden <file>] [--json <file>]
--set defaults to dev. --set heldout and --set all are refused unless --allow-heldout is also given.
`

export const HELDOUT_WARNING =
  'WARNING: this run includes the held-out set. Read the numbers only; never tune against it.\n'

/** Returns the process exit code: 0 done, 2 bad usage. Engine errors throw. */
export async function goldenReport(
  argv: string[],
  io: GoldenReportIo,
  overrides: GoldenReportOverrides = {},
): Promise<number> {
  let values
  try {
    ;({ values } = parseArgs({
      args: argv,
      options: {
        set: { type: 'string', default: 'dev' },
        'allow-heldout': { type: 'boolean', default: false },
        golden: { type: 'string' },
        json: { type: 'string' },
      },
    }))
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : 'bad arguments'}\n${USAGE}`)
    return 2
  }
  const sets: GoldenSetName[] =
    values.set === 'all'
      ? ['dev', 'heldout']
      : values.set === 'dev' || values.set === 'heldout'
        ? [values.set]
        : []
  if (sets.length === 0) {
    io.stderr(`--set must be dev, heldout or all, not ${values.set}\n${USAGE}`)
    return 2
  }
  const heldout = sets.includes('heldout')
  if (heldout && !values['allow-heldout']) {
    io.stderr(
      `Held-out is never run unless you pass --allow-heldout (--set ${values.set} needs it).\n${USAGE}`,
    )
    return 2
  }

  const golden = (overrides.load ?? loadGolden)(values.golden)
  // No knowledge base snapshot yet (#38): nothing reads it until resolution (#43).
  const deps = { kb: { version: 'none' }, clef: unavailableClef, config: defaultConfig }
  if (heldout) io.stderr(HELDOUT_WARNING)
  const reports: GoldenReport[] = []
  for (const set of sets) reports.push(await (overrides.run ?? runGolden)(golden, set, deps))

  io.stdout('Clef: none (rules only until the cassette client, #41).\n\n')
  io.stdout(reports.map(overrides.format ?? formatReport).join('\n'))
  if (values.json) writeFileSync(values.json, `${JSON.stringify(reports, null, 2)}\n`)
  return 0
}
