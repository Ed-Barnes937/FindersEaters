// The golden report CLI body, testable without a process: argv in, exit code out.
// `--set` defaults to dev. Held-out is opt-in (`--set heldout|all --allow-heldout`,
// as in the record script) so a bare run never prints held-out numbers (#120).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { snapshotFromBytes } from '@finders-eaters/kb/snapshot'
import { defaultConfig } from '../config.ts'
import type { KbSnapshot } from '../run.ts'
import { noKb, unavailableClef } from '../testing.ts'
import { loadGolden, type GoldenSet, type GoldenSetName } from './golden-set.ts'
import { formatReport, runGolden, type GoldenReport } from './harness.ts'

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
  /** The KB snapshot at a path, or null when there is no artifact there. */
  loadKb?: (path: string) => KbSnapshot | null
}

/** Where `kb build` writes the artifact (the kb package's `dist/kb.json.gz`). */
export const defaultKbPath = fileURLToPath(new URL('../../../kb/dist/kb.json.gz', import.meta.url))

function loadKb(path: string): KbSnapshot | null {
  return existsSync(path) ? snapshotFromBytes(readFileSync(path)) : null
}

const USAGE = `Usage: pnpm --filter @finders-eaters/engine golden [--set dev|heldout|all] [--allow-heldout]
  [--golden <file>] [--kb <file>] [--json <file>]
--kb defaults to the KB artifact \`kb build\` writes; without one no span is in the name index.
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
        kb: { type: 'string' },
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
  const kb = (overrides.loadKb ?? loadKb)(values.kb ?? defaultKbPath)
  const deps = { kb: kb ?? noKb, clef: unavailableClef, config: defaultConfig }
  if (heldout) io.stderr(HELDOUT_WARNING)
  const reports: GoldenReport[] = []
  for (const set of sets) reports.push(await (overrides.run ?? runGolden)(golden, set, deps))

  io.stdout('Clef: none (rules only until the cassette client, #41).\n')
  io.stdout(
    kb
      ? `KB: ${kb.kbVersion}.\n\n`
      : 'KB: none (no artifact; build one with `pnpm --filter @finders-eaters/kb kb build`).\n\n',
  )
  io.stdout(reports.map(overrides.format ?? formatReport).join('\n'))
  if (values.json) writeFileSync(values.json, `${JSON.stringify(reports, null, 2)}\n`)
  return 0
}
