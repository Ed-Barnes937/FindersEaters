import { describe, expect, it } from 'vitest'
import { buildList } from './build.ts'
import type { KbSnapshot } from '@finders-eaters/kb/snapshot'
import type { ListKb, ListRecipe, ShoppingItem, Tick } from './types.ts'
import { count, g, item, kb, recipe, unit, type L } from './testing.ts'

// A real KbSnapshot is a ListKb: this fails typecheck if the structural subset drifts.
const snapshotIsListKb: KbSnapshot extends ListKb ? true : never = true

const build = (
  plan: ReturnType<typeof item>[],
  recipes: ListRecipe[],
  alwaysHave: string[] = [],
  ticks: Tick[] = [],
) => buildList(plan, recipes, alwaysHave, kb, ticks)

const find = (list: ReturnType<typeof build>, key: string): ShoppingItem => {
  const found = list.items.find((i) => i.key === key)
  if (!found) throw new Error(`no item ${key} in ${list.items.map((i) => i.key).join(', ')}`)
  return found
}

const one = (lines: L[], servings: number | null = 4, carbs: string[] = []) =>
  recipe('r1', 'Chilli', servings, lines, carbs)

describe('which lines reach the list (shopping-list.md section 2)', () => {
  it('lists a quantified resolved line in the canonical measure', () => {
    const r = one([{ text: '400g flour', parts: [{ spec: g('400', 400), id: 'flour' }] }])
    const flour = find(build([item('a', 'r1', 4)], [r]), 'flour')
    expect(flour.amount).toBe('400 g')
    expect(flour.sources.map((s) => s.text)).toEqual(['Chilli 400 g'])
  })

  it('keeps an unquantified line as "some" with no amount, its wording in the source line', () => {
    const r = one([{ text: 'salt, to taste', parts: [{ id: 'salt', note: 'to taste' }] }])
    const salt = find(build([item('a', 'r1')], [r]), 'salt')
    expect(salt.amount).toBeNull()
    expect(salt.groups.some).toBe(true)
    expect(salt.sources[0]?.text).toBe('Chilli to taste')
  })

  it('adds "some" after the amounts of a quantified and an unquantified contribution', () => {
    const r = one([
      { text: '40g salt', parts: [{ spec: g('40', 40), id: 'salt' }] },
      { text: 'salt, to taste', parts: [{ id: 'salt', note: 'to taste' }] },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'salt').amount).toBe('40 g + some')
  })

  it('skips headers and parts that are not ingredients', () => {
    const r = one([
      { text: 'For the sauce', parts: [], header: true },
      { text: 'tap water', parts: [{ id: 'salt' }] },
    ])
    r.lines[1]!.parts[0]!.kind = { source: 'rule', value: 'not_ingredient' }
    expect(build([item('a', 'r1')], [r]).items).toEqual([])
  })

  it('takes only the first alternative and notes the other in the source line', () => {
    const r = one([
      {
        text: '50g butter or margarine',
        alternatives: true,
        parts: [
          { spec: g('50', 50), id: 'butter', text: 'butter' },
          { id: 'margarine', text: 'margarine' },
        ],
      },
    ])
    const list = build([item('a', 'r1', 4)], [r])
    expect(list.items.map((i) => i.key)).toEqual(['butter'])
    expect(list.items[0]?.sources[0]?.text).toBe('Chilli 50 g, or margarine')
  })

  it('shows the recipe wording of a parent-resolved line', () => {
    const r = one([
      {
        text: '1 tsp Kashmiri chilli powder',
        parts: [{ spec: unit('1', 1, 'tsp'), id: 'chilli-powder', text: 'Kashmiri chilli powder' }],
      },
    ])
    const out = find(build([item('a', 'r1', 4)], [r]), 'chilli-powder')
    expect(out.sources[0]?.text).toBe('Chilli 1 tsp, Kashmiri chilli powder')
  })

  it('adds no wording when a count noun follows the name ("garlic cloves" on garlic)', () => {
    const r = one([
      {
        text: '2 garlic cloves',
        parts: [{ spec: count('2', 2), id: 'garlic', text: 'garlic cloves' }],
      },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'garlic').sources[0]?.text).not.toContain(
      'garlic cloves',
    )
  })

  it('keeps the recipe wording of an unquantified parent-resolved line', () => {
    const r = one([
      {
        text: 'Kashmiri chilli powder, to taste',
        parts: [{ id: 'chilli-powder', text: 'Kashmiri chilli powder', note: 'to taste' }],
      },
    ])
    const text = find(build([item('a', 'r1', 4)], [r]), 'chilli-powder').sources[0]?.text
    expect(text).toContain('Kashmiri')
    expect(text).toContain('to taste')
  })
})

describe('item keys (section 3)', () => {
  it('merges lines resolving to the same ingredient and never up the hierarchy', () => {
    const r = one([
      { text: '100g cheddar', parts: [{ spec: g('100', 100), id: 'cheddar' }] },
      { text: '50g cheese', parts: [{ spec: g('50', 50), id: 'cheese' }] },
      { text: '60g cheddar', parts: [{ spec: g('60', 60), id: 'cheddar' }] },
    ])
    const list = build([item('a', 'r1', 4)], [r])
    expect(find(list, 'cheddar').amount).toBe('160 g')
    expect(find(list, 'cheese').amount).toBe('50 g')
  })

  it('merges unresolved lines only on identical normalised text, always in Other', () => {
    const r = one([
      {
        text: '2 tbsp Mystery  Paste',
        parts: [{ spec: unit('2', 2, 'tbsp'), text: 'Mystery  Paste' }],
      },
      {
        text: '1 tbsp mystery paste',
        parts: [{ spec: unit('1', 1, 'tbsp'), text: 'mystery paste' }],
      },
      {
        text: '1 tbsp mystery sauce',
        parts: [{ spec: unit('1', 1, 'tbsp'), text: 'mystery sauce' }],
      },
    ])
    const list = build([item('a', 'r1', 4)], [r])
    expect(list.items.map((i) => i.key)).toEqual([
      'unresolved:mystery paste',
      'unresolved:mystery sauce',
    ])
    expect(list.items[0]?.amount).toBe('3 tbsp')
    expect(list.items.every((i) => i.aisle === 'other')).toBe(true)
    expect(list.items.every((i) => !i.covered)).toBe(true)
  })

  it('follows replaced_by before keying', () => {
    const r = one([{ text: '2 old onions', parts: [{ spec: count('2', 2), id: 'old-onion' }] }])
    expect(build([item('a', 'r1', 4)], [r]).items.map((i) => i.key)).toEqual(['onion'])
  })
})

describe('amounts (section 4 and scaling.md section 7)', () => {
  it('scales per plan item: chilli for 2 buys 200 g of tomatoes and 1 tin', () => {
    const r = one([
      {
        text: '1 tin chopped tomatoes',
        parts: [{ spec: unit('1', 1, 'tin'), id: 'tomatoes', text: 'chopped tomatoes' }],
      },
    ])
    expect(find(build([item('a', 'r1', 2)], [r]), 'tomatoes').amount).toBe('200 g · 1 tin')
  })

  it('rounds up for display and adds the pack hint: 800 g is 2 tins', () => {
    const r = one([
      {
        text: '2 tins chopped tomatoes',
        parts: [{ spec: unit('2', 2, 'tins', 'tin'), id: 'tomatoes' }],
      },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'tomatoes').amount).toBe('800 g · 2 tins')
  })

  it('uses the pack size a line states', () => {
    const r = one([
      {
        text: '1 x 500g tin chopped tomatoes',
        parts: [
          {
            spec: { ...unit('1', 1, 'tin'), pack: { qty: '500g', min: 500, unit: 'g' } },
            id: 'tomatoes',
          },
        ],
      },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'tomatoes').amount).toBe('500 g · 2 tins')
  })

  it('carbonara for 3 buys 5 eggs, two plan items of 1.5 eggs buy 4 (scaling.md section 7)', () => {
    const carbonara = recipe('c', 'Carbonara', 2, [
      { text: '3 eggs', parts: [{ spec: count('3', 3), id: 'egg', text: 'eggs' }] },
    ])
    expect(find(build([item('a', 'c', 3)], [carbonara]), 'egg').amount).toBe('5 eggs')
    const half = recipe('c', 'Carbonara', 4, [
      { text: '3 eggs', parts: [{ spec: count('3', 3), id: 'egg', text: 'eggs' }] },
    ])
    const list = build([item('a', 'c', 2), item('b', 'c', 2)], [half])
    expect(find(list, 'egg').amount).toBe('4 eggs')
    expect(find(list, 'egg').sources.map((s) => s.text)).toEqual(['Carbonara 4 eggs ×2'])
  })

  it('uses the max of a range and shows counts with the item name', () => {
    const r = one([
      {
        text: '2-3 cloves garlic',
        parts: [
          { spec: { ...count('2-3', 2, 3), unit: { text: 'cloves', id: 'clove' } }, id: 'garlic' },
        ],
      },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'garlic').amount).toBe('3 cloves')
  })

  it('shows 1 for a single count and the plural otherwise', () => {
    const r = one([{ text: '1 onion', parts: [{ spec: count('1', 1), id: 'onion' }] }])
    expect(find(build([item('a', 'r1', 4)], [r]), 'onion').amount).toBe('1 onion')
    expect(find(build([item('a', 'r1', 4), item('b', 'r1', 4)], [r]), 'onion').amount).toBe(
      '2 onions',
    )
  })

  it.each([
    [2.1, '3 g'],
    [42, '45 g'],
    [101, '110 g'],
    [995, '1 kg'],
    [1250, '1.3 kg'],
  ])('rounds %s g up for display to %s', (grams, shown) => {
    const r = one([
      { text: `${grams}g flour`, parts: [{ spec: g(String(grams), grams), id: 'flour' }] },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'flour').amount).toBe(shown)
  })

  it('shows volume in ml and l', () => {
    const r = one([
      {
        text: '1200ml stock',
        parts: [{ spec: { qty: '1200', min: 1200, unit: { text: 'ml', id: 'ml' } }, id: 'stock' }],
      },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'stock').amount).toBe('1.2 l')
  })

  it('keeps amounts with no conversion path in their own unit group, canonical first', () => {
    const r = one([
      { text: '1 cube stock', parts: [{ spec: unit('1', 1, 'cube'), id: 'stock' }] },
      {
        text: '800ml stock',
        parts: [{ spec: { qty: '800', min: 800, unit: { text: 'ml', id: 'ml' } }, id: 'stock' }],
      },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'stock').amount).toBe('800 ml + 1 cube')
  })

  it('rounds as-written units to the next half below 3 and the next whole from 3', () => {
    const lines = (q: number): L[] => [
      { text: `${q} tbsp harissa`, parts: [{ spec: unit(String(q), q, 'tbsp'), text: 'harissa' }] },
    ]
    expect(find(build([item('a', 'r1', 4)], [one(lines(1.2))]), 'unresolved:harissa').amount).toBe(
      '1.5 tbsp',
    )
    expect(find(build([item('a', 'r1', 4)], [one(lines(3.2))]), 'unresolved:harissa').amount).toBe(
      '4 tbsp',
    )
  })

  it('pluralises as-written cups, not spoons', () => {
    const r = one([
      {
        text: '1.2 cups harissa',
        parts: [{ spec: unit('1.2', 1.2, 'cups', 'cup'), text: 'harissa' }],
      },
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'unresolved:harissa').amount).toBe('1.5 cups')
  })

  it('converts volume to mass through the density', () => {
    const r = one([{ text: '1 cup flour', parts: [{ spec: unit('1', 1, 'cup'), id: 'flour' }] }])
    expect(find(build([item('a', 'r1', 4)], [r]), 'flour').amount).toBe('130 g')
  })

  it('evaluates "1 cup plus 2 tbsp flour" in g in the canonical group (scaling.md section 8)', () => {
    const r = one([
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
    ])
    expect(find(build([item('a', 'r1', 4)], [r]), 'flour').amount).toBe('140 g')
  })

  it('evaluates an unresolved "1 cup plus 2 tbsp" in cups in the cup group (1.12 with UK unit facts)', () => {
    const r = one([
      {
        text: '1 cup plus 2 tbsp harissa',
        parts: [
          {
            spec: {
              ...unit('1', 1, 'cup'),
              arith: { operator: 'plus', qty: '2', min: 2, unit: 'tbsp' },
            },
            text: 'harissa',
          },
        ],
      },
    ])
    const out = find(build([item('a', 'r1', 4)], [r]), 'unresolved:harissa')
    expect(out.groups.written).toHaveLength(1)
    expect(out.groups.written[0]?.unit).toBe('cup')
    expect(out.groups.written[0]?.amount).toBeCloseTo(1.12, 9) // UK unit facts: 2 x 15 ml over a 250 ml cup
    expect(out.amount).toBe('1.5 cups')
  })

  it('buys both terms of a cross-dimension plus and the first of a minus (scaling.md section 5)', () => {
    const arith = (operator: 'plus' | 'minus'): L[] => [
      {
        text: '1 cup plus 50 g harissa',
        parts: [
          {
            spec: { ...unit('1', 1, 'cup'), arith: { operator, qty: '50', min: 50, unit: 'g' } },
            text: 'harissa',
          },
        ],
      },
    ]
    expect(
      find(build([item('a', 'r1', 4)], [one(arith('plus'))]), 'unresolved:harissa').amount,
    ).toBe('1 cup + 50 g')
    expect(
      find(build([item('a', 'r1', 4)], [one(arith('minus'))]), 'unresolved:harissa').amount,
    ).toBe('1 cup')
  })

  it('contributes a recipe with unknown servings as written, suffixed "(as written)"', () => {
    const r = one([{ text: '400g flour', parts: [{ spec: g('400', 400), id: 'flour' }] }], null)
    const out = find(build([item('a', 'r1', null)], [r]), 'flour')
    expect(out.amount).toBe('400 g')
    expect(out.sources[0]?.text).toBe('Chilli 400 g (as written)')
  })
})

describe('source lines (section 4.4)', () => {
  it('shows one entry per recipe in plan order, and the date decides the order', () => {
    const a = recipe('a', 'Chilli', 4, [
      { text: '100g flour', parts: [{ spec: g('100', 100), id: 'flour' }] },
    ])
    const b = recipe('b', 'Dal', 4, [
      { text: '200g flour', parts: [{ spec: g('200', 200), id: 'flour' }] },
    ])
    const list = build([item('p1', 'a', 4, '2026-01-02'), item('p2', 'b', 4, '2026-01-01')], [a, b])
    expect(find(list, 'flour').sources.map((s) => s.text)).toEqual(['Dal 200 g', 'Chilli 100 g'])
    expect(find(list, 'flour').amount).toBe('300 g')
  })
})

describe('always-have coverage (section 5)', () => {
  const lines = (id: string): L[] => [
    { text: '2 tbsp oil', parts: [{ spec: unit('2', 2, 'tbsp'), id }] },
  ]
  const covered = (ahId: string, itemId: string) =>
    find(build([item('a', 'r1', 4)], [one(lines(itemId))], [ahId]), itemId)

  it('covers the same ingredient', () =>
    expect(covered('olive-oil', 'olive-oil').covered).toBe(true))
  it('covers a descendant', () => expect(covered('olive-oil', 'evoo').covered).toBe(true))
  it('covers an ancestor', () => expect(covered('olive-oil', 'oil').covered).toBe(true))
  it('never covers a sibling', () => expect(covered('olive-oil', 'sesame-oil').covered).toBe(false))

  it('puts a covered item in At home, still showing its amount', () => {
    const out = covered('olive-oil', 'olive-oil')
    expect(out.section).toBe('at_home')
    expect(out.ticked).toBe(true)
    expect(out.amount).toBe('30 ml')
  })

  it('never covers an unresolved item', () => {
    const r = one([
      { text: '1 tbsp mystery', parts: [{ spec: unit('1', 1, 'tbsp'), text: 'mystery' }] },
    ])
    expect(
      find(build([item('a', 'r1', 4)], [r], ['olive-oil']), 'unresolved:mystery').covered,
    ).toBe(false)
  })

  it('does not count At home items in "N of M to get"', () => {
    const r = one([
      { text: '2 tbsp olive oil', parts: [{ spec: unit('2', 2, 'tbsp'), id: 'olive-oil' }] },
      { text: '100g flour', parts: [{ spec: g('100', 100), id: 'flour' }] },
    ])
    const list = build([item('a', 'r1', 4)], [r], ['olive-oil'])
    expect(list.toGet).toEqual({ remaining: 1, total: 1 })
    expect(list.atHome.map((i) => i.key)).toEqual(['olive-oil'])
  })
})

describe('optional lines (section 6)', () => {
  const lines = (optional: boolean): L[] => [
    {
      text: '1 tsp chilli powder',
      parts: [{ spec: unit('1', 1, 'tsp'), id: 'chilli-powder', optional }],
    },
  ]
  it('includes the amount and marks the source entry; badge when all are optional', () => {
    const out = find(build([item('a', 'r1', 4)], [one(lines(true))]), 'chilli-powder')
    expect(out.optional).toBe(true)
    expect(out.amount).toBe('1 tsp')
    expect(out.sources[0]?.text).toBe('Chilli 1 tsp (optional)')
  })
  it('has no badge when any contribution is required', () => {
    const other = recipe('r2', 'Dal', 4, lines(false))
    const out = find(
      build([item('a', 'r1', 4), item('b', 'r2', 4)], [one(lines(true)), other]),
      'chilli-powder',
    )
    expect(out.optional).toBe(false)
    expect(out.sources.map((s) => s.text)).toEqual(['Chilli 1 tsp (optional)', 'Dal 1 tsp'])
  })
})

describe('serve-with carbs (section 7)', () => {
  it('reads a real KbSnapshot as a ListKb', () => {
    expect(snapshotIsListKb).toBe(true)
  })

  const chilli = (carbs: string[], lines: L[] = []) => recipe('r1', 'Chilli', 4, lines, carbs)

  it.each([
    ['rice', 'rice'],
    ['pasta', 'pasta'],
    ['noodles', 'noodle'],
    ['potato', 'potato'],
    ['bread', 'bread'],
  ])('derives the %s carb as the ingredient %s', (carb, key) => {
    const out = find(build([item('a', 'r1', 4)], [chilli([carb])]), key)
    expect(out.serveWith).toBe(true)
  })

  it('adds an unquantified serve-with item with the badge and source wording', () => {
    const out = find(build([item('a', 'r1', 4)], [chilli(['rice'])]), 'rice')
    expect(out.serveWith).toBe(true)
    expect(out.amount).toBeNull()
    expect(out.sources[0]?.text).toBe('Chilli · serve with')
  })

  it('derives nothing for pastry or grains', () => {
    expect(build([item('a', 'r1', 4)], [chilli(['pastry', 'grains'])]).items).toEqual([])
  })

  it('is suppressed when the recipe lists the carb or a descendant', () => {
    const lines: L[] = [
      { text: 'basmati rice, to serve', parts: [{ id: 'basmati', note: 'to serve' }] },
    ]
    const list = build([item('a', 'r1', 4)], [chilli(['rice'], lines)])
    expect(list.items.map((i) => i.key)).toEqual(['basmati'])
  })

  it('is suppressed by another plan item on the same date, not another date or undated', () => {
    const side = recipe('r2', 'Pilaf', 4, [
      { text: '200g rice', parts: [{ spec: g('200', 200), id: 'rice' }] },
    ])
    const same = build(
      [item('a', 'r1', 4, '2026-01-01'), item('b', 'r2', 4, '2026-01-01')],
      [chilli(['rice']), side],
    )
    expect(find(same, 'rice').serveWith).toBe(false)
    const other = build(
      [item('a', 'r1', 4, '2026-01-01'), item('b', 'r2', 4, '2026-01-02')],
      [chilli(['rice']), side],
    )
    expect(find(other, 'rice').sources.map((s) => s.text)).toEqual([
      'Chilli · serve with',
      'Pilaf 200 g',
    ])
    const undated = build([item('a', 'r1', 4), item('b', 'r2', 4)], [chilli(['rice']), side])
    expect(find(undated, 'rice').sources).toHaveLength(2)
  })

  it('merges into the ingredient item, adding "some", and drops the badge', () => {
    const side = recipe('r2', 'Pilaf', 4, [
      { text: '200g rice', parts: [{ spec: g('200', 200), id: 'rice' }] },
    ])
    const out = find(
      build(
        [item('a', 'r1', 4, '2026-01-01'), item('b', 'r2', 4, '2026-01-02')],
        [chilli(['rice']), side],
      ),
      'rice',
    )
    expect(out.amount).toBe('200 g + some')
    expect(out.serveWith).toBe(false)
  })
})

describe('aisles (section 9)', () => {
  it('walks the aisles in order, alphabetical within, hiding empty ones, Other last', () => {
    const r = one([
      { text: 'salt', parts: [{ id: 'salt' }] },
      { text: '1 mystery', parts: [{ spec: count('1', 1), text: 'mystery', id: 'mystery' }] },
      { text: '2 onions', parts: [{ spec: count('2', 2), id: 'onion' }] },
      { text: '100g flour', parts: [{ spec: g('100', 100), id: 'flour' }] },
      { text: '2 tbsp coriander', parts: [{ spec: unit('2', 2, 'tbsp'), id: 'coriander' }] },
    ])
    const list = build([item('a', 'r1', 4)], [r])
    expect(list.aisles.map((a) => a.name)).toEqual([
      'Fruit & veg',
      'Cupboard',
      'Spices & seasonings',
      'Other',
    ])
    expect(list.aisles[0]?.items.map((i) => i.name)).toEqual(['Coriander', 'Onion'])
    expect(list.items.map((i) => i.key)).toEqual(['coriander', 'onion', 'flour', 'salt', 'mystery'])
  })

  it('inherits the aisle from the nearest ancestor that has one', () => {
    const r = one([{ text: '100g basmati', parts: [{ spec: g('100', 100), id: 'basmati' }] }])
    expect(find(build([item('a', 'r1', 4)], [r]), 'basmati').aisle).toBe('cupboard')
  })
})

describe('count nouns (spec 17.1)', () => {
  const shown = (id: string, n: number, text?: string) =>
    find(
      build(
        [item('a', 'r1', 4)],
        [one([{ text: `${n} x`, parts: [{ spec: count(String(n), n), id, text }] }])],
      ),
      id,
    ).amount

  it.each([
    ['tomato', 'tomatoes'],
    ['potato', 'potatoes'],
    ['cherry', 'cherries'],
    ['onion', 'onions'],
  ])('pluralises %s as %s', (id, plural) => {
    expect(shown(id, 2)).toBe(`2 ${plural}`)
  })

  it('does not double a name that is already plural', () => {
    expect(shown('chopped-tomatoes', 2)).toBe('2 chopped tomatoes')
  })

  it('does not round a weight line of a whole-only ingredient before it is totalled', () => {
    const r = one([{ text: '100g egg', parts: [{ spec: g('100', 100), id: 'egg' }] }])
    // 100 g scaled by 1.5 is 150 g, 2.5 eggs at 60 g; whole_only rounds counts, never weights.
    expect(find(build([item('a', 'r1', 6)], [r]), 'egg').groups.canonical).toBe(2.5)
  })
})

describe('ticks and "was N" (section 8)', () => {
  const flour = (grams: number) =>
    one([{ text: `${grams}g flour`, parts: [{ spec: g(String(grams), grams), id: 'flour' }] }])
  const snap = (canonical: number | null, some = false) => ({ canonical, written: [], some })
  const tick = (ticked: boolean, snapshot: Tick['snapshot'], tickedAt = 1000): Tick => ({
    key: 'flour',
    ticked,
    tickedAt,
    snapshot,
  })

  it('keeps a tick while need stays within the snapshot', () => {
    const out = find(
      build([item('a', 'r1', 4)], [flour(300)], [], [tick(true, snap(400))]),
      'flour',
    )
    expect(out.ticked).toBe(true)
    expect(out.section).toBe('basket')
    expect(out.was).toBeNull()
  })

  it('unticks with a "was" badge when need exceeds the snapshot', () => {
    const out = find(
      build([item('a', 'r1', 4)], [flour(500)], [], [tick(true, snap(400))]),
      'flour',
    )
    expect(out.ticked).toBe(false)
    expect(out.section).toBe('aisle')
    expect(out.was).toBe('400 g')
  })

  it('treats a new amount group as an increase', () => {
    const r = one([
      { text: '400g flour', parts: [{ spec: g('400', 400), id: 'flour' }] },
      { text: '1 bag flour', parts: [{ spec: unit('1', 1, 'bag'), id: 'flour' }] },
    ])
    expect(
      find(build([item('a', 'r1', 4)], [r], [], [tick(true, snap(400))]), 'flour').ticked,
    ).toBe(false)
  })

  it('treats some-only becoming quantified as an increase, but quantified to quantified-plus-some as not', () => {
    const quantified = flour(100)
    expect(
      find(build([item('a', 'r1', 4)], [quantified], [], [tick(true, snap(null, true))]), 'flour')
        .was,
    ).toBe('some')
    const withSome = one([
      { text: '400g flour', parts: [{ spec: g('400', 400), id: 'flour' }] },
      { text: 'flour for dusting', parts: [{ id: 'flour', note: 'for dusting' }] },
    ])
    expect(
      find(build([item('a', 'r1', 4)], [withSome], [], [tick(true, snap(400))]), 'flour').ticked,
    ).toBe(true)
  })

  it('lets a record with ticked false put an always-have item in its aisle', () => {
    const covered = build([item('a', 'r1', 4)], [flour(100)], ['flour'])
    expect(find(covered, 'flour').section).toBe('at_home')
    const out = find(
      build([item('a', 'r1', 4)], [flour(100)], ['flour'], [tick(false, null)]),
      'flour',
    )
    expect(out.section).toBe('aisle')
  })

  it('keeps a ticked always-have item ticked whatever the amount when it has no snapshot', () => {
    const out = find(
      build([item('a', 'r1', 4)], [flour(900)], ['flour'], [tick(true, null)]),
      'flour',
    )
    expect(out.ticked).toBe(true)
    expect(out.section).toBe('basket')
  })

  it('takes the later tick per key by tickedAt', () => {
    const out = find(
      build(
        [item('a', 'r1', 4)],
        [flour(300)],
        [],
        [tick(false, null, 2000), tick(true, snap(400), 1000)],
      ),
      'flour',
    )
    expect(out.ticked).toBe(false)
  })

  it('resolves two ticks with the same tickedAt the same way in either input order', () => {
    const run = (ticks: Tick[]) =>
      find(build([item('a', 'r1', 4)], [flour(300)], [], ticks), 'flour').ticked
    const on = tick(true, snap(400), 1000)
    const off = tick(false, null, 1000)
    expect(run([on, off])).toBe(run([off, on]))
    expect(run([on, off])).toBe(false)
  })

  it('keeps the tick of a removed recipe that comes back within its snapshot', () => {
    expect(build([], [flour(300)], [], [tick(true, snap(400))]).items).toEqual([])
    expect(
      find(build([item('a', 'r1', 4)], [flour(300)], [], [tick(true, snap(400))]), 'flour').ticked,
    ).toBe(true)
  })

  it('ignores the record of a key that changed (a corrected unresolved line)', () => {
    const r = one([{ text: '100g mystery', parts: [{ spec: g('100', 100), text: 'mystery' }] }])
    const stale: Tick = { key: 'unresolved:other', ticked: true, tickedAt: 1, snapshot: snap(100) }
    expect(find(build([item('a', 'r1', 4)], [r], [], [stale]), 'unresolved:mystery').ticked).toBe(
      false,
    )
  })

  it('lists the basket most recent tick first', () => {
    const r = one([
      { text: '100g flour', parts: [{ spec: g('100', 100), id: 'flour' }] },
      { text: '2 onions', parts: [{ spec: count('2', 2), id: 'onion' }] },
    ])
    const list = build(
      [item('a', 'r1', 4)],
      [r],
      [],
      [
        { key: 'flour', ticked: true, tickedAt: 5, snapshot: snap(100) },
        { key: 'onion', ticked: true, tickedAt: 9, snapshot: snap(2) },
      ],
    )
    expect(list.basket.map((i) => i.key)).toEqual(['onion', 'flour'])
    expect(list.toGet).toEqual({ remaining: 0, total: 2 })
  })
})
