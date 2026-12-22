import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { defaultConfig, type EngineConfig } from '../config.ts'
import { formatReport, type GoldenReport } from '../golden/harness.ts'
import { loadGolden } from '../golden/golden-set.ts'
import { createReplayClient } from './cassette.ts'
import { collectRequests, formatIssueBody, runCanary, type CanaryResult } from './canary.ts'
import { baseUrlTemplate } from './endpoint.ts'
import { evaluatePassRule, MIN_ACC_AT_GATE, type PassRuleVerdict } from './pass-rule.ts'
import { defaultCassetteRoot } from './record.ts'
import { createWorkersAiClient } from './workers-ai.ts'

/**
 * The canary command (docs/spec/operations.md section 3):
 *
 * - `check` sends the dev golden requests to hosted Clef and compares the
 *   answer fingerprint with engine configuration. It no-ops, saying so, until
 *   the Cloudflare secrets exist and a fingerprint is baselined, unless
 *   `--require` (the pre-deploy gate) turns those into failures.
 * - `rebaseline` computes the new fingerprint from a live dev run, judges the
 *   golden pass rule on a held-out report the owner supplies, and (with
 *   `--write`) writes the fingerprint into the engine configuration file.
 *
 * Credentials come from the environment only and never reach the output: the
 * account ID is in the URL, so the URL is never printed. Held-out lines are
 * never sent: there is no way to ask for them.
 */
export interface CanaryIo {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

export interface CanaryOverrides {
  config?: EngineConfig
  backoffMs?: number
}

const USAGE = `Usage: pnpm --filter @finders-eaters/engine canary [check] [--dry-run] [--require]
  [--issue-body <file>] [--request-budget <n>] [--cassettes <dir>] [--golden <file>]
       pnpm --filter @finders-eaters/engine canary rebaseline --heldout-report <file> [--write]
  [--config-file <file>] [--cassettes <dir>] [--golden <file>]
Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in the environment (not for --dry-run).
Only dev lines are ever sent. check does nothing until the secrets exist and the
fingerprint is baselined; --require makes either a failure (the pre-deploy gate).
`

const defaultConfigFile = fileURLToPath(new URL('../config.ts', import.meta.url))

/** Returns the process exit code: 0 ok or skipped, 1 mismatch or failure, 2 bad usage. */
export async function canary(
  argv: string[],
  env: Record<string, string | undefined>,
  rawIo: CanaryIo,
  overrides: CanaryOverrides = {},
): Promise<number> {
  const accountId = env['CLOUDFLARE_ACCOUNT_ID']
  const token = env['CLOUDFLARE_API_TOKEN']
  const scrub = (text: string) => {
    let out = text
    for (const secret of [accountId, token]) if (secret) out = out.replaceAll(secret, '[redacted]')
    return out
  }
  const io: CanaryIo = {
    stdout: (t) => rawIo.stdout(scrub(t)),
    stderr: (t) => rawIo.stderr(scrub(t)),
  }

  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        set: { type: 'string', default: 'dev' },
        'dry-run': { type: 'boolean', default: false },
        require: { type: 'boolean', default: false },
        'issue-body': { type: 'string' },
        'request-budget': { type: 'string' },
        cassettes: { type: 'string', default: defaultCassetteRoot },
        golden: { type: 'string' },
        'heldout-report': { type: 'string' },
        write: { type: 'boolean', default: false },
        'config-file': { type: 'string', default: defaultConfigFile },
      },
    })
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : 'bad arguments'}\n${USAGE}`)
    return 2
  }
  const { values, positionals } = parsed
  const command = positionals[0] ?? 'check'
  if ((command !== 'check' && command !== 'rebaseline') || positionals.length > 1) {
    io.stderr(`Unknown command ${positionals.join(' ')}\n${USAGE}`)
    return 2
  }
  if (values.set !== 'dev') {
    io.stderr(
      `The canary sends dev lines only: --set ${values.set} is refused. Held-out lines are never sent by this command.\n`,
    )
    return 2
  }
  let budget: number | undefined
  if (values['request-budget'] !== undefined) {
    budget = Number(values['request-budget'])
    if (!Number.isInteger(budget) || budget < 0) {
      io.stderr(`--request-budget must be a whole number, not ${values['request-budget']}\n`)
      return 2
    }
  }

  const config = overrides.config ?? defaultConfig
  const golden = loadGolden(values.golden)
  const header = `Clef canary: model ${config.model.id}, framing ${config.framing.version}, set dev\n`

  const missing = [
    accountId ? null : 'CLOUDFLARE_ACCOUNT_ID',
    token ? null : 'CLOUDFLARE_API_TOKEN',
  ].filter((n) => n !== null)

  if (values['dry-run'] && command === 'check') {
    const planned = await collectRequests(golden, config)
    io.stdout(header)
    io.stdout(`Dry run: ${planned.length} dev requests would be sent. No network call was made.\n`)
    return 0
  }

  if (missing.length > 0) {
    if (command === 'rebaseline') {
      io.stderr(`Missing from the environment: ${missing.join(', ')}\n`)
      return 2
    }
    const message = `Clef canary skipped: ${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not set, so nothing was sent.\n`
    if (values.require) {
      io.stderr(message)
      return 1
    }
    io.stdout(message)
    return 0
  }

  const live = createWorkersAiClient({
    urlTemplate: baseUrlTemplate(env),
    modelId: config.model.id,
    token: token!,
    accountId: accountId!,
    ...(overrides.backoffMs === undefined ? {} : { backoffMs: overrides.backoffMs }),
  })
  const run = (forConfig: EngineConfig) =>
    runCanary({
      golden,
      client: live,
      config: forConfig,
      ...(budget === undefined ? {} : { requestBudget: budget }),
      baseline: createReplayClient({
        root: values.cassettes,
        framingVersion: forConfig.framing.version,
        modelId: forConfig.model.id,
        answerFingerprint: forConfig.model.answerFingerprint,
      }),
    })

  if (command === 'check') {
    if (config.model.answerFingerprint === null) {
      const message =
        'Clef canary: the answer fingerprint is not baselined, so there is nothing to compare. Nothing was sent. Run `canary rebaseline` first.\n'
      if (values.require) {
        io.stderr(message)
        return 1
      }
      io.stdout(message)
      return 0
    }
    io.stdout(header)
    return check(await run(config), values['issue-body'], io)
  }

  return rebaseline({
    config,
    result: await run(config),
    heldoutPath: values['heldout-report'],
    write: values.write,
    configFile: values['config-file'],
    io,
  })
}

function summary(result: CanaryResult): string {
  return (
    `Configured fingerprint: ${result.expected ?? 'not baselined'}\n` +
    `Live fingerprint: ${result.fingerprint ?? 'none'}\n` +
    `Requests sent: ${result.requests} (they count against the Clef spend cap)\n`
  )
}

function check(result: CanaryResult, issueBody: string | undefined, io: CanaryIo): number {
  io.stdout(summary(result))
  switch (result.status) {
    case 'match':
      io.stdout('Clef canary: the live answer fingerprint matches the baseline.\n')
      return 0
    case 'mismatch': {
      if (issueBody) writeFileSync(issueBody, formatIssueBody(result))
      io.stderr(
        'Clef canary: MISMATCH. The hosted model answers differently from the baseline. Production keeps running; a production deploy is blocked until the fingerprint is re-baselined or the drift is explained.\n',
      )
      io.stdout(formatReport(result.report))
      return 1
    }
    case 'over-budget':
      io.stderr(`Clef canary: nothing sent. ${result.errors.join('; ')}.\n`)
      return 1
    case 'error':
    case 'not-baselined':
      io.stderr(
        `Clef canary: ${result.failed} of ${result.requests} requests failed, so no fingerprint was computed.\n${result.errors
          .slice(0, 5)
          .map((e) => `  ${e}\n`)
          .join('')}`,
      )
      return 1
  }
}

const FieldScoreShape = z.looseObject({
  field: z.string(),
  n: z.number(),
  correct: z.number(),
  wrong: z.number(),
  unknown: z.number(),
  bySource: z.record(z.string(), z.number()),
  atGate: z.object({ n: z.number(), correct: z.number() }),
})
const ReportShape = z.looseObject({
  set: z.enum(['dev', 'heldout']),
  lines: z.number(),
  fields: z.array(FieldScoreShape),
})

function loadHeldout(path: string): GoldenReport | string {
  let data: unknown
  try {
    data = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return `Cannot read a golden report from ${path}`
  }
  const parsed = z.union([z.array(ReportShape), ReportShape.transform((r) => [r])]).safeParse(data)
  if (!parsed.success) {
    return `${path} is not a golden report with acc@gate numbers (the \`golden --json\` output of this version)`
  }
  const heldout = parsed.data.find((r) => r.set === 'heldout')
  if (!heldout) return `${path} has no held-out report`
  return heldout as unknown as GoldenReport
}

const num = (value: number | null) => (value === null ? '-' : value.toFixed(2))

function formatVerdict(verdict: PassRuleVerdict, config: EngineConfig): string {
  const rows = verdict.stages.map((s) => {
    const mode = config.questions[s.stage]
    const result = !s.judged ? 'not judged' : s.pass ? 'pass' : 'FAIL'
    return `| ${s.stage} | ${mode.mode} | ${mode.gate} | ${num(s.dev.accuracy)} | ${num(s.heldout.accuracy)} | ${num(s.heldout.atGate.accuracy)} | ${result}${s.judged ? ` (${s.reason})` : ''} |`
  })
  return [
    '| Stage | Mode | Gate | Dev acc | Held-out acc | Held-out acc@gate | Pass rule |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n')
}

function rebaseline(args: {
  config: EngineConfig
  result: CanaryResult
  heldoutPath: string | undefined
  write: boolean
  configFile: string
  io: CanaryIo
}): number {
  const { config, result, heldoutPath, write, configFile, io } = args
  if (!heldoutPath) {
    io.stderr(
      'rebaseline needs --heldout-report <file>: the `golden --json` output of the held-out rerun the pass rule judges.\n',
    )
    return 2
  }
  const heldout = loadHeldout(heldoutPath)
  if (typeof heldout === 'string') {
    io.stderr(`${heldout}\n`)
    return 2
  }
  if (result.fingerprint === null) {
    io.stderr(
      `Re-baseline stopped: the live dev run did not complete (${result.failed} of ${result.requests} requests failed).\n${result.errors
        .slice(0, 5)
        .map((e) => `  ${e}\n`)
        .join('')}`,
    )
    return 1
  }

  const verdict = evaluatePassRule(result.report, heldout, config)
  io.stdout(
    `Clef canary re-baseline: model ${config.model.id}, framing ${config.framing.version}\n`,
  )
  io.stdout(`Old fingerprint: ${result.expected ?? 'not baselined'}\n`)
  io.stdout(`New fingerprint: ${result.fingerprint}\n`)
  io.stdout(
    `Live dev run: ${result.requests} requests sent (they count against the Clef spend cap)\n\n`,
  )
  io.stdout(formatVerdict(verdict, config))
  io.stdout(
    `\nPass rule: each auto stage within 5 points of dev with acc@gate at least ${MIN_ACC_AT_GATE}; Extract is held to acc@${config.questions.extract.gate} of at least ${MIN_ACC_AT_GATE} and goes to review-first when it misses.\n`,
  )

  if (verdict.refused) {
    const failed = verdict.stages.filter((s) => s.judged && !s.pass && s.stage !== 'extract')
    io.stderr(
      `Refused: the golden pass rule does not hold for ${failed.map((s) => s.stage).join(', ')}. The fingerprint was not changed.\n`,
    )
    return 1
  }
  if (verdict.extractToReviewFirst) {
    io.stdout(
      `Extract missed acc@${config.questions.extract.gate} of ${MIN_ACC_AT_GATE}: it is set to review-first with this re-baseline.\n`,
    )
  }
  if (!write) {
    io.stdout(
      `Not written. Pass --write to set answerFingerprint to ${result.fingerprint}${verdict.extractToReviewFirst ? " and extract to 'review-first'" : ''} in ${configFile}.\n`,
    )
    return 0
  }
  const next = applyRebaseline(
    readFileSync(configFile, 'utf8'),
    result.fingerprint,
    verdict.extractToReviewFirst,
  )
  writeFileSync(configFile, next)
  io.stdout(
    `Wrote ${configFile}. This is a new engine version. Next: run \`pnpm format\`, re-record the dev and held-out cassettes under the new fingerprint (the cassettes of the old one are invalid), and commit.\n`,
  )
  return 0
}

/**
 * Sets `model.answerFingerprint` in the engine configuration source and, when
 * Extract missed its rule, Extract's mode to `review-first`. Throws when a line
 * it must change is not there, so a reshaped config fails loudly.
 */
export function applyRebaseline(
  source: string,
  fingerprint: string,
  extractToReviewFirst: boolean,
): string {
  const fingerprintLine = /answerFingerprint: (null|'[0-9a-f]{64}')/
  if (!fingerprintLine.test(source))
    throw new Error('No answerFingerprint to replace in the config')
  let next = source.replace(fingerprintLine, `answerFingerprint: '${fingerprint}'`)
  if (extractToReviewFirst) {
    const extractLine = /extract: \{ mode: 'auto', gate: ([0-9.]+) \}/
    if (!extractLine.test(next)) throw new Error('No auto extract mode to set to review-first')
    next = next.replace(extractLine, "extract: { mode: 'review-first', gate: $1 }")
  }
  return next
}
