import { describe, expect, it } from 'vitest'
import { cardReasons, detailReasons } from './reasons.ts'
import type { Reason, Suggestion } from './types.ts'

const s = (reasons: Reason[], planEmpty = false): Suggestion => ({
  recipeId: 'r1',
  groupIndex: 0,
  score: reasons.reduce((a, r) => a + r.contribution, 0),
  reasons,
  planEmpty,
})

const overlap = (contribution: number): Reason => ({ kind: 'overlap', contribution, shared: [] })

describe('cardReasons', () => {
  it('shows the top two positive reasons, largest first', () => {
    const sug = s([
      { kind: 'favourite', contribution: 0.6 },
      overlap(0.9),
      { kind: 'effort', contribution: 0.3, value: 'easy' },
    ])
    expect(cardReasons(sug).map((r) => r.kind)).toEqual(['overlap', 'favourite'])
  })

  it('drops positives under the threshold and never shows penalties', () => {
    const sug = s([
      overlap(0.09),
      { kind: 'recently_cooked', contribution: -0.4, date: '2026-10-01' },
      { kind: 'effort', contribution: 0.1, value: 'easy' },
    ])
    expect(cardReasons(sug).map((r) => r.kind)).toEqual(['effort'])
  })

  it('honours a threshold override', () => {
    expect(cardReasons(s([overlap(0.09)]), 0.05)).toHaveLength(1)
  })

  it('falls back to fresh, carrying the planEmpty flag', () => {
    expect(cardReasons(s([overlap(0.05)], true))).toEqual([
      { kind: 'fresh', contribution: 0, planEmpty: true },
    ])
    expect(cardReasons(s([], false))).toEqual([
      { kind: 'fresh', contribution: 0, planEmpty: false },
    ])
  })

  it('does not mistake a variety-penalised recipe for a non-empty-plan fresh pick', () => {
    const sug = s([{ kind: 'variety', contribution: -0.3, shared: [] }])
    expect(cardReasons(sug)).toEqual([{ kind: 'fresh', contribution: 0, planEmpty: false }])
  })
})

describe('detailReasons', () => {
  it('returns every reason, penalties included, in the order given', () => {
    const reasons: Reason[] = [
      overlap(0.9),
      { kind: 'recently_cooked', contribution: -0.4, date: '2026-10-01' },
    ]
    expect(detailReasons(s(reasons))).toEqual(reasons)
  })
})
