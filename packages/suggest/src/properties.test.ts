import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { suggest } from './suggest.ts'
import { context, recipe, request } from './testing.ts'
import type { Effort, LibraryRecipe, SuggestContext, SuggestRequest } from './types.ts'

const ingredientIds = ['a', 'b', 'c', 'd', 'e', 'f', 'cheese', 'cheddar']
const ancestors = { cheddar: ['cheese'] }
const dates = ['2026-09-01', '2026-09-25', '2026-10-08', '2026-10-13', '2026-10-30']

const recipeArb = (id: string): fc.Arbitrary<LibraryRecipe> =>
  fc
    .record({
      lines: fc.uniqueArray(fc.constantFrom(...ingredientIds), { maxLength: 5 }),
      cuisine: fc.constantFrom(null, 'italian', 'thai'),
      protein: fc.subarray(['chicken', 'pork', 'none']),
      carb: fc.subarray(['pasta', 'rice', 'none']),
      method: fc.constantFrom(null, 'roast', 'simmer'),
      effort: fc.constantFrom<Effort | null>(null, 'easy', 'medium', 'hard'),
      favourite: fc.boolean(),
      cookingDates: fc.subarray(dates),
    })
    .map((r) =>
      recipe(id, r.lines, {
        tags: {
          cuisine: r.cuisine,
          protein: r.protein,
          carb: r.carb,
          method: r.method,
          effort: r.effort,
        },
        favourite: r.favourite,
        cookingDates: r.cookingDates,
      }),
    )

type Scenario = { req: SuggestRequest; ctx: SuggestContext }

const scenario: fc.Arbitrary<Scenario> = fc.integer({ min: 2, max: 10 }).chain((n) => {
  const ids = Array.from({ length: n }, (_, i) => `r${i}`)
  return fc
    .record({
      recipes: fc.tuple(...ids.map(recipeArb)),
      plan: fc.subarray(ids, { maxLength: 2 }),
      pending: fc.subarray(ids, { maxLength: 2 }),
      skipped: fc.subarray(ids, { maxLength: 2 }),
      alwaysHave: fc.subarray(ingredientIds, { maxLength: 2 }),
      counts: fc.array(fc.integer({ min: 1, max: 4 }), { minLength: 1, maxLength: 2 }),
      pool: fc.array(fc.subarray(ids), { minLength: 2, maxLength: 2 }),
      planId: fc.constantFrom('p1', 'p2'),
    })
    .map(({ recipes, plan, pending, skipped, alwaysHave, counts, pool, planId }) => ({
      req: request({ planId, groups: counts.map((count) => ({ count })), pending, skipped }),
      ctx: context(recipes, { ancestors, alwaysHave, planRecipeIds: plan, pool }),
    }))
})

describe('properties', () => {
  it('contributions sum to the score', async () => {
    await fc.assert(
      fc.property(scenario, ({ req, ctx }) => {
        for (const s of suggest(req, ctx).suggestions) {
          const sum = s.reasons.reduce((acc, r) => acc + r.contribution, 0)
          expect(sum).toBeCloseTo(s.score, 9)
          expect(s.reasons.every((r) => r.contribution !== 0)).toBe(true)
        }
      }),
    )
  })

  it('is deterministic and never suggests a plan, pending or skipped recipe twice', async () => {
    await fc.assert(
      fc.property(scenario, ({ req, ctx }) => {
        const first = suggest(req, ctx)
        expect(suggest(req, ctx)).toEqual(first)
        const ids = first.suggestions.map((s) => s.recipeId)
        expect(new Set(ids).size).toBe(ids.length)
        for (const id of ids) {
          expect([...ctx.planRecipeIds, ...req.pending, ...req.skipped]).not.toContain(id)
        }
      }),
    )
  })

  it('does not depend on the order of recipes, plan items, pending or cooking dates', async () => {
    const shuffle = <T>(xs: T[]) =>
      fc.shuffledSubarray(xs, { minLength: xs.length, maxLength: xs.length })
    await fc.assert(
      fc.property(
        scenario.chain((sc) =>
          fc
            .tuple(
              shuffle(sc.ctx.recipes),
              shuffle(sc.ctx.planRecipeIds),
              shuffle(sc.req.pending),
              shuffle(sc.req.skipped),
              shuffle(sc.ctx.pool[0]!),
              fc.tuple(...sc.ctx.recipes.map((r) => shuffle(r.cookingDates))),
            )
            .map((p) => ({ sc, p })),
        ),
        ({ sc, p: [recipes, plan, pending, skipped, pool0, dateOrders] }) => {
          const byId = new Map(sc.ctx.recipes.map((r, i) => [r.id, dateOrders[i]!]))
          const shuffled: SuggestContext = {
            ...sc.ctx,
            recipes: recipes.map((r) => ({ ...r, cookingDates: byId.get(r.id)! })),
            planRecipeIds: plan,
            pool: [pool0, ...sc.ctx.pool.slice(1)],
          }
          expect(suggest({ ...sc.req, pending: pending, skipped }, shuffled)).toEqual(
            suggest(sc.req, sc.ctx),
          )
        },
      ),
    )
  })
})
