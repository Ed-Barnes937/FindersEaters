import { afterEach, describe, expect, it } from 'vitest'
import { ClefRequestError, createWorkersAiClient, type WorkersAiOptions } from './workers-ai.ts'
import { envelope, json, startFakeServer, type FakeServer, type Handler } from './fake-server.ts'
import type { ClefRequest } from '../clef.ts'

const ACCOUNT = 'acc1234secretaccount'
const TOKEN = 'tok-SECRET-5678'
const answer = { choice: 'ingredient', probabilities: { ingredient: 0.9, note: 0.1 } }
const request: ClefRequest = {
  state: { line: '2 eggs' },
  questions: {
    role: { type: 'choice', instructions: 'Which?', criteria: { ingredient: 'I', note: 'N' } },
  },
}

let server: FakeServer | undefined
afterEach(async () => {
  await server?.close()
  server = undefined
})

async function setup(handler: Handler, options: Partial<WorkersAiOptions> = {}) {
  server = await startFakeServer(handler)
  const logs: string[] = []
  const client = createWorkersAiClient({
    url: `${server.origin}/client/v4/accounts/${ACCOUNT}/ai/run/@cf/test/model`,
    modelId: '@cf/test/model',
    token: TOKEN,
    accountId: ACCOUNT,
    backoffMs: 1,
    log: (line) => logs.push(line),
    ...options,
  })
  return { client, logs, server }
}

const ok: Handler = (_req, res) => json(res, 200, envelope({ role: answer }))

describe('request', () => {
  it('posts the systemone body with the short model name and the bearer token', async () => {
    const { client, server } = await setup(ok)
    await client.ask(request)
    const seen = server.requests[0]!
    expect(seen.method).toBe('POST')
    expect(seen.url).toBe(`/client/v4/accounts/${ACCOUNT}/ai/run/@cf/test/model`)
    expect(seen.headers.authorization).toBe(`Bearer ${TOKEN}`)
    // The body carries the short name (after the last slash); the path carries the full id.
    expect(seen.body).toEqual({ ...request, model: 'model' })
  })

  it('takes the URL and the model id from its options, not constants', async () => {
    const first = await setup(ok, { modelId: '@cf/x/model-a' })
    await first.client.ask(request)
    expect(first.server.requests[0]!.body).toMatchObject({ model: 'model-a' })
    await first.server.close()

    const second = await setup(ok, { modelId: 'model-b' })
    await second.client.ask(request)
    expect(second.server.requests[0]!.body).toMatchObject({ model: 'model-b' })
    expect(second.server.requests[0]!.url).toContain('/ai/run/')
  })
})

describe('envelope', () => {
  it('returns the answers inside result', async () => {
    const { client } = await setup(ok)
    await expect(client.ask(request)).resolves.toEqual({ role: answer })
  })

  it('fails on success false and reports the errors', async () => {
    const { client } = await setup((_req, res) =>
      json(
        res,
        200,
        JSON.stringify({
          result: null,
          success: false,
          errors: [{ code: 1001, message: 'model exploded' }],
          messages: [],
        }),
      ),
    )
    await expect(client.ask(request)).rejects.toThrow(/model exploded/)
  })

  it('fails on a non-JSON error page', async () => {
    const { client } = await setup((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html>Bad gateway</html>')
    })
    await expect(client.ask(request)).rejects.toThrow(/not JSON/)
  })

  it('fails on JSON that is not an envelope', async () => {
    const { client } = await setup((_req, res) => json(res, 200, '{"hello":1}'))
    await expect(client.ask(request)).rejects.toThrow(/envelope/)
  })

  it('passes a provider confidence field through untouched: the engine never reads it', async () => {
    const { client } = await setup((_req, res) =>
      json(res, 200, envelope({ role: { ...answer, confidence: 0.01 } })),
    )
    const got = await client.ask(request)
    expect((got.role as { confidence: number }).confidence).toBe(0.01)
  })
})

describe('retries', () => {
  it.each([429, 500, 502, 503, 529])('retries a %i and then succeeds', async (status) => {
    const { client, server } = await setup((_req, res, n) =>
      n < 3 ? json(res, status, '{"errors":[]}') : json(res, 200, envelope({ role: answer })),
    )
    await expect(client.ask(request)).resolves.toEqual({ role: answer })
    expect(server.requests).toHaveLength(3)
  })

  it('gives up after 2 retries', async () => {
    const { client, server } = await setup((_req, res) => json(res, 503, '<html>down</html>'))
    await expect(client.ask(request)).rejects.toThrow(/503/)
    expect(server.requests).toHaveLength(3)
  })

  it.each([400, 401, 403, 404, 422])('does not retry a %i', async (status) => {
    const { client, server } = await setup((_req, res) => json(res, status, '{}'))
    await expect(client.ask(request)).rejects.toThrow(String(status))
    expect(server.requests).toHaveLength(1)
  })

  it('does not retry success false', async () => {
    const { client, server } = await setup((_req, res) =>
      json(res, 200, JSON.stringify({ result: null, success: false, errors: [], messages: [] })),
    )
    await expect(client.ask(request)).rejects.toThrow()
    expect(server.requests).toHaveLength(1)
  })

  it('retries a dropped connection', async () => {
    const { client, server } = await setup((req, res, n) => {
      if (n === 1) res.socket?.destroy()
      else json(res, 200, envelope({ role: answer }))
      void req
    })
    await expect(client.ask(request)).resolves.toEqual({ role: answer })
    expect(server.requests).toHaveLength(2)
  })

  it('backs off between attempts', async () => {
    const { client, server } = await setup((_req, res) => json(res, 503, '{}'), { backoffMs: 40 })
    const start = Date.now()
    await expect(client.ask(request)).rejects.toThrow()
    // 40 ms then 80 ms
    expect(Date.now() - start).toBeGreaterThanOrEqual(110)
    expect(server.requests).toHaveLength(3)
  })
})

describe('timeout', () => {
  it('abandons a request that takes longer than the timeout and retries it', async () => {
    const { client, server } = await setup(
      (_req, res, n) => {
        if (n > 1) json(res, 200, envelope({ role: answer }))
      },
      { timeoutMs: 100 },
    )
    await expect(client.ask(request)).resolves.toEqual({ role: answer })
    expect(server.requests).toHaveLength(2)
  })

  it('fails when every attempt times out', async () => {
    const { client } = await setup(() => undefined, { timeoutMs: 50, retries: 1 })
    await expect(client.ask(request)).rejects.toThrow(/timed out/)
  })

  it('defaults to about 5 seconds', async () => {
    const { client } = await setup(ok)
    expect(client.timeoutMs).toBe(5000)
  })
})

describe('connections', () => {
  it('keeps connections alive between requests', async () => {
    const { client, server } = await setup(ok)
    for (let i = 0; i < 20; i += 1) await client.ask(request)
    expect(server.requests).toHaveLength(20)
    // Without keep-alive this would be 20 sockets; the pool may open a spare one.
    expect(server.connections()).toBeLessThanOrEqual(2)
  })
})

describe('concurrency', () => {
  it('never has more than 8 requests in flight, and finishes them all', async () => {
    // A barrier: the first 8 requests are held until all 8 are in flight, then
    // given a moment for a ninth to (wrongly) arrive. No timing guess decides
    // whether 8 are reached.
    let arrived = 0
    let open!: () => void
    const barrier = new Promise<void>((resolve) => (open = resolve))
    const { client, server } = await setup(async (_req, res) => {
      arrived += 1
      if (arrived <= 8) {
        if (arrived === 8) setTimeout(open, 20)
        await barrier
      }
      json(res, 200, envelope({ role: answer }))
    })
    const results = await Promise.all(Array.from({ length: 30 }, () => client.ask(request)))
    expect(results).toHaveLength(30)
    expect(server.requests).toHaveLength(30)
    expect(server.maxInFlight()).toBeLessThanOrEqual(8)
    expect(server.maxInFlight()).toBe(8)
  })
})

describe('budget', () => {
  it('rejects by the budget when the server never answers, and starts no retry after it', async () => {
    const { client, server } = await setup(() => undefined, {
      budgetMs: 300,
      timeoutMs: 5000,
      retries: 5,
      backoffMs: 1,
    })
    const started = Date.now()
    const error = await client.ask(request).then(
      () => null,
      (e: unknown) => e,
    )
    const took = Date.now() - started
    expect(error).toBeInstanceOf(ClefRequestError)
    expect(took).toBeGreaterThanOrEqual(250)
    expect(took).toBeLessThan(1000)
    const count = server.requests.length
    await new Promise((r) => setTimeout(r, 150))
    expect(server.requests).toHaveLength(count)
  })

  it('stops retrying once the next backoff would pass the deadline', async () => {
    const { client, server } = await setup((_req, res) => json(res, 503, '{}'), {
      budgetMs: 100,
      retries: 10,
      backoffMs: 60,
    })
    const started = Date.now()
    await expect(client.ask(request)).rejects.toBeInstanceOf(ClefRequestError)
    expect(Date.now() - started).toBeLessThan(400)
    expect(server.requests.length).toBeLessThan(4)
  })

  it('does not limit the attempt without a budget', async () => {
    const { client } = await setup(ok)
    await expect(client.ask(request)).resolves.toEqual({ role: answer })
  })
})

describe('base URL', () => {
  it('builds the URL from a template, so changing the template changes where requests go', async () => {
    const a = await startFakeServer(ok)
    const b = await startFakeServer(ok)
    try {
      const make = (origin: string) =>
        createWorkersAiClient({
          urlTemplate: `${origin}/t/{accountId}/{modelId}`,
          modelId: '@cf/test/model',
          token: TOKEN,
          accountId: ACCOUNT,
        })
      await make(a.origin).ask(request)
      await make(b.origin).ask(request)
      expect(a.requests).toHaveLength(1)
      expect(b.requests[0]!.url).toBe(`/t/${ACCOUNT}/@cf/test/model`)
    } finally {
      await a.close()
      await b.close()
    }
  })
})

describe('secrets', () => {
  const failures: [string, Handler][] = [
    ['an HTTP error', (_req, res) => json(res, 500, `oops ${TOKEN} ${ACCOUNT}`)],
    [
      'success false echoing them',
      (_req, res) =>
        json(
          res,
          200,
          JSON.stringify({
            result: null,
            success: false,
            errors: [{ code: 1, message: `bad ${TOKEN} for ${ACCOUNT}` }],
            messages: [],
          }),
        ),
    ],
    [
      'a non-JSON page echoing them',
      (_req, res) => json(res, 200, `<html>${TOKEN} ${ACCOUNT}</html>`),
    ],
    ['a dropped connection', (_req, res) => void res.socket?.destroy()],
  ]
  it.each(failures)('never appear in the error or the logs for %s', async (_name, handler) => {
    const { client, logs } = await setup(handler)
    const error = await client.ask(request).then(
      () => null,
      (e: unknown) => e as Error,
    )
    expect(error).toBeInstanceOf(Error)
    const everything = [
      error!.message,
      error!.stack ?? '',
      JSON.stringify(error!.cause ?? ''),
      ...logs,
    ].join('\n')
    expect(everything).not.toContain(ACCOUNT)
    expect(everything).not.toContain(TOKEN)
    expect(logs.length).toBeGreaterThan(0)
  })

  it('never appear in the log of a success either', async () => {
    const { client, logs } = await setup(ok)
    await client.ask(request)
    expect(logs.join('\n')).not.toContain(ACCOUNT)
    expect(logs.join('\n')).not.toContain(TOKEN)
  })
})
