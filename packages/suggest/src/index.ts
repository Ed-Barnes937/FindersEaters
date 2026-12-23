// Suggestions (docs/spec/suggestion-scoring.md). Pure: no I/O, no clock, no randomness.
//
// Public API:
//   suggest(request, context, weights?) -> { suggestions, groups }
//     request  planId, groups (counts), pending, skipped, replace
//     context  library recipes, is-a ancestors, always-haves, plan recipe ids, reference date,
//              and `pool` (per group, the ids matching the group's query; the server fills it)
//     weights  optional overrides of DEFAULT_WEIGHTS
export { suggest } from './suggest.ts'
export { DEFAULT_WEIGHTS, resolveWeights } from './weights.ts'
export type { VarietyDimension, WeightOverrides, Weights } from './weights.ts'
export { tieHash } from './hash.ts'
export type {
  Effort,
  GroupCount,
  LibraryRecipe,
  Reason,
  RecipeTags,
  Suggestion,
  SuggestContext,
  SuggestRequest,
  SuggestResult,
} from './types.ts'
export { cardReasons, detailReasons } from './reasons.ts'
export { describeReason, renderReport } from './report.ts'
export { syntheticContext, syntheticLibrary } from './fixtures.ts'
