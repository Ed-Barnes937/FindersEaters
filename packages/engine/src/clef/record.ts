import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { defaultConfig, type EngineConfig } from '../config.ts'
import { loadGolden, type GoldenSetName } from '../golden/golden-set.ts'
import { runGolden } from '../golden/harness.ts'
import type { ClefClient, ClefRequest } from '../clef.ts'
import { noKb } from '../testing.ts'
import { requestHash } from './canonical.ts'
import { cassettePath, createRecordingClient } from './cassette.ts'
import { baseUrlTemplate, redactedUrl } from './endpoint.ts'
import { createWorkersAiClient } from './workers-ai.ts'

/**
 * The record script: sends the golden requests to hosted Clef and writes a
 * cassette for each. Credentials come from the environment only
 * (CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN), as does the optional base URL
 * template CLEF_BASE_URL (default: the Workers AI endpoint); the model id and framing come
 * from engine configuration. Requests are the ones the engine itself builds
 * (it is run over the golden lines), so a cassette always matches what run()
 * asks.
 */
export interface RecordIo {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Overrides for tests: the engine config, the retry backoff. */
export interface RecordOverrides {
  config?: EngineConfig
  backoffMs?: number
}

export const defaultCassetteRoot = fileURLToPath(new URL('../../cassettes', import.meta.url))

const USAGE = `Usage: pnpm --filter @finders-eaters/engine record [--set dev|heldout] [--dry-run]
  [--allow-heldout] [--out <dir>] [--golden <file>]
Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in the environment (not for --dry-run).
CLEF_BASE_URL optionally replaces the Workers AI URL template ({accountId} and {modelId} placeholders).
--set heldout is refused unless --allow-heldout is also given.
`

/** Returns the process exit code: 0 done, 1 some request failed, 2 bad usage. */
export async function record(
  argv: string[],
  env: Record<string, string | undefined>,
  io: RecordIo,
  overrides: RecordOverrides = {},
): Promise<number> {
  let values
  try {
    ;({ values } = parseArgs({
      args: argv,
      options: {
        set: { type: 'string', default: 'dev' },
        'dry-run': { type: 'boolean', default: false },
        'allow-heldout': { type: 'boolean', default: false },
        out: { type: 'string', default: defaultCassetteRoot },
        golden: { type: 'string' },
      },
    }))
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : 'bad arguments'}\n${USAGE}`)
    return 2
  }
  if (values.set !== 'dev' && values.set !== 'heldout') {
    io.stderr(`--set must be dev or heldout, not ${values.set}\n${USAGE}`)
    return 2
  }
  const set: GoldenSetName = values.set
  if (set === 'heldout' && !values['allow-heldout']) {
    io.stderr(
      'Held-out lines are never sent unless you pass --allow-heldout. They go live only for a framing, model, fingerprint or gate change.\n',
    )
    return 2
  }
  const dryRun = values['dry-run']
  const accountId = env['CLOUDFLARE_ACCOUNT_ID']
  const token = env['CLOUDFLARE_API_TOKEN']
  if (!dryRun) {
    const missing = [
      accountId ? null : 'CLOUDFLARE_ACCOUNT_ID',
      token ? null : 'CLOUDFLARE_API_TOKEN',
    ].filter((n) => n !== null)
    if (missing.length > 0) {
      io.stderr(`Missing from the environment: ${missing.join(', ')}\n`)
      return 2
    }
  }

  const config = overrides.config ?? defaultConfig
  const store = {
    root: values.out,
    framingVersion: config.framing.version,
    modelId: config.model.id,
    answerFingerprint: config.model.answerFingerprint,
  }
  const template = baseUrlTemplate(env)
  const golden = loadGolden(values.golden)
  const unique = new Map<string, ClefRequest>()
  const deps = (clef: ClefClient) => ({ kb: noKb, clef, config })
  const show = (path: string) => relative(process.cwd(), path) || path

  const header =
    `Clef model ${config.model.id}, framing ${config.framing.version}, set ${set}\n` +
    `Endpoint ${redactedUrl(config.model.id, template)}\n`

  if (dryRun) {
    // Collect what the engine would send; send nothing.
    const collector: ClefClient = {
      ask: (request) => {
        unique.set(requestHash(request), request)
        return Promise.reject(new Error('dry run'))
      },
    }
    await runGolden(golden, set, deps(collector))
    io.stdout(header)
    io.stdout(`Dry run: ${unique.size} requests would be sent. No network call was made.\n`)
    for (const request of unique.values())
      io.stdout(`  ${show(cassettePath(store.root, store, request))}\n`)
    return 0
  }

  const live = createWorkersAiClient({
    urlTemplate: template,
    modelId: config.model.id,
    token: token!,
    accountId: accountId!,
    ...(overrides.backoffMs === undefined ? {} : { backoffMs: overrides.backoffMs }),
  })
  let failed = 0
  let recorded = 0
  // run() gives up at the first failed request while the others are still in flight.
  const pending: Promise<unknown>[] = []
  const counting: ClefClient = {
    ask: (request) => {
      unique.set(requestHash(request), request)
      const asked = live.ask(request).catch((error: unknown) => {
        failed += 1
        throw error
      })
      pending.push(asked)
      return asked
    },
  }
  const recording = createRecordingClient(counting, store, () => {
    recorded += 1
  })
  io.stdout(header)
  await runGolden(golden, set, deps(recording))
  await Promise.allSettled(pending)
  io.stdout(`Recorded ${recorded} cassettes under ${show(store.root)}.\n`)
  if (failed > 0) {
    io.stderr(`${failed} of ${unique.size} requests failed; their cassettes were not written.\n`)
    return 1
  }
  return 0
}
