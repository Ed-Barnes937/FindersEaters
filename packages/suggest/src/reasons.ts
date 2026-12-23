import type { Reason, Suggestion } from './types.ts'
import { DEFAULT_WEIGHTS } from './weights.ts'

/**
 * The reasons a card shows (spec section 5): the top two positive reasons at or above the
 * threshold, largest first; otherwise the `fresh` reason, which carries the planEmpty flag.
 */
export function cardReasons(
  suggestion: Suggestion,
  threshold: number = DEFAULT_WEIGHTS.reasonThreshold,
): Reason[] {
  const top = suggestion.reasons
    .map((reason, index) => ({ reason, index }))
    .filter(({ reason }) => reason.contribution >= threshold)
    .sort((a, b) => b.reason.contribution - a.reason.contribution || a.index - b.index)
    .slice(0, 2)
    .map(({ reason }) => reason)
  if (top.length > 0) return top
  return [{ kind: 'fresh', contribution: 0, planEmpty: suggestion.planEmpty }]
}

/** The "why this?" view: every reason, penalties included (the sign is the contribution's). */
export function detailReasons(suggestion: Suggestion): Reason[] {
  return [...suggestion.reasons]
}
