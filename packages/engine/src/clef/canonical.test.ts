import { describe, expect, it } from 'vitest'
import { answerFingerprint, canonicalJson, requestHash } from './canonical.ts'
import type { ClefRequest } from '../clef.ts'

const request: ClefRequest = {
  state: { line: '2 eggs' },
  questions: { role: { type: 'choice', instructions: 'Which?', criteria: { a: 'A', b: 'B' } } },
}

describe('canonicalJson', () => {
  it('sorts keys at every depth and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, { y: 1, x: undefined }], c: null } })).toBe(
      '{"a":{"c":null,"d":[2,{"y":1}]},"b":1}',
    )
  })
})

describe('requestHash', () => {
  it('is the SHA-256 of the canonical state and questions (known literal)', () => {
    // printf '%s' '{"questions":{"role":{"criteria":{"a":"A","b":"B"},"instructions":"Which?","type":"choice"}},"state":{"line":"2 eggs"}}' | shasum -a 256
    expect(requestHash(request)).toBe(
      'eec640a6b635534bd8f66bedde55419f3f05978b8a838eee781dcfc29fd878b7',
    )
  })

  it('does not depend on key order', () => {
    const shuffled: ClefRequest = {
      questions: {
        role: { criteria: { b: 'B', a: 'A' }, type: 'choice', instructions: 'Which?' },
      },
      state: { line: '2 eggs' },
    }
    expect(requestHash(shuffled)).toBe(requestHash(request))
  })

  it('changes when the line, the instructions or a criterion changes', () => {
    const hashes = new Set([
      requestHash(request),
      requestHash({ ...request, state: { line: '3 eggs' } }),
      requestHash({
        ...request,
        questions: {
          role: { type: 'choice', instructions: 'Which one?', criteria: { a: 'A', b: 'B' } },
        },
      }),
      requestHash({
        ...request,
        questions: {
          role: { type: 'choice', instructions: 'Which?', criteria: { a: 'A', b: 'C' } },
        },
      }),
    ])
    expect(hashes.size).toBe(4)
  })
})

describe('answerFingerprint', () => {
  const answers = {
    role: { choice: 'ingredient', probabilities: { ingredient: 0.9, note: 0.1 }, confidence: 0.5 },
  }

  it('ignores the provider confidence and key order', () => {
    const other = {
      role: {
        probabilities: { note: 0.1, ingredient: 0.9 },
        choice: 'ingredient',
        confidence: 0.99,
      },
    }
    expect(answerFingerprint(other)).toBe(answerFingerprint(answers))
  })

  it('changes when a probability or a choice changes', () => {
    const base = answerFingerprint(answers)
    expect(
      answerFingerprint({
        role: { choice: 'ingredient', probabilities: { ingredient: 0.8, note: 0.2 } },
      }),
    ).not.toBe(base)
    expect(
      answerFingerprint({
        role: { choice: 'note', probabilities: { ingredient: 0.9, note: 0.1 } },
      }),
    ).not.toBe(base)
  })

  it('is a 64 character hex digest', () => {
    expect(answerFingerprint(answers)).toMatch(/^[0-9a-f]{64}$/)
  })
})
