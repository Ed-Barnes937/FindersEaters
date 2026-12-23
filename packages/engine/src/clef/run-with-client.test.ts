import { afterEach, describe, expect, it } from 'vitest'
import { confidence, defaultConfig, run, type ClefQuestion } from '../index.ts'
import { sourceOf, testDeps } from '../testing.ts'
import { envelope, json, startFakeServer, type FakeServer } from './fake-server.ts'
import { createWorkersAiClient } from './workers-ai.ts'

let server: FakeServer | undefined
afterEach(async () => {
  await server?.close()
  server = undefined
})

async function clientFor(handler: Parameters<typeof startFakeServer>[0], timeoutMs = 5000) {
  server = await startFakeServer(handler)
  return createWorkersAiClient({
    url: `${server.origin}/client/v4/accounts/acc/ai/run/${defaultConfig.model.id}`,
    modelId: defaultConfig.model.id,
    token: 'tok',
    accountId: 'acc',
    backoffMs: 1,
    timeoutMs,
  })
}

describe('run() with the Workers AI client against a fake server', () => {
  it('computes confidence from the probabilities and ignores the provider confidence', async () => {
    const clef = await clientFor((req, res) => {
      const questions = (req.body as { questions: Record<string, ClefQuestion> }).questions
      const answers = Object.fromEntries(
        Object.entries(questions).map(([id, q]): [string, unknown] => {
          // A tag value's Noul: a probability of yes.
          if (q.type === 'noul') return [id, { noul: 0.9, confidence: 0.999 }]
          const [first, ...rest] = Object.keys(q.criteria)
          const probabilities = { [first!]: 0.7, [rest[0]!]: 0.2, [rest[1]!]: 0.1 }
          // The provider's confidence disagrees wildly with the probabilities.
          return [id, { choice: first, probabilities, confidence: 0.999 }]
        }),
      )
      json(res, 200, envelope(answers))
    })
    const output = await run(sourceOf(['Marinade']), [], testDeps({ clef }))

    expect(output.runStatus).toBe('complete')
    const role = output.lines[0]!.role
    expect(role.source).toBe('model')
    if (role.source !== 'model') throw new Error('unreachable')
    expect(role.confidence).toBeCloseTo(confidence('jev-normalised', 0.7, 3), 10)
    expect(role.confidence).toBeCloseTo(0.55, 10)
    expect(role.alternatives.map((a) => a.probability)).toEqual([0.2, 0.1])
  })

  it.each([
    [
      'HTTP 503 after the retries',
      (res: Parameters<Parameters<typeof startFakeServer>[0]>[1]) => json(res, 503, '{}'),
    ],
    [
      'HTTP 429 over budget',
      (res: Parameters<Parameters<typeof startFakeServer>[0]>[1]) => json(res, 429, '{}'),
    ],
    [
      'success false',
      (res: Parameters<Parameters<typeof startFakeServer>[0]>[1]) =>
        json(res, 200, JSON.stringify({ result: null, success: false, errors: [], messages: [] })),
    ],
  ])('is a partial run, not an error, on %s', async (_name, fail) => {
    const clef = await clientFor((_req, res) => fail(res))
    const output = await run(sourceOf(['Marinade', 'For the sauce:']), [], testDeps({ clef }))

    expect(output.runStatus).toBe('partial')
    expect(output.flags).toEqual([])
    expect(output.lines.map((l) => l.role)).toEqual([
      { source: null, value: null },
      { source: 'rule', value: 'header' },
    ])
  })

  it('is a partial run when Clef never answers within the timeout', async () => {
    const clef = await clientFor(() => undefined, 40)
    const output = await run(sourceOf(['Marinade']), [], testDeps({ clef }))
    expect(output.runStatus).toBe('partial')
  })

  it('is a partial run when the server is gone', async () => {
    const clef = await clientFor((_req, res) => json(res, 200, envelope({})))
    await server!.close()
    const output = await run(sourceOf(['Marinade']), [], testDeps({ clef }))
    expect(output.runStatus).toBe('partial')
  })
})
