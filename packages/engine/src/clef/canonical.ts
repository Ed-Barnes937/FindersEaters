import { createHash } from 'node:crypto'
import type { ClefRequest } from '../clef.ts'

/** JSON with object keys sorted, so equal values serialise equally whatever their key order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

/**
 * The canonical request hash: SHA-256 of the canonical JSON of the request's
 * `state` and `questions`. The model id is not in it; it is a separate part of
 * the cassette key.
 */
export function requestHash(request: ClefRequest): string {
  return sha256(canonicalJson({ state: request.state, questions: request.questions }))
}

/**
 * The answer fingerprint: SHA-256 of the canonicalised choices and
 * probabilities, by question id. Anything else in an answer (the provider's own
 * `confidence`, for one) is left out: it is not a part of what the engine reads.
 */
export function answerFingerprint(answers: Record<string, unknown>): string {
  const picked: Record<string, unknown> = {}
  for (const [id, answer] of Object.entries(answers)) {
    const { choice, probabilities } = (answer ?? {}) as Record<string, unknown>
    picked[id] = { choice, probabilities }
  }
  return sha256(canonicalJson(picked))
}
