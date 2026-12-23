import { describe, expect, it } from 'vitest'
import { defaultConfig } from '../config.ts'
import type { FieldScore, GoldenReport } from '../golden/index.ts'
import { evaluatePassRule, stageScores } from './pass-rule.ts'

const field = (name: string, n: number, correct: number, gateN = correct, gateOk = gateN) =>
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

function report(set: 'dev' | 'heldout', fields: FieldScore[]): GoldenReport {
  return {
    set,
    lines: 100,
    recipes: 3,
    engine: {
      version: 'v',
      modelId: 'm',
      answerFingerprint: null,
      confidenceFormula: 'jev-normalised',
      framingVersion: 'v2',
    },
    runs: { complete: 100, partial: 0 },
    fields,
    misses: set === 'dev' ? [] : null,
  }
}

const EXTRACT = ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note']
const good = (set: 'dev' | 'heldout') =>
  report(set, [
    field('segment.role', 100, 99, 90, 90),
    field('segment.structure', 100, 50, 50, 40),
    field('classify.kind', 100, 97, 90, 90),
    ...EXTRACT.map((f) => field(`extract.${f}`, 100, 80, 50, 50)),
    field('resolve.ingredient', 100, 96, 70, 70),
    field('resolve.unit_system', 10, 10, 5, 5),
  ])

describe('stageScores', () => {
  it('pools the six extract fields into one stage and gives accuracy and acc@gate', () => {
    const scores = stageScores(good('dev'))
    expect(scores.segmentRole).toMatchObject({ n: 100, accuracy: 0.99 })
    expect(scores.segmentRole.atGate).toEqual({ n: 90, correct: 90, accuracy: 1 })
    expect(scores.extract).toMatchObject({ n: 600, accuracy: 0.8 })
  })

  it('reports acc@gate as null when no answer reached the gate', () => {
    const none = report('dev', [field('segment.role', 10, 10, 0, 0)])
    expect(stageScores(none).segmentRole.atGate.accuracy).toBeNull()
  })
})

describe('evaluatePassRule', () => {
  it('passes when every auto stage is within 5 points of dev and acc@gate is at least 0.95, Extract at acc@0.6', () => {
    const verdict = evaluatePassRule(good('dev'), good('heldout'), defaultConfig)
    // Extract acc@gate 1.00 here, so it holds; segment structure is review-first and not judged.
    expect(verdict.refused).toBe(false)
    expect(verdict.stages.find((s) => s.stage === 'segmentStructure')).toMatchObject({
      judged: false,
    })
    expect(verdict.extractToReviewFirst).toBe(false)
  })

  it('refuses when an auto stage drops more than 5 points under dev', () => {
    const held = good('heldout')
    held.fields = held.fields.map((f) =>
      f.field === 'classify.kind' ? field('classify.kind', 100, 90, 90, 90) : f,
    )
    const verdict = evaluatePassRule(good('dev'), held, defaultConfig)
    expect(verdict.refused).toBe(true)
    expect(verdict.stages.find((s) => s.stage === 'classifyKind')).toMatchObject({ pass: false })
  })

  it('refuses when an auto stage acc@gate is below 0.95', () => {
    const held = good('heldout')
    held.fields = held.fields.map((f) =>
      f.field === 'resolve.ingredient' ? field('resolve.ingredient', 100, 96, 70, 65) : f,
    )
    expect(evaluatePassRule(good('dev'), held, defaultConfig).refused).toBe(true)
  })

  it('holds Extract to acc@0.6 of 0.95 instead of raw accuracy, and sets review-first when missed', () => {
    const held = good('heldout')
    // Raw accuracy 0.80 against dev 0.97 would fail the rule, but Extract is judged on acc@0.6 only.
    const dev = good('dev')
    dev.fields = dev.fields.map((f) =>
      f.field.startsWith('extract.') ? field(f.field, 100, 97, 50, 50) : f,
    )
    const holds = evaluatePassRule(dev, held, defaultConfig)
    expect(holds.refused).toBe(false)
    expect(holds.extractToReviewFirst).toBe(false)

    held.fields = held.fields.map((f) =>
      f.field.startsWith('extract.') ? field(f.field, 100, 80, 50, 46) : f,
    )
    const missed = evaluatePassRule(dev, held, defaultConfig)
    // A missed Extract does not refuse the re-baseline: it is set to review-first.
    expect(missed.refused).toBe(false)
    expect(missed.extractToReviewFirst).toBe(true)
  })

  it('refuses when an auto stage has no held-out answers to judge', () => {
    const held = good('heldout')
    held.fields = held.fields.filter((f) => f.field !== 'segment.role')
    expect(evaluatePassRule(good('dev'), held, defaultConfig).refused).toBe(true)
  })
})
