import { tieHash } from './hash.ts'
import { createScorer } from './score.ts'
import type {
  GroupCount,
  LibraryRecipe,
  Suggestion,
  SuggestContext,
  SuggestRequest,
  SuggestResult,
} from './types.ts'
import { resolveWeights, type WeightOverrides } from './weights.ts'

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** The group a skip re-picks into: the explicit one, else the only pool holding the id. */
function replacedGroup(replacing: string, explicit: number | undefined, pool: string[][]): number {
  if (explicit !== undefined) {
    if (!pool[explicit]?.includes(replacing)) {
      throw new Error(`replaceGroup ${explicit} does not hold the replaced recipe "${replacing}"`)
    }
    return explicit
  }
  const holding = pool.flatMap((ids, index) => (ids.includes(replacing) ? [index] : []))
  if (holding.length === 0) {
    throw new Error(`No group holds the replaced recipe "${replacing}"`)
  }
  if (holding.length > 1) {
    throw new Error(
      `The replaced recipe "${replacing}" is in more than one group (${holding.join(', ')}); pass replaceGroup`,
    )
  }
  return holding[0]!
}

/**
 * suggest(request, context, weights?) -> suggestions (docs/spec/suggestion-scoring.md).
 * Pure: no I/O, no clock, no randomness. The output does not depend on input ordering.
 */
export function suggest(
  request: SuggestRequest,
  context: SuggestContext,
  overrides?: WeightOverrides,
): SuggestResult {
  const scorer = createScorer(context, resolveWeights(overrides))
  const library = new Map(context.recipes.map((r) => [r.id, r]))
  const replacing = request.replace

  const skipped = new Set(request.skipped)
  const fixed = new Set(context.planRecipeIds)
  for (const id of request.pending) fixed.add(id)
  const planSet = new Set(context.planRecipeIds)
  // The set P: plan items plus every pending suggestion (except the one being replaced).
  const setIds = new Set(planSet)
  for (const id of request.pending) if (id !== replacing) setIds.add(id)
  if (replacing !== undefined) skipped.add(replacing)

  const picked: LibraryRecipe[] = []
  const suggestions: Suggestion[] = []
  const groups: GroupCount[] = []

  const slots: { groupIndex: number; count: number }[] =
    replacing === undefined
      ? request.groups.map((g, groupIndex) => ({ groupIndex, count: g.count }))
      : [{ groupIndex: replacedGroup(replacing, request.replaceGroup, context.pool), count: 1 }]

  for (const { groupIndex, count } of slots) {
    const candidates = [...new Set(context.pool[groupIndex] ?? [])]
      .sort(byId)
      .filter(
        (id) =>
          library.has(id) && !fixed.has(id) && !skipped.has(id) && !picked.some((p) => p.id === id),
      )
      .map((id) => library.get(id)!)
    groups.push({ groupIndex, asked: count, available: candidates.length })

    for (let slot = 0; slot < count; slot++) {
      const set = [...setIds]
        .sort(byId)
        .flatMap((id) => library.get(id) ?? [])
        .concat(picked)
      let best: {
        recipe: LibraryRecipe
        score: number
        reasons: Suggestion['reasons']
        hash: number
      } | null = null
      for (const c of candidates) {
        if (picked.includes(c)) continue
        const { score, reasons } = scorer.score(c, set)
        const hash = tieHash(request.planId, c.id)
        if (
          best === null ||
          score > best.score ||
          (score === best.score &&
            (hash < best.hash || (hash === best.hash && c.id < best.recipe.id)))
        ) {
          best = { recipe: c, score, reasons, hash }
        }
      }
      if (best === null) break
      picked.push(best.recipe)
      suggestions.push({
        recipeId: best.recipe.id,
        groupIndex,
        score: best.score,
        reasons: best.reasons,
        planEmpty: set.length === 0,
      })
    }
  }
  return { suggestions, groups }
}
