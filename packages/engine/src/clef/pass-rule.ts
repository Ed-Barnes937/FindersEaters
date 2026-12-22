import type { EngineConfig } from '../config.ts'
import type { FieldScore, GoldenReport } from '../golden/index.ts'

/**
 * The golden pass rule (docs/research/golden-set.md, "v2 holds"), as the
 * canary's re-baseline applies it: for each stage in `auto` mode, held-out
 * accuracy within 5 points of the stage's dev accuracy, and acc@gate at least
 * 0.95. Extract is `auto` at 0.6 by owner decision despite failing that rule;
 * it is held instead to acc@0.6 of at least 0.95 (docs/spec/engine-pipeline.md
 * section 4), and a miss sets it to `review-first` instead of refusing.
 * `review-first` stages are not judged.
 */
export type Stage = keyof EngineConfig['questions']

const STAGE_FIELDS: Record<Stage, string[]> = {
  segmentRole: ['segment.role'],
  segmentStructure: ['segment.structure'],
  classifyKind: ['classify.kind'],
  extract: [
    'extract.quantity',
    'extract.unit',
    'extract.size',
    'extract.ingredient',
    'extract.prep',
    'extract.note',
  ],
  resolveIngredient: ['resolve.ingredient'],
  unitSystem: ['resolve.unit_system'],
}
export const STAGES = Object.keys(STAGE_FIELDS) as Stage[]

export interface StageScore {
  n: number
  correct: number
  accuracy: number | null
  atGate: { n: number; correct: number; accuracy: number | null }
}

const ratio = (correct: number, n: number) => (n === 0 ? null : correct / n)

export function stageScores(report: GoldenReport): Record<Stage, StageScore> {
  const byField = new Map<string, FieldScore>(report.fields.map((f) => [f.field, f]))
  return Object.fromEntries(
    STAGES.map((stage) => {
      const fields = STAGE_FIELDS[stage].flatMap((name) => byField.get(name) ?? [])
      const sum = (pick: (f: FieldScore) => number) => fields.reduce((t, f) => t + pick(f), 0)
      const n = sum((f) => f.n)
      const correct = sum((f) => f.correct)
      const gateN = sum((f) => f.atGate.n)
      const gateCorrect = sum((f) => f.atGate.correct)
      const score: StageScore = {
        n,
        correct,
        accuracy: ratio(correct, n),
        atGate: { n: gateN, correct: gateCorrect, accuracy: ratio(gateCorrect, gateN) },
      }
      return [stage, score]
    }),
  ) as Record<Stage, StageScore>
}

export const MAX_DROP = 0.05
export const MIN_ACC_AT_GATE = 0.95
// Scores are ratios of integers; allow float noise at the exact boundary.
const EPS = 1e-9

export interface StageVerdict {
  stage: Stage
  /** False for a `review-first` stage: not judged. */
  judged: boolean
  pass: boolean
  dev: StageScore
  heldout: StageScore
  reason: string
}

export interface PassRuleVerdict {
  stages: StageVerdict[]
  /** An auto stage other than Extract failed: the re-baseline must not go ahead. */
  refused: boolean
  /** Extract missed acc@0.6 of 0.95: the re-baseline sets it to `review-first`. */
  extractToReviewFirst: boolean
}

const fmt = (value: number | null) => (value === null ? 'none' : value.toFixed(2))

export function evaluatePassRule(
  dev: GoldenReport,
  heldout: GoldenReport,
  config: EngineConfig,
): PassRuleVerdict {
  const devScores = stageScores(dev)
  const heldScores = stageScores(heldout)
  const stages = STAGES.map((stage): StageVerdict => {
    const base = { stage, dev: devScores[stage], heldout: heldScores[stage] }
    const mode = config.questions[stage]
    if (mode.mode !== 'auto') return { ...base, judged: false, pass: true, reason: 'review-first' }
    const held = heldScores[stage]
    const gateAcc = held.atGate.accuracy
    if (held.n === 0 || held.accuracy === null) {
      return { ...base, judged: true, pass: false, reason: 'no held-out answers to judge' }
    }
    const gateOk = gateAcc !== null && gateAcc >= MIN_ACC_AT_GATE - EPS
    const gateText = `acc@${mode.gate} ${fmt(gateAcc)} (need ${MIN_ACC_AT_GATE})`
    if (stage === 'extract') {
      return { ...base, judged: true, pass: gateOk, reason: gateText }
    }
    const devAcc = devScores[stage].accuracy
    const dropOk = devAcc !== null && held.accuracy >= devAcc - MAX_DROP - EPS
    const dropText = `held-out ${fmt(held.accuracy)} against dev ${fmt(devAcc)} (down at most ${MAX_DROP})`
    return {
      ...base,
      judged: true,
      pass: dropOk && gateOk,
      reason: `${dropText}; ${gateText}`,
    }
  })
  const failed = stages.filter((s) => s.judged && !s.pass)
  return {
    stages,
    refused: failed.some((s) => s.stage !== 'extract'),
    extractToReviewFirst: failed.some((s) => s.stage === 'extract'),
  }
}
