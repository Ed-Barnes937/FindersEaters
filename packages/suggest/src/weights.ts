export type VarietyDimension = 'protein' | 'carb' | 'cuisine' | 'method'

/** Every tunable number of the scoring, in one place (spec section 4). */
export type Weights = {
  overlap: number
  favourite: number
  effort: number
  recentlyCooked: number
  variety: number
  overlapCap: number
  gapDays: number
  varietyDimensions: Record<VarietyDimension, number>
  /** A card shows a reason only at or above this contribution (used by part 2). */
  reasonThreshold: number
}

export type WeightOverrides = Partial<Omit<Weights, 'varietyDimensions'>> & {
  varietyDimensions?: Partial<Record<VarietyDimension, number>>
}

export const DEFAULT_WEIGHTS: Weights = {
  overlap: 1.0,
  favourite: 0.6,
  effort: 0.3,
  recentlyCooked: 0.5,
  variety: 1.0,
  overlapCap: 1.5,
  gapDays: 28,
  varietyDimensions: { protein: 0.3, carb: 0.3, cuisine: 0.25, method: 0.15 },
  reasonThreshold: 0.1,
}

export function resolveWeights(overrides?: WeightOverrides): Weights {
  return {
    ...DEFAULT_WEIGHTS,
    ...overrides,
    varietyDimensions: { ...DEFAULT_WEIGHTS.varietyDimensions, ...overrides?.varietyDimensions },
  }
}
