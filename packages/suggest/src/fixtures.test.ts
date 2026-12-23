import { describe, expect, it } from 'vitest'
import { syntheticContext, syntheticLibrary } from './fixtures.ts'
import { suggest } from './suggest.ts'
import { context, recipe, request } from './testing.ts'
import type { LibraryRecipe, SuggestContext } from './types.ts'

const dfOf = (ing: string, recipes: LibraryRecipe[]) =>
  recipes.filter((r) => r.ingredientIds.includes(ing)).length

describe('syntheticLibrary', () => {
  it.each([30, 60] as const)('is deterministic and has %i unique recipes', (size) => {
    const a = syntheticLibrary(size)
    expect(syntheticLibrary(size)).toEqual(a)
    expect(a.recipes).toHaveLength(size)
    expect(new Set(a.recipes.map((r) => r.id)).size).toBe(size)
    expect(Object.keys(a.ancestors).length).toBeGreaterThan(0)
  })

  it('has the spec examples: salt in 55 of 60, fennel in 2 of 60', () => {
    const { recipes } = syntheticLibrary(60)
    expect(dfOf('salt', recipes)).toBe(55)
    expect(dfOf('fennel', recipes)).toBe(2)
  })

  it('is JSON round-trippable', () => {
    const lib = syntheticContext(60)
    expect(JSON.parse(JSON.stringify(lib))).toEqual(lib)
  })
})

/** The overlap contribution of a lone candidate sharing `shared` ingredients with one anchor. */
function overlapContribution(n: number, sharedDfs: number[]): number {
  // Ingredient k appears in recipes 0..sharedDfs[k]-1; anchor is r0, candidate is r1.
  const recipes = Array.from({ length: n }, (_, i) =>
    recipe(
      `r${i}`,
      sharedDfs.flatMap((df, k) => (i < df ? [`x${k}`] : [])),
    ),
  )
  const ctx: SuggestContext = context(recipes, { planRecipeIds: ['r0'], pool: [['r1']] })
  const res = suggest(request(), ctx)
  const o = res.suggestions[0]!.reasons.find((r) => r.kind === 'overlap')
  return o?.contribution ?? 0
}

describe('distinctiveness and the overlap cap', () => {
  it('scores salt (df 55 of 60) about 0.02 and fennel (df 2 of 60) about 0.73', () => {
    expect(overlapContribution(60, [55]) * 1.5).toBeCloseTo(0.02, 2)
    expect(overlapContribution(60, [2]) * 1.5).toBeCloseTo(0.73, 2)
  })

  it('is monotone decreasing in df and stays within [0, 1)', () => {
    let previous = Infinity
    for (let df = 2; df <= 60; df++) {
      const d = overlapContribution(60, [df]) * 1.5
      expect(d).toBeGreaterThanOrEqual(0)
      expect(d).toBeLessThan(1)
      expect(d).toBeLessThanOrEqual(previous)
      previous = d
    }
  })

  it('saturates at the cap: two distinctive ingredients nearly reach 1, three reach it, more add nothing', () => {
    expect(overlapContribution(60, [2, 2])).toBeCloseTo(0.977, 3)
    expect(overlapContribution(60, [2, 2, 2])).toBe(1)
    expect(overlapContribution(60, [2, 2, 2, 2, 2])).toBe(1)
  })

  it('does not let eight common ingredients beat two distinctive ones', () => {
    const common = overlapContribution(
      60,
      Array.from({ length: 8 }, () => 55),
    )
    expect(common).toBeLessThan(overlapContribution(60, [2, 3]))
  })
})

describe('picks over synthetic libraries', () => {
  it.each([30, 60] as const)('are deterministic on %i recipes', (size) => {
    const ctx = syntheticContext(size, { planRecipeIds: ['r003'] })
    const req = request({ groups: [{ count: 5 }] })
    expect(suggest(req, ctx)).toEqual(suggest(req, ctx))
    expect(suggest(req, ctx).suggestions).toHaveLength(5)
  })

  it.each([30, 60] as const)(
    'never pair two picks sharing protein, carb and cuisine when an alternative exists (%i)',
    (size) => {
      const ctx = syntheticContext(size)
      const byId = new Map(ctx.recipes.map((r) => [r.id, r]))
      const share = (a: LibraryRecipe, b: LibraryRecipe, dim: 'protein' | 'carb') =>
        (a.tags[dim] ?? []).some((v) => v !== 'none' && (b.tags[dim] ?? []).includes(v))
      const same = (a: LibraryRecipe, b: LibraryRecipe) =>
        share(a, b, 'protein') &&
        share(a, b, 'carb') &&
        a.tags.cuisine != null &&
        a.tags.cuisine === b.tags.cuisine
      for (let p = 0; p < 25; p++) {
        const res = suggest(request({ planId: `plan-${p}`, groups: [{ count: 6 }] }), ctx)
        const picks = res.suggestions.map((s) => byId.get(s.recipeId)!)
        for (let i = 0; i < picks.length; i++) {
          for (let j = i + 1; j < picks.length; j++) {
            expect(
              same(picks[i]!, picks[j]!),
              `plan-${p}: ${picks[i]!.id} vs ${picks[j]!.id}`,
            ).toBe(false)
          }
        }
      }
    },
  )
})
