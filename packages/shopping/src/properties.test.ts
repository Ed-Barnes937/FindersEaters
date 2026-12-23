import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { buildList } from './build.ts'
import { count, g, item, kb, recipe, unit } from './testing.ts'

// Four recipes that overlap on ingredients, with a range, an unresolved line, a
// serve-with carb and an optional line, so merging has something to disagree about.
const recipes = [
  recipe(
    'r1',
    'Chilli',
    4,
    [
      { text: '1 tin chopped tomatoes', parts: [{ spec: unit('1', 1, 'tin'), id: 'tomatoes' }] },
      { text: '2 onions', parts: [{ spec: count('2', 2), id: 'onion' }] },
      { text: '2 tbsp harissa', parts: [{ spec: unit('2', 2, 'tbsp'), text: 'harissa' }] },
    ],
    ['rice'],
  ),
  recipe('r2', 'Dal', 3, [
    { text: '3 onions', parts: [{ spec: count('3', 3), id: 'onion' }] },
    { text: '100g rice', parts: [{ spec: g('100', 100), id: 'rice' }] },
    {
      text: '1 tsp chilli powder',
      parts: [{ spec: unit('1', 1, 'tsp'), id: 'chilli-powder', optional: true }],
    },
  ]),
  recipe(
    'r3',
    'Carbonara',
    2,
    [
      { text: '3 eggs', parts: [{ spec: count('3', 3), id: 'egg' }] },
      {
        text: '1 cup plus 2 tbsp flour',
        parts: [
          {
            spec: {
              ...unit('1', 1, 'cup'),
              arith: { operator: 'plus', qty: '2', min: 2, unit: 'tbsp' },
            },
            id: 'flour',
          },
        ],
      },
    ],
    ['pasta'],
  ),
  recipe(
    'r4',
    'Stew',
    null,
    [
      {
        text: '2-3 cloves garlic',
        parts: [
          { spec: { ...count('2-3', 2, 3), unit: { text: 'cloves', id: 'clove' } }, id: 'garlic' },
        ],
      },
      { text: '1 tin chopped tomatoes', parts: [{ spec: unit('1', 1, 'tin'), id: 'tomatoes' }] },
      { text: '1 tbsp harissa', parts: [{ spec: unit('1', 1, 'tbsp'), text: 'harissa' }] },
    ],
    ['rice'],
  ),
]

const planItem = fc.record({
  recipeId: fc.constantFrom('r1', 'r2', 'r3', 'r4'),
  servings: fc.option(fc.integer({ min: 1, max: 12 }), { nil: null }),
  date: fc.option(fc.constantFrom('2026-01-01', '2026-01-02'), { nil: null }),
})

describe('buildList is order-independent over plan items', () => {
  it('gives the same list for any order of the same plan items', async () => {
    await fc.assert(
      fc.property(
        fc.array(fc.record({ spec: planItem, key: fc.nat() }), { minLength: 1, maxLength: 8 }),
        fc.array(fc.constantFrom('onion', 'oil', 'rice'), { maxLength: 2 }),
        (entries, alwaysHave) => {
          const plan = entries.map((e, i) =>
            item(`p${i}`, e.spec.recipeId, e.spec.servings, e.spec.date),
          )
          const shuffled = entries
            .map((e, i) => ({ key: e.key, plan: plan[i]! }))
            .sort((a, b) => a.key - b.key)
            .map((e) => e.plan)
          const expected = buildList(plan, recipes, alwaysHave, kb, [])
          expect(buildList(shuffled, recipes, alwaysHave, kb, [])).toEqual(expected)
          expect(buildList([...plan].reverse(), recipes, alwaysHave, kb, [])).toEqual(expected)
        },
      ),
    )
  })
})
