import { createHash } from 'node:crypto'
import type { EngineConfig } from '../config.ts'
import type { ClefClient, ClefRequest } from '../clef.ts'
import { formatReport, runGolden, type GoldenReport } from '../golden/harness.ts'
import { linesOf, type GoldenSet } from '../golden/golden-set.ts'
import { noKb } from '../testing.ts'
import { canonicalJson, requestHash } from './canonical.ts'

/**
 * The Clef canary (docs/adr/0002, docs/spec/engine-pipeline.md section 4): the
 * engine is run over the dev golden lines against hosted Clef, and the answers
 * to the requests it built are fingerprinted and compared with the fingerprint
 * in engine configuration. The requests are whatever the engine builds for the
 * dev lines, not a list kept here, so a framing or extraction change moves them
 * and the canary with them (it then needs a re-baseline, like any answer change).
 *
 * Only dev lines are ever handed to the engine here: `runGolden` is called with
 * the dev set and nothing else.
 */

/** One request's answers, as the live (or baseline) client returned them. */
export interface CanaryEntry {
  requestHash: string
  answers: Record<string, unknown>
}

/** Probabilities are written with nine decimals, so float noise below that never moves the fingerprint. */
const FLOAT_DIGITS = 9

type Picked = { choice: unknown; probabilities: Record<string, unknown> }

/** What the fingerprint reads of one answer: the choice and the probabilities, nothing else. */
function pick(answer: unknown): Picked {
  const { choice, probabilities } = (answer ?? {}) as Record<string, unknown>
  const fixedProbabilities = Object.fromEntries(
    Object.entries((probabilities ?? {}) as Record<string, unknown>).map(([option, p]) => [
      option,
      typeof p === 'number' ? p.toFixed(FLOAT_DIGITS) : p,
    ]),
  )
  return { choice, probabilities: fixedProbabilities }
}

/**
 * The answer fingerprint: SHA-256 of the canonical JSON of every request's
 * answers (choice and every option's probability, by question id), ordered by
 * request hash. Keys and options are sorted by the canonical serialiser and
 * probabilities are fixed-width strings, so order and float formatting never
 * change it; the provider's own `confidence` is left out.
 */
export function canaryFingerprint(entries: CanaryEntry[]): string {
  const sorted = [...entries]
    .sort((a, b) => (a.requestHash < b.requestHash ? -1 : a.requestHash > b.requestHash ? 1 : 0))
    .map((entry) => ({
      requestHash: entry.requestHash,
      answers: Object.fromEntries(
        Object.entries(entry.answers).map(([id, answer]) => [id, pick(answer)]),
      ),
    }))
  return createHash('sha256').update(canonicalJson(sorted)).digest('hex')
}

/** The requests the engine builds for the dev lines, with nothing sent. */
export async function collectRequests(
  golden: GoldenSet,
  config: EngineConfig,
): Promise<ClefRequest[]> {
  const unique = new Map<string, ClefRequest>()
  const collector: ClefClient = {
    ask: (request) => {
      unique.set(requestHash(request), request)
      return Promise.reject(new Error('collect only'))
    },
  }
  await runGolden(golden, 'dev', { kb: noKb, clef: collector, config })
  return [...unique.values()]
}

export interface ChangedAnswer {
  requestHash: string
  line: string | null
  question: string
  before: Picked | null
  after: Picked
}

export type CanaryStatus = 'match' | 'mismatch' | 'not-baselined' | 'error' | 'over-budget'

export interface CanaryResult {
  status: CanaryStatus
  /** The fingerprint of this run's answers; null when any request failed or none was sent. */
  fingerprint: string | null
  /** The fingerprint in engine configuration. */
  expected: string | null
  modelId: string
  /** Requests sent to Clef (they count against the Clef spend cap). */
  requests: number
  failed: number
  errors: string[]
  entries: CanaryEntry[]
  changed: ChangedAnswer[]
  report: GoldenReport
}

export interface CanaryOptions {
  golden: GoldenSet
  /** The live client. */
  client: ClefClient
  config: EngineConfig
  /**
   * Answers recorded at the baseline (cassettes under the configured
   * fingerprint), to show what changed on a mismatch. A request it cannot
   * answer is shown as having no baseline.
   */
  baseline?: ClefClient
  /** Send nothing if the dev requests number more than this (the spend cap's share). */
  requestBudget?: number
}

const emptyReport = (config: EngineConfig, lines: number): GoldenReport => ({
  set: 'dev',
  lines,
  engine: {
    version: '',
    modelId: config.model.id,
    answerFingerprint: config.model.answerFingerprint,
    confidenceFormula: config.confidenceFormula,
    framingVersion: config.framing.version,
  },
  runs: { complete: 0, partial: 0 },
  fields: [],
  misses: [],
})

export async function runCanary(options: CanaryOptions): Promise<CanaryResult> {
  const { golden, client, config, baseline, requestBudget } = options
  const expected = config.model.answerFingerprint
  const base = { expected, modelId: config.model.id }

  if (requestBudget !== undefined) {
    const planned = (await collectRequests(golden, config)).length
    if (planned > requestBudget) {
      return {
        ...base,
        status: 'over-budget',
        fingerprint: null,
        requests: 0,
        failed: 0,
        errors: [`${planned} dev requests would be sent, over the budget of ${requestBudget}`],
        entries: [],
        changed: [],
        report: emptyReport(config, linesOf(golden, 'dev').length),
      }
    }
  }

  const entries = new Map<string, CanaryEntry>()
  const errors: string[] = []
  let requests = 0
  let failed = 0
  const capturing: ClefClient = {
    ask: async (request) => {
      requests += 1
      try {
        const answers = await client.ask(request)
        const hash = requestHash(request)
        entries.set(hash, { requestHash: hash, answers })
        return answers
      } catch (error) {
        failed += 1
        errors.push(error instanceof Error ? error.message : 'request failed')
        throw error
      }
    },
  }
  // The dev set only: a held-out line never reaches the engine, so never reaches Clef.
  const report = await runGolden(golden, 'dev', {
    kb: noKb,
    clef: capturing,
    config,
  })

  const all = [...entries.values()]
  if (failed > 0 || all.length === 0) {
    return {
      ...base,
      status: 'error',
      fingerprint: null,
      requests,
      failed,
      errors,
      entries: all,
      changed: [],
      report,
    }
  }
  const fingerprint = canaryFingerprint(all)
  const status: CanaryStatus =
    expected === null ? 'not-baselined' : fingerprint === expected ? 'match' : 'mismatch'
  const changed =
    status === 'mismatch' && baseline ? await changedAnswers(golden, config, baseline, entries) : []
  return { ...base, status, fingerprint, requests, failed, errors, entries: all, changed, report }
}

async function changedAnswers(
  golden: GoldenSet,
  config: EngineConfig,
  baseline: ClefClient,
  live: Map<string, CanaryEntry>,
): Promise<ChangedAnswer[]> {
  const requests = await collectRequests(golden, config)
  const changed: ChangedAnswer[] = []
  for (const request of requests) {
    const hash = requestHash(request)
    const now = live.get(hash)
    if (!now) continue
    let before: Record<string, unknown> | null
    try {
      before = await baseline.ask(request)
    } catch {
      before = null
    }
    const line = typeof request.state['line'] === 'string' ? request.state['line'] : null
    for (const [question, answer] of Object.entries(now.answers)) {
      const after = pick(answer)
      const was = before && question in before ? pick(before[question]) : null
      if (was === null || canonicalJson(was) !== canonicalJson(after)) {
        changed.push({ requestHash: hash, line, question, before: was, after })
      }
    }
  }
  return changed
}

const show = (answer: Picked | null) =>
  answer === null
    ? 'no baseline answer'
    : `${String(answer.choice)} ${JSON.stringify(
        Object.fromEntries(
          Object.entries(answer.probabilities).map(([k, v]) => [
            k,
            typeof v === 'string' ? Number(v) : v,
          ]),
        ),
      )}`

/** The body of the one open canary issue: fingerprints, per-stage dev scores and the changed answers. */
export function formatIssueBody(result: CanaryResult): string {
  const out = [
    `The Clef canary's answer fingerprint no longer matches engine configuration (model \`${result.modelId}\`).`,
    '',
    `- Configured: \`${result.expected ?? 'not baselined'}\``,
    `- Live: \`${result.fingerprint ?? 'none'}\``,
    `- Requests sent: ${result.requests}`,
    '',
    'Production keeps running. Re-baselining is a new engine version and needs a golden-set rerun under the pass rule first (docs/spec/engine-pipeline.md section 4).',
    '',
    formatReport(result.report),
    '### Changed answers',
    '',
  ]
  if (result.changed.length === 0) {
    out.push(
      'No baseline answers were available to compare (no cassettes recorded under the configured fingerprint).',
    )
  } else {
    out.push('| Line | Question | Baseline | Live |', '|---|---|---|---|')
    for (const c of result.changed) {
      out.push(
        `| ${(c.line ?? c.requestHash).replaceAll('|', '\\|')} | ${c.question} | ${show(c.before)} | ${show(c.after)} |`,
      )
    }
  }
  return `${out.join('\n')}\n`
}
