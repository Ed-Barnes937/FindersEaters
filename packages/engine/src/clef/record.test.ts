import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defaultConfig } from '../config.ts'
import { createReplayClient } from './cassette.ts'
import { envelope, json, startFakeServer, type FakeServer } from './fake-server.ts'
import { record, type RecordIo } from './record.ts'
import { run } from '../run.ts'
import { sourceOf } from '../testing.ts'
import { goldenLineConfig } from '../golden/index.ts'

const ACCOUNT = 'acc-SECRET-1234'
const TOKEN = 'tok-SECRET-9999'
const env = { CLOUDFLARE_ACCOUNT_ID: ACCOUNT, CLOUDFLARE_API_TOKEN: TOKEN }

let dir: string
let server: FakeServer | undefined
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'record-'))
  writeFileSync(
    join(dir, 'golden.json'),
    JSON.stringify({
      lines: [
        { id: 'D1', line: 'Marinade', source: 't', role: 'note' },
        { id: 'D2', line: 'Salt and pepper', source: 't', role: 'ingredient' },
        { id: 'D3', line: 'For the sauce:', source: 't', role: 'header' },
        { id: 'H1', line: 'Heldout line one', source: 't', role: 'note', set: 'heldout' },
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

function io(): RecordIo & { out: string[]; err: string[] } {
  const out: string[] = []
  const err: string[] = []
  return { out, err, stdout: (t) => out.push(t), stderr: (t) => err.push(t) }
}

const base = () => ['--golden', join(dir, 'golden.json'), '--out', join(dir, 'cassettes')]

function answerAll(handler = json) {
  return startFakeServer((req, res) => {
    const questions = (req.body as { questions: Record<string, { criteria: object }> }).questions
    const answers = Object.fromEntries(
      Object.entries(questions).map(([id, q]) => {
        const [a, b, c] = Object.keys(q.criteria)
        return [id, { choice: a, probabilities: { [a!]: 0.8, [b!]: 0.15, [c!]: 0.05 } }]
      }),
    )
    handler(res, 200, envelope(answers))
  })
}

describe('record --dry-run', () => {
  it('makes no network call and prints the request count and cassette paths, redacted', async () => {
    server = await answerAll()
    const out = io()
    const code = await record(
      [...base(), '--dry-run'],
      { ...env, CLEF_BASE_URL: `${server.origin}/accounts/{accountId}/ai/run/{modelId}` },
      out,
    )
    expect(code).toBe(0)
    expect(server.requests).toHaveLength(0)
    expect(existsSync(join(dir, 'cassettes'))).toBe(false)
    const text = out.out.join('')
    expect(text).toMatch(/2 requests/)
    expect(text).toContain(defaultConfig.model.id)
    expect(text).toContain(defaultConfig.framing.version)
    expect(text).toContain('[redacted]')
    expect(text).not.toContain(ACCOUNT)
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain('Heldout')
  })

  it('needs no credentials', async () => {
    const out = io()
    expect(await record([...base(), '--dry-run'], {}, out)).toBe(0)
  })
})

describe('record (live, against a local fake server)', () => {
  const withUrl = (s: FakeServer) => ({
    ...env,
    CLEF_BASE_URL: `${s.origin}/accounts/{accountId}/ai/run/{modelId}`,
  })

  it('sends requests to the base URL in CLEF_BASE_URL, so changing it changes where they go', async () => {
    server = await answerAll()
    const other = await answerAll()
    try {
      await record(
        base(),
        { ...env, CLEF_BASE_URL: `${other.origin}/x/{accountId}/{modelId}` },
        io(),
      )
      expect(server.requests).toHaveLength(0)
      expect(other.requests).toHaveLength(2)
      expect(other.requests[0]!.url).toBe(`/x/${ACCOUNT}/@cf/cloudflare/clef`)
    } finally {
      await other.close()
    }
  })

  it('defaults to the Workers AI endpoint and says so on a dry run', async () => {
    const out = io()
    await record([...base(), '--dry-run'], {}, out)
    expect(out.out.join('')).toContain(
      'https://api.cloudflare.com/client/v4/accounts/[redacted]/ai/run/@cf/cloudflare/clef',
    )
  })

  it('writes a cassette per request that replays through run()', async () => {
    server = await answerAll()
    const out = io()
    const code = await record(base(), withUrl(server), out)
    expect(code).toBe(0)
    expect(server.requests).toHaveLength(2)
    expect(server.requests[0]!.url).toBe(`/accounts/${ACCOUNT}/ai/run/@cf/cloudflare/clef`)
    expect(server.requests[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`)
    expect(server.requests[0]!.body).toMatchObject({ model: 'clef' })

    const files = readdirSync(join(dir, 'cassettes', 'v2', 'cf-cloudflare-clef', 'unbaselined'))
    expect(files).toHaveLength(2)

    const clef = createReplayClient({
      root: join(dir, 'cassettes'),
      framingVersion: defaultConfig.framing.version,
      modelId: defaultConfig.model.id,
      answerFingerprint: defaultConfig.model.answerFingerprint,
    })
    // The recorded requests are golden line runs, which are untagged.
    const output = await run(sourceOf(['Marinade']), [], {
      kb: null,
      clef,
      config: goldenLineConfig(defaultConfig),
    })
    expect(output.runStatus).toBe('complete')

    const text = out.out.join('') + out.err.join('')
    expect(text).toMatch(/recorded 2/i)
    expect(text).not.toContain(ACCOUNT)
    expect(text).not.toContain(TOKEN)
  })

  it('takes the model id from config', async () => {
    server = await answerAll()
    await record(base(), withUrl(server), io(), {
      config: { ...defaultConfig, model: { ...defaultConfig.model, id: '@cf/other/model' } },
    })
    expect(server.requests[0]!.body).toMatchObject({ model: 'model' })
    expect(server.requests[0]!.url).toContain('/ai/run/@cf/other/model')
    expect(readdirSync(join(dir, 'cassettes', 'v2'))).toEqual(['cf-other-model'])
  })

  it('exits 1 and reports, without secrets, when a request fails', async () => {
    server = await startFakeServer((_req, res) => json(res, 500, `${TOKEN} ${ACCOUNT}`))
    const out = io()
    const code = await record(base(), withUrl(server), out, { backoffMs: 1 })
    expect(code).toBe(1)
    const text = out.out.join('') + out.err.join('')
    expect(text).toMatch(/2 of 2 .*failed/i)
    expect(text).not.toContain(ACCOUNT)
    expect(text).not.toContain(TOKEN)
  })

  it.each([
    ['CLOUDFLARE_ACCOUNT_ID', { CLOUDFLARE_API_TOKEN: TOKEN }],
    ['CLOUDFLARE_API_TOKEN', { CLOUDFLARE_ACCOUNT_ID: ACCOUNT }],
  ])('exits 2 naming the missing variable %s', async (name, partial) => {
    const out = io()
    expect(await record(base(), partial, out)).toBe(2)
    expect(out.err.join('')).toContain(name)
  })
})

describe('record held-out lines', () => {
  it('refuses them without the explicit flag, even on a dry run', async () => {
    const out = io()
    expect(await record([...base(), '--set', 'heldout', '--dry-run'], env, out)).toBe(2)
    expect(out.err.join('')).toMatch(/--allow-heldout/)
  })

  it('records them with the flag', async () => {
    server = await answerAll()
    const code = await record(
      [...base(), '--set', 'heldout', '--allow-heldout'],
      { ...env, CLEF_BASE_URL: `${server.origin}/accounts/{accountId}/ai/run/{modelId}` },
      io(),
    )
    expect(code).toBe(0)
    expect(server.requests).toHaveLength(1)
    expect(JSON.stringify(server.requests[0]!.body)).toContain('Heldout line one')
  })

  it('rejects an unknown set', async () => {
    expect(await record([...base(), '--set', 'all'], env, io())).toBe(2)
  })
})

it('has the script wired in package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    scripts: Record<string, string>
  }
  expect(pkg.scripts.record).toBe('node src/record.ts')
})
