import { describe, expect, it } from 'vitest'
import { defaultConfig, engineVersion, type EngineConfig } from './config.ts'
import { reviewFlag, type ModelDecision } from './ladder.ts'

const decided: ModelDecision<string> = {
  source: 'model',
  value: 'a',
  answer: 'a',
  confidence: 0.7,
  alternatives: [{ value: 'b', probability: 0.3 }],
}
const target = { kind: 'line', line: 0, field: 'quantity' } as never

describe('stage modes in config (docs/spec/engine-pipeline.md section 4)', () => {
  it('ships the held-out verdicts, one mode and gate per question', () => {
    expect(defaultConfig.questions).toEqual({
      segmentRole: { mode: 'auto', gate: 0.8 },
      segmentStructure: { mode: 'review-first', gate: 0.8 },
      classifyKind: { mode: 'auto', gate: 0.8 },
      extract: { mode: 'auto', gate: 0.6 },
      resolveIngredient: { mode: 'auto', gate: 0.8 },
      unitSystem: { mode: 'auto', gate: 0.8 },
    })
    // Tags go per dimension: cuisine and method passed, effort is a suggestion only.
    expect(defaultConfig.tagModes).toEqual({
      cuisine: { mode: 'auto', gate: 0.8 },
      method: { mode: 'auto', gate: 0.8 },
      effort: { mode: 'review-first', gate: 0.8 },
    })
  })

  it('configures segment role and structure separately', () => {
    const flipped: EngineConfig = {
      ...defaultConfig,
      questions: { ...defaultConfig.questions, segmentRole: { mode: 'review-first', gate: 0.8 } },
    }
    expect(flipped.questions.segmentStructure).toEqual(defaultConfig.questions.segmentStructure)
    expect(flipped.questions.segmentRole.mode).not.toBe(defaultConfig.questions.segmentRole.mode)
  })

  it('flips Extract back to review-first by config alone: behaviour and engine version follow', () => {
    const reverted: EngineConfig = {
      ...defaultConfig,
      questions: { ...defaultConfig.questions, extract: { mode: 'review-first', gate: 0.6 } },
    }
    // 0.7 clears the 0.6 gate: silent under auto, flagged under review-first.
    expect(reviewFlag(decided, defaultConfig.questions.extract, target)).toBeNull()
    expect(reviewFlag(decided, reverted.questions.extract, target)?.code).toBe('review_first')
    // And below the gate under auto: a low_confidence flag.
    expect(
      reviewFlag({ ...decided, confidence: 0.5 }, defaultConfig.questions.extract, target)?.code,
    ).toBe('low_confidence')
    expect(engineVersion(reverted)).not.toBe(engineVersion(defaultConfig))
  })
})
