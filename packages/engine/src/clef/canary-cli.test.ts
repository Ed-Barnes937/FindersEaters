import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defaultConfig, type EngineConfig } from '../config.ts'
import type { FieldScore, GoldenReport } from '../golden/index.ts'
import { applyRebaseline, canary, type CanaryIo } from './canary-cli.ts'
import { envelope, json, startFakeServer, type FakeServer } from './fake-server.ts'

const ACCOUNT = 'acc-SECRET-1234'
const TOKEN = 'tok-SECRET-9999'
const env = { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN }
const FINGERPRINT = 'b'.repeat(64)

let dir: string
let server: FakeServer | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'canary-'))
  writeFileSync(
    join(dir, 'golden.json'),
    JSON.stringify({
      lines: [
        { id: 'D1', line: 'Marinade', source: 't', role: 'header' },
        { id: 'D2', line: 'Salt and pepper', source: 't', role: 'ingredient' },
        { id: 'H1', line: 'Heldout secret line', source: 't', role: 'note', set: 'heldout' },
      ],
      recipes: [],
    }),
  )
})
afterEach(async () => {
  await server?.close()
  server = undefined
  rmSync(dir, { recursive: true, force: true })
})

function io(): CanaryIo & { out: string[]; err: string[]; text: () => string } {
  const out: string[] = []
  const err: string[] = []
  return {
    out,
    err,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    text: () => out.join('') + err.join(''),
  }
}

function answering(lean = 0.8) {
  return startFakeServer((req, res) => {
    const questions = (req.body as { questions: Record<string, { criteria: object }> }).questions
    const answers = Object.fromEntries(
      Object.entries(questions).map(([id, q]) => {
        const [a, b, c] = Object.keys(q.criteria)
        return [
          id,
          {
            choice: a,
            probabilities: { [a!]: lean, [b!]: (1 - lean) * 0.75, [c!]: (1 - lean) * 0.25 },
          },
        ]
      }),
    )
    json(res, 200, envelope(answers))
  })
}

const withUrl = (s: FakeServer) => ({
  ...env,
  CLEF_BASE_URL: `${s.origin}/accounts/{accountId}/ai/run/{modelId}`,
})
const base = () => ['--golden', join(dir, 'golden.json'), '--cassettes', join(dir, 'cassettes')]
const baselined = (fingerprint: string): EngineConfig => ({
  ...defaultConfig,
  model: { ...defaultConfig.model, answerFingerprint: fingerprint },
})

describe('canary check', () => {
  it('is a no-op with a clear message while the secrets do not exist', async () => {
    const out = io()
    const code = await canary(['check', ...base()], {}, out, { config: baselined(FINGERPRINT) })
    expect(code).toBe(0)
    expect(out.text()).toMatch(/skipped/i)
    expect(out.text()).toContain('CLOUDFLARE_ACCOUNT_ID')
    expect(out.text()).toContain('CLOUDFLARE_API_TOKEN')
  })

  it('fails instead of skipping when --require is given and the secrets are missing', async () => {
    const out = io()
    expect(await canary(['check', '--require', ...base()], {}, out)).toBe(1)
    expect(out.err.join('')).toContain('CLOUDFLARE_API_TOKEN')
  })

  it('sends nothing and says so while the fingerprint is not baselined; --require fails', async () => {
    server = await answering()
    const out = io()
    expect(await canary(['check', ...base()], withUrl(server), out)).toBe(0)
    expect(out.text()).toMatch(/not baselined/i)
    expect(server.requests).toHaveLength(0)
    expect(await canary(['check', '--require', ...base()], withUrl(server), io())).toBe(1)
    expect(server.requests).toHaveLength(0)
  })

  it('--dry-run lists how many dev requests would go and calls nothing', async () => {
    server = await answering()
    const out = io()
    expect(await canary(['check', '--dry-run', ...base()], withUrl(server), out)).toBe(0)
    expect(out.text()).toMatch(/\d+ dev requests would be sent/)
    expect(server.requests).toHaveLength(0)
  })

  it('refuses the held-out set, and never sends a held-out line', async () => {
    server = await answering()
    const out = io()
    expect(await canary(['check', '--set', 'heldout', ...base()], withUrl(server), out)).toBe(2)
    expect(server.requests).toHaveLength(0)
    server = await answering()
    const first = io()
    const config = baselined(FINGERPRINT)
    await canary(['check', ...base()], withUrl(server), first, { config })
    expect(JSON.stringify(server.requests.map((r) => r.body))).not.toContain('Heldout secret')
  })

  it('exits 0 on a match and 1 on a mismatch, writing the issue body, never printing the secrets', async () => {
    server = await answering(0.8)
    const probe = io()
    // Learn the live fingerprint from a first (mismatching) run's output.
    await canary(['check', ...base()], withUrl(server), probe, { config: baselined(FINGERPRINT) })
    const live = /Live fingerprint: ([0-9a-f]{64})/.exec(probe.text())![1]!

    const ok = io()
    expect(
      await canary(['check', ...base()], withUrl(server), ok, { config: baselined(live) }),
    ).toBe(0)
    expect(ok.text()).toMatch(/matches/i)

    const issue = join(dir, 'issue.md')
    const bad = io()
    expect(
      await canary(['check', '--issue-body', issue, ...base()], withUrl(server), bad, {
        config: baselined(FINGERPRINT),
      }),
    ).toBe(1)
    expect(bad.text()).toMatch(/mismatch/i)
    expect(readFileSync(issue, 'utf8')).toContain('### Changed answers')
    for (const text of [ok.text(), bad.text(), readFileSync(issue, 'utf8')]) {
      expect(text).not.toContain(ACCOUNT)
      expect(text).not.toContain(TOKEN)
      expect(text).not.toContain('127.0.0.1')
    }
  })

  it('exits 1 with the secrets out of the output when Clef fails', async () => {
    server = await startFakeServer((_req, res) => json(res, 500, `${TOKEN} ${ACCOUNT}`))
    const out = io()
    const code = await canary(['check', ...base()], withUrl(server), out, {
      config: baselined(FINGERPRINT),
      backoffMs: 1,
    })
    expect(code).toBe(1)
    expect(out.text()).not.toContain(ACCOUNT)
    expect(out.text()).not.toContain(TOKEN)
  })

  it('does not write an issue body when nothing mismatched', async () => {
    const issue = join(dir, 'issue.md')
    await canary(['check', '--issue-body', issue, ...base()], {}, io())
    expect(existsSync(issue)).toBe(false)
  })
})

const field = (name: string, n: number, correct: number, gateN: number, gateOk: number) =>
  ({
    field: name,
    n,
    correct,
    wrong: n - correct,
    unknown: 0,
    graded: true,
    bySource: { model: n },
    atGate: { n: gateN, correct: gateOk },
  }) satisfies FieldScore

const heldoutReport = (fields: FieldScore[]): GoldenReport[] => [
  {
    set: 'heldout',
    lines: 100,
    recipes: 17,
    engine: {
      version: 'v',
      modelId: 'm',
      answerFingerprint: null,
      confidenceFormula: 'jev-normalised',
      framingVersion: 'v2',
    },
    runs: { complete: 100, partial: 0 },
    fields,
    misses: null,
  },
]

// Only role and extract are auto, so the tiny dev set above is enough to judge.
const roleAndExtractOnly: EngineConfig = {
  ...defaultConfig,
  questions: {
    segmentRole: { mode: 'auto', gate: 0.8 },
    segmentStructure: { mode: 'review-first', gate: 0.8 },
    classifyKind: { mode: 'review-first', gate: 0.8 },
    extract: { mode: 'auto', gate: 0.6 },
    resolveIngredient: { mode: 'review-first', gate: 0.8 },
    unitSystem: { mode: 'review-first', gate: 0.8 },
  },
}
const EXTRACT = ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note'].map(
  (f) => `extract.${f}`,
)

function configCopy() {
  const path = join(dir, 'config.ts')
  const source = readFileSync(fileURLToPath(new URL('../config.ts', import.meta.url)), 'utf8')
  writeFileSync(path, source)
  return { path, source }
}

describe('canary rebaseline', () => {
  const run = async (heldout: FieldScore[], extra: string[] = []) => {
    server = await answering()
    writeFileSync(join(dir, 'heldout.json'), JSON.stringify(heldoutReport(heldout)))
    const out = io()
    const code = await canary(
      ['rebaseline', '--heldout-report', join(dir, 'heldout.json'), ...base(), ...extra],
      withUrl(server),
      out,
      { config: roleAndExtractOnly },
    )
    return { code, out }
  }
  const passing = [
    field('segment.role', 100, 99, 90, 90),
    ...EXTRACT.map((f) => field(f, 100, 80, 50, 50)),
  ]

  it('prints the old and new fingerprint and the per-stage scores, and writes nothing without --write', async () => {
    const { path, source } = configCopy()
    const { code, out } = await run(passing, ['--config-file', path])
    expect(code).toBe(0)
    expect(out.text()).toMatch(/Old fingerprint: +not baselined/)
    expect(out.text()).toMatch(/New fingerprint: +[0-9a-f]{64}/)
    expect(out.text()).toContain('segmentRole')
    expect(out.text()).toContain('extract')
    expect(readFileSync(path, 'utf8')).toBe(source)
  })

  it('refuses, and writes nothing, when an auto stage fails the pass rule', async () => {
    const { path, source } = configCopy()
    const failing = [field('segment.role', 100, 99, 90, 80), ...passing.slice(1)]
    const { code, out } = await run(failing, ['--write', '--config-file', path])
    expect(code).toBe(1)
    expect(out.text()).toMatch(/refus/i)
    expect(out.text()).toContain('segmentRole')
    expect(readFileSync(path, 'utf8')).toBe(source)
  })

  it('with --write sets the new fingerprint in the config file', async () => {
    const { path } = configCopy()
    const { code, out } = await run(passing, ['--write', '--config-file', path])
    expect(code).toBe(0)
    const fingerprint = /New fingerprint: +([0-9a-f]{64})/.exec(out.text())![1]!
    const written = readFileSync(path, 'utf8')
    expect(written).toContain(`answerFingerprint: '${fingerprint}'`)
    expect(written).toContain("extract: { mode: 'auto', gate: 0.6 }")
    expect(out.text()).toMatch(/record/i)
  })

  it('sets Extract to review-first when it misses acc@0.6 of 0.95, and still goes ahead', async () => {
    const { path } = configCopy()
    const missed = [passing[0]!, ...EXTRACT.map((f) => field(f, 100, 80, 50, 46))]
    const { code, out } = await run(missed, ['--write', '--config-file', path])
    expect(code).toBe(0)
    expect(out.text()).toMatch(/Extract.*review-first/i)
    expect(readFileSync(path, 'utf8')).toContain("extract: { mode: 'review-first', gate: 0.6 }")
  })

  it('needs the secrets and a held-out report', async () => {
    const out = io()
    expect(await canary(['rebaseline', ...base()], env, out)).toBe(2)
    expect(out.err.join('')).toContain('--heldout-report')
    const none = io()
    expect(
      await canary(['rebaseline', '--heldout-report', join(dir, 'x.json'), ...base()], {}, none),
    ).toBe(2)
    expect(none.err.join('')).toContain('CLOUDFLARE_ACCOUNT_ID')
  })
})

describe('applyRebaseline', () => {
  const source = readFileSync(fileURLToPath(new URL('../config.ts', import.meta.url)), 'utf8')
  it('replaces the fingerprint and leaves everything else as it was', () => {
    const next = applyRebaseline(source, 'c'.repeat(64), false)
    expect(next).toContain(`answerFingerprint: '${'c'.repeat(64)}'`)
    expect(next.replace('c'.repeat(64), '').length).toBeLessThan(source.length + 40)
    // A second re-baseline replaces the first.
    expect(applyRebaseline(next, 'd'.repeat(64), false)).toContain('d'.repeat(64))
    expect(applyRebaseline(next, 'd'.repeat(64), false)).not.toContain('c'.repeat(64))
  })
  it('throws when the config has no fingerprint line to replace', () => {
    expect(() => applyRebaseline('export const nothing = 1', 'c'.repeat(64), false)).toThrow()
  })
})

it('has the command wired in package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    scripts: Record<string, string>
  }
  expect(pkg.scripts.canary).toBe('node src/canary.ts')
})
