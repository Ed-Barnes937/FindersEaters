import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { ClefClient, ClefRequest } from '../clef.ts'
import { answerFingerprint, requestHash } from './canonical.ts'

/**
 * Cassettes: one recorded Clef exchange per file, keyed by framing version,
 * model id, the model's answer fingerprint (`config.model.answerFingerprint`,
 * null before the first baseline) and request hash (the path). Cassettes
 * recorded under one fingerprint are invalid under another (docs/adr/0002).
 * Each also carries the fingerprint of its own answers. Tests replay them; a
 * missing cassette fails, so CI never calls Clef.
 */
export interface CassetteKey {
  framingVersion: string
  modelId: string
  answerFingerprint: string | null
}

const UNBASELINED = 'unbaselined'
const baseline = (key: CassetteKey) => key.answerFingerprint ?? UNBASELINED

export interface CassetteStore extends CassetteKey {
  root: string
}

const Cassette = z.object({
  framingVersion: z.string(),
  modelId: z.string(),
  baselineFingerprint: z.string(),
  requestHash: z.string(),
  answerFingerprint: z.string(),
  request: z.unknown(),
  answers: z.record(z.string(), z.unknown()),
})
type Cassette = z.infer<typeof Cassette>

export class MissingCassette extends Error {
  override name = 'MissingCassette'
}

const slug = (modelId: string) => modelId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')

export function cassettePath(root: string, key: CassetteKey, request: ClefRequest): string {
  return join(
    root,
    slug(key.framingVersion),
    slug(key.modelId),
    slug(baseline(key)),
    `${requestHash(request)}.json`,
  )
}

/** Replays recorded answers. Fails on a missing or altered cassette; never calls Clef. */
export function createReplayClient(store: CassetteStore): ClefClient {
  return {
    ask(request) {
      return Promise.resolve().then(() => {
        const hash = requestHash(request)
        const path = cassettePath(store.root, store, request)
        let text: string
        try {
          text = readFileSync(path, 'utf8')
        } catch {
          throw new MissingCassette(
            `No cassette for framing ${store.framingVersion}, model ${store.modelId}, fingerprint ${baseline(store)}, request ${hash} (${path}). Record it with the record script.`,
          )
        }
        let cassette: Cassette
        try {
          cassette = Cassette.parse(JSON.parse(text))
        } catch {
          throw new Error(`The cassette ${path} is not a valid cassette`)
        }
        if (
          cassette.framingVersion !== store.framingVersion ||
          cassette.modelId !== store.modelId ||
          cassette.baselineFingerprint !== baseline(store) ||
          cassette.requestHash !== hash
        ) {
          throw new Error(`The cassette ${path} does not match its key`)
        }
        if (cassette.answerFingerprint !== answerFingerprint(cassette.answers)) {
          throw new Error(`The cassette ${path} answers do not match its answer fingerprint`)
        }
        return cassette.answers
      })
    },
  }
}

/** Asks `inner` (the live client) and writes each successful exchange as a cassette. */
export function createRecordingClient(
  inner: ClefClient,
  store: CassetteStore,
  onRecord?: (path: string) => void,
): ClefClient {
  return {
    async ask(request) {
      const answers = await inner.ask(request)
      const path = cassettePath(store.root, store, request)
      const cassette: Cassette = {
        framingVersion: store.framingVersion,
        modelId: store.modelId,
        baselineFingerprint: baseline(store),
        requestHash: requestHash(request),
        answerFingerprint: answerFingerprint(answers),
        request,
        answers,
      }
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, `${JSON.stringify(cassette, null, 2)}\n`)
      onRecord?.(path)
      return answers
    },
  }
}
