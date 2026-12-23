import { afterEach, describe, expect, it } from 'vitest'
import { defaultConfig } from '../config.ts'
import type { ClefClient, ClefRequest } from '../clef.ts'
import { GoldenSet } from '../golden/index.ts'
import { goldenClef } from '../golden/golden-clef.ts'
import { formatReport } from '../golden/harness.ts'
import {
  canaryFingerprint,
  collectRequests,
  formatIssueBody,
  runCanary,
  type CanaryEntry,
} from './canary.ts'
import { envelope, json, startFakeServer, type FakeServer } from './fake-server.ts'
import { createWorkersAiClient } from './workers-ai.ts'

const entry = (hash: string, role: object): CanaryEntry => ({
  requestHash: hash,
  answers: { role },
})
const answer = { choice: 'note', probabilities: { header: 0.05, ingredient: 0.15, note: 0.8 } }

describe('canaryFingerprint', () => {
  const base = [entry('a', answer), entry('b', answer)]

  it('is a 64 character hex SHA-256', () => {
    expect(canaryFingerprint(base)).toMatch(/^[0-9a-f]{64}$/)
  })

  it('does not change when keys, options or requests come in another order', () => {
    const reordered = [
      entry('b', {
        probabilities: { note: 0.8, ingredient: 0.15, header: 0.05 },
        choice: 'note',
      }),
      entry('a', { ...answer, probabilities: { ingredient: 0.15, note: 0.8, header: 0.05 } }),
    ]
    expect(canaryFingerprint(reordered)).toBe(canaryFingerprint(base))
  })

  it('does not change with the provider confidence or other extra fields', () => {
    const extra = base.map((e) => ({
      ...e,
      answers: { role: { ...answer, confidence: 0.123 } },
    }))
    expect(canaryFingerprint(extra)).toBe(canaryFingerprint(base))
  })

  it('changes when only one probability changes', () => {
    const nudged = [
      base[0]!,
      entry('b', { ...answer, probabilities: { header: 0.05, ingredient: 0.14, note: 0.81 } }),
    ]
    expect(canaryFingerprint(nudged)).not.toBe(canaryFingerprint(base))
  })

  it('changes when a choice changes, or a request is added', () => {
    expect(canaryFingerprint([base[0]!, entry('b', { ...answer, choice: 'header' })])).not.toBe(
      canaryFingerprint(base),
    )
    expect(canaryFingerprint([...base, entry('c', answer)])).not.toBe(canaryFingerprint(base))
  })

  it('formats floats to a fixed width, so float noise below it does not matter and 0.8 is 0.800000000', () => {
    const noisy = [
      base[0]!,
      entry('b', {
        ...answer,
        probabilities: { header: 0.05, ingredient: 0.15, note: 0.8 + 1e-12 },
      }),
    ]
    expect(canaryFingerprint(noisy)).toBe(canaryFingerprint(base))
  })

  it('pins a known digest, so the serialisation cannot drift unnoticed', () => {
    expect(canaryFingerprint([entry('a', answer)])).toBe(
      'f41d0d1379cc8dd2512df4cbd3f8339784f576cd77d1d05a312b65ba20156ea9',
    )
  })
})

const golden = GoldenSet.parse({
  lines: [
    { id: 'D1', line: 'Marinade', source: 'e.com', role: 'header' },
    { id: 'D2', line: 'Salt and pepper', source: 'e.com', role: 'ingredient' },
    { id: 'H1', line: 'Heldout secret line', source: 'e.com', role: 'note', set: 'heldout' },
  ],
  recipes: [],
})

let server: FakeServer | undefined
afterEach(async () => {
  await server?.close()
  server = undefined
})

/** A fake Workers AI that answers every question with its first option, `lean` more sure each time. */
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

function liveClient(s: FakeServer): ClefClient {
  return createWorkersAiClient({
    url: `${s.origin}/accounts/SECRET-ACCOUNT/ai/run/${defaultConfig.model.id}`,
    modelId: defaultConfig.model.id,
    token: 'tok',
    accountId: 'SECRET-ACCOUNT',
    backoffMs: 1,
    retries: 0,
  })
}

describe('collectRequests', () => {
  it('builds the dev requests the engine asks, and none for held-out lines', async () => {
    const requests = await collectRequests(golden, defaultConfig)
    expect(requests.length).toBeGreaterThan(0)
    expect(JSON.stringify(requests)).not.toContain('Heldout secret line')
  })
})

describe('runCanary', () => {
  it('sends only dev requests to the server, never a held-out line', async () => {
    server = await answering()
    await runCanary({ golden, client: liveClient(server), config: defaultConfig })
    expect(server.requests.length).toBeGreaterThan(0)
    expect(JSON.stringify(server.requests.map((r) => r.body))).not.toContain('Heldout secret line')
  })

  it('reports not-baselined while the configured fingerprint is null, with the fingerprint it computed', async () => {
    server = await answering()
    const result = await runCanary({ golden, client: liveClient(server), config: defaultConfig })
    expect(result.status).toBe('not-baselined')
    expect(result.fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(result.requests).toBe(server.requests.length)
    expect(result.report.set).toBe('dev')
  })

  it('matches when the configured fingerprint is what the live answers hash to', async () => {
    server = await answering()
    const first = await runCanary({ golden, client: liveClient(server), config: defaultConfig })
    const config = {
      ...defaultConfig,
      model: { ...defaultConfig.model, answerFingerprint: first.fingerprint },
    }
    const again = await runCanary({ golden, client: liveClient(server), config })
    expect(again.status).toBe('match')
    expect(again.changed).toEqual([])
  })

  it('on a mismatch, lists the changed answers against the baseline answers', async () => {
    server = await answering(0.8)
    const baseline = liveClient(server)
    const first = await runCanary({ golden, client: baseline, config: defaultConfig })
    const config = {
      ...defaultConfig,
      model: { ...defaultConfig.model, answerFingerprint: first.fingerprint },
    }
    // The baseline answers: replay what the first run saw.
    const seen = new Map(first.entries.map((e) => [e.requestHash, e.answers]))
    const { requestHash } = await import('./canonical.ts')
    const baselineAnswers: ClefClient = {
      ask: (request: ClefRequest) => Promise.resolve(seen.get(requestHash(request))!),
    }
    await server.close()
    server = await answering(0.7)
    const drifted = await runCanary({
      golden,
      client: liveClient(server),
      config,
      baseline: baselineAnswers,
    })
    expect(drifted.status).toBe('mismatch')
    expect(drifted.changed.length).toBeGreaterThan(0)
    expect(drifted.changed[0]).toMatchObject({
      before: { probabilities: expect.any(Object) as object },
      after: { probabilities: expect.any(Object) as object },
    })
    const body = formatIssueBody(drifted)
    expect(body).toContain(first.fingerprint!)
    expect(body).toContain('segment.role')
    expect(body).toContain('0.8')
    expect(body).toContain('0.7')
    expect(body).not.toContain('SECRET-ACCOUNT')
  })

  it('is an error, with no fingerprint, when any request fails', async () => {
    server = await startFakeServer((_req, res) => json(res, 500, 'SECRET-ACCOUNT down'))
    const result = await runCanary({ golden, client: liveClient(server), config: defaultConfig })
    expect(result.status).toBe('error')
    expect(result.fingerprint).toBeNull()
    expect(result.failed).toBeGreaterThan(0)
    expect(JSON.stringify(result.errors)).not.toContain('SECRET-ACCOUNT')
  })

  it('sends nothing when the requests would go over the request budget', async () => {
    server = await answering()
    const result = await runCanary({
      golden,
      client: liveClient(server),
      config: defaultConfig,
      requestBudget: 1,
    })
    expect(result.status).toBe('over-budget')
    expect(server.requests).toHaveLength(0)
  })

  it('runs with no KB, so its report leaves resolution unknown rather than unresolved', async () => {
    const lines = GoldenSet.parse({
      lines: [
        {
          id: 'D1',
          line: '200g basmati rice',
          source: 't',
          role: 'ingredient',
          compound: 'single',
          kind: 'quantified',
          fields: {
            quantity: '200',
            unit: 'g',
            size: null,
            ingredient: 'basmati rice',
            prep: null,
            note: null,
          },
          resolve: { candidates: { rice_basmati: 'basmati rice' }, expected: 'rice_basmati' },
        },
      ],
      recipes: [],
    })
    const result = await runCanary({
      golden: lines,
      client: goldenClef(lines.lines),
      config: defaultConfig,
    })
    const resolve = result.report.fields.find((f) => f.field === 'resolve.ingredient')
    expect(result.report.runs).toEqual({ complete: 1, partial: 0 })
    expect(resolve?.byKind).toBeUndefined()
    expect(formatReport(result.report)).not.toContain('unresolved')
  })
})
