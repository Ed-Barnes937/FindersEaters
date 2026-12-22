import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ClefClient, ClefRequest } from '../clef.ts'
import { answerFingerprint, requestHash } from './canonical.ts'
import {
  cassettePath,
  createRecordingClient,
  createReplayClient,
  MissingCassette,
} from './cassette.ts'

const request: ClefRequest = {
  state: { line: '2 eggs' },
  questions: { role: { type: 'choice', instructions: 'Which?', criteria: { a: 'A', b: 'B' } } },
}
const answers = { role: { choice: 'a', probabilities: { a: 0.9, b: 0.1 }, confidence: 0.3 } }
const key = { framingVersion: 'v2', modelId: '@cf/cloudflare/clef', answerFingerprint: null }
const FP_A = 'a'.repeat(64)
const FP_B = 'b'.repeat(64)

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cassettes-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const live: ClefClient = { ask: () => Promise.resolve(answers) }

describe('cassette path', () => {
  it('is keyed by framing version, model id, answer fingerprint and request hash', () => {
    const path = cassettePath(root, key, request)
    expect(path).toBe(
      join(root, 'v2', 'cf-cloudflare-clef', 'unbaselined', `${requestHash(request)}.json`),
    )
    expect(cassettePath(root, { ...key, answerFingerprint: FP_A }, request)).toBe(
      join(root, 'v2', 'cf-cloudflare-clef', FP_A, `${requestHash(request)}.json`),
    )
    expect(cassettePath(root, { ...key, framingVersion: 'v3' }, request)).not.toBe(path)
    expect(cassettePath(root, { ...key, modelId: 'other' }, request)).not.toBe(path)
  })
})

describe('recording client', () => {
  it('passes the live answers through and writes a cassette with the fingerprint', async () => {
    const client = createRecordingClient(live, { root, ...key })
    await expect(client.ask(request)).resolves.toEqual(answers)
    const files = readdirSync(join(root, 'v2', 'cf-cloudflare-clef', 'unbaselined'))
    expect(files).toEqual([`${requestHash(request)}.json`])
    const cassette: unknown = JSON.parse(readFileSync(cassettePath(root, key, request), 'utf8'))
    expect(cassette).toMatchObject({
      framingVersion: 'v2',
      modelId: '@cf/cloudflare/clef',
      baselineFingerprint: 'unbaselined',
      requestHash: requestHash(request),
      answerFingerprint: answerFingerprint(answers),
      request,
      answers,
    })
  })

  it('writes nothing when the live call fails', async () => {
    const client = createRecordingClient(
      { ask: () => Promise.reject(new Error('down')) },
      { root, ...key },
    )
    await expect(client.ask(request)).rejects.toThrow('down')
    expect(readdirSync(root)).toEqual([])
  })
})

describe('replay client', () => {
  it('replays what the recording client wrote', async () => {
    await createRecordingClient(live, { root, ...key }).ask(request)
    await expect(createReplayClient({ root, ...key }).ask(request)).resolves.toEqual(answers)
  })

  it('fails on a missing cassette, naming the request hash', async () => {
    const client = createReplayClient({ root, ...key })
    const error = await client.ask(request).then(
      () => null,
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(MissingCassette)
    expect((error as Error).message).toContain(requestHash(request))
  })

  it('fails when only a cassette for another framing version or model exists', async () => {
    await createRecordingClient(live, { root, ...key }).ask(request)
    await expect(
      createReplayClient({ root, ...key, framingVersion: 'v3' }).ask(request),
    ).rejects.toThrow(MissingCassette)
    await expect(
      createReplayClient({ root, ...key, modelId: 'other' }).ask(request),
    ).rejects.toThrow(MissingCassette)
  })

  it('fails when the answer fingerprint differs: A against B, and set against null', async () => {
    const a = { root, ...key, answerFingerprint: FP_A }
    await createRecordingClient(live, a).ask(request)
    await expect(createReplayClient(a).ask(request)).resolves.toEqual(answers)
    await expect(
      createReplayClient({ ...a, answerFingerprint: FP_B }).ask(request),
    ).rejects.toThrow(MissingCassette)
    await expect(
      createReplayClient({ ...a, answerFingerprint: null }).ask(request),
    ).rejects.toThrow(MissingCassette)
    await createRecordingClient(live, { root, ...key }).ask(request)
    await expect(
      createReplayClient({ root, ...key, answerFingerprint: FP_A }).ask(request),
    ).resolves.toEqual(answers)
    await expect(
      createReplayClient({ root, ...key, answerFingerprint: FP_B }).ask(request),
    ).rejects.toThrow(MissingCassette)
  })

  it('fails when a cassette was moved under another fingerprint', async () => {
    const a = { root, ...key, answerFingerprint: FP_A }
    await createRecordingClient(live, a).ask(request)
    const from = cassettePath(root, a, request)
    const to = cassettePath(root, { ...a, answerFingerprint: FP_B }, request)
    mkdirSync(dirname(to), { recursive: true })
    renameSync(from, to)
    await expect(
      createReplayClient({ ...a, answerFingerprint: FP_B }).ask(request),
    ).rejects.toThrow(/does not match its key/)
  })

  it('fails when the request changed by one character', async () => {
    await createRecordingClient(live, { root, ...key }).ask(request)
    const changed = { ...request, state: { line: '2 eggs ' } }
    await expect(createReplayClient({ root, ...key }).ask(changed)).rejects.toThrow(MissingCassette)
  })

  it('fails when a cassette was edited so its answers no longer match the fingerprint', async () => {
    await createRecordingClient(live, { root, ...key }).ask(request)
    const path = cassettePath(root, key, request)
    const cassette = JSON.parse(readFileSync(path, 'utf8')) as {
      answers: { role: { probabilities: { a: number } } }
    }
    cassette.answers.role.probabilities.a = 0.5
    writeFileSync(path, JSON.stringify(cassette))
    await expect(createReplayClient({ root, ...key }).ask(request)).rejects.toThrow(/fingerprint/)
  })

  it('fails on a cassette that is not valid', async () => {
    await createRecordingClient(live, { root, ...key }).ask(request)
    writeFileSync(cassettePath(root, key, request), 'not json')
    await expect(createReplayClient({ root, ...key }).ask(request)).rejects.toThrow(/cassette/)
  })
})
