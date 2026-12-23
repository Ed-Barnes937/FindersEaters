import type { LibraryRecipe, Reason, SuggestContext } from './types.ts'
import type { VarietyDimension, Weights } from './weights.ts'

const DAY_MS = 86_400_000
const VARIETY_ORDER: VarietyDimension[] = ['protein', 'carb', 'cuisine', 'method']

/** Per-request lookups derived from the context (spec section 4.1: N and df). */
export type Scorer = {
  score: (candidate: LibraryRecipe, set: LibraryRecipe[]) => { score: number; reasons: Reason[] }
}

export function createScorer(ctx: SuggestContext, weights: Weights): Scorer {
  const ancestorsOf = (id: string): string[] => ctx.ancestors[id] ?? []
  const alwaysHave = new Set(ctx.alwaysHave)
  const n = ctx.recipes.length
  const df = new Map<string, number>()
  for (const r of ctx.recipes) {
    const closure = new Set<string>()
    for (const i of r.ingredientIds) {
      closure.add(i)
      for (const a of ancestorsOf(i)) closure.add(a)
    }
    for (const i of closure) df.set(i, (df.get(i) ?? 0) + 1)
  }
  const distinctiveness = (i: string): number =>
    Math.log((n + 1) / ((df.get(i) ?? 0) + 1)) / Math.log(n + 1)
  const referenceTime = Date.parse(ctx.referenceDate)

  function overlap(c: LibraryRecipe, set: LibraryRecipe[]) {
    const shared = new Map<string, { weight: number; withRecipeId: string }>()
    for (const p of set) {
      for (const a of c.ingredientIds) {
        for (const b of p.ingredientIds) {
          if (alwaysHave.has(a) || alwaysHave.has(b)) continue
          const general =
            a === b || ancestorsOf(b).includes(a) ? a : ancestorsOf(a).includes(b) ? b : null
          if (general === null || alwaysHave.has(general)) continue
          const seen = shared.get(general)
          if (seen === undefined || p.id < seen.withRecipeId) {
            shared.set(general, { weight: distinctiveness(general), withRecipeId: p.id })
          }
        }
      }
    }
    const entries = [...shared.entries()].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
    const sum = entries.reduce((acc, [, v]) => acc + v.weight, 0)
    const top = [...entries]
      .sort(([x, a], [y, b]) => b.weight - a.weight || (x < y ? -1 : x > y ? 1 : 0))
      .slice(0, 2)
      .map(([ingredientId, v]) => ({ ingredientId, withRecipeId: v.withRecipeId }))
    return { signal: Math.min(1, sum / weights.overlapCap), top }
  }

  function recentlyCooked(c: LibraryRecipe) {
    let nearest: string | null = null
    let best = Infinity
    for (const d of [...c.cookingDates].sort()) {
      const gap = Math.abs(referenceTime - Date.parse(d)) / DAY_MS
      if (gap < best) {
        best = gap
        nearest = d
      }
    }
    if (nearest === null) return { signal: 0, date: '' }
    return { signal: Math.max(0, 1 - best / weights.gapDays), date: nearest }
  }

  function tagValues(r: LibraryRecipe, dim: VarietyDimension): string[] {
    const raw = r.tags[dim]
    const values = raw == null ? [] : Array.isArray(raw) ? raw : [raw]
    return values.filter((v) => v !== 'none')
  }

  function variety(c: LibraryRecipe, set: LibraryRecipe[]) {
    let signal = 0
    const shared: { dimension: string; value: string; count: number }[] = []
    for (const dim of VARIETY_ORDER) {
      const mine = tagValues(c, dim)
      if (mine.length === 0) continue
      let count = 0
      const perValue = new Map<string, number>()
      for (const p of set) {
        const common = tagValues(p, dim).filter((v) => mine.includes(v))
        if (common.length === 0) continue
        count++
        for (const v of common) perValue.set(v, (perValue.get(v) ?? 0) + 1)
      }
      if (count === 0) continue
      signal += weights.varietyDimensions[dim] * (1 - 0.5 ** count)
      const [value] = [...perValue.entries()].sort(
        ([x, a], [y, b]) => b - a || (x < y ? -1 : x > y ? 1 : 0),
      )[0]!
      shared.push({ dimension: dim, value, count })
    }
    return { signal, shared }
  }

  return {
    score(c, set) {
      const reasons: Reason[] = []
      const ov = overlap(c, set)
      const overlapTerm = weights.overlap * ov.signal
      if (overlapTerm !== 0) {
        reasons.push({ kind: 'overlap', contribution: overlapTerm, shared: ov.top })
      }
      const favTerm = c.favourite ? weights.favourite : 0
      if (favTerm !== 0) reasons.push({ kind: 'favourite', contribution: favTerm })
      const effort = c.tags.effort
      const effortSignal = effort === 'easy' ? 1 : effort === 'hard' ? -1 : 0
      if (effortSignal !== 0 && weights.effort !== 0) {
        reasons.push({
          kind: 'effort',
          contribution: weights.effort * effortSignal,
          value: effortSignal > 0 ? 'easy' : 'hard',
        })
      }
      const rc = recentlyCooked(c)
      if (rc.signal !== 0 && weights.recentlyCooked !== 0) {
        reasons.push({
          kind: 'recently_cooked',
          contribution: -weights.recentlyCooked * rc.signal,
          date: rc.date,
        })
      }
      const va = variety(c, set)
      if (va.signal !== 0 && weights.variety !== 0) {
        reasons.push({
          kind: 'variety',
          contribution: -weights.variety * va.signal,
          shared: va.shared,
        })
      }
      const score = reasons.reduce((acc, r) => acc + r.contribution, 0)
      return { score, reasons }
    },
  }
}
