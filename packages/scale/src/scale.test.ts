import { describe, expect, it } from 'vitest'
import { scale, type ScaleRecipe } from './scale.ts'
import { line, plain, type Spec } from './testing.ts'

// A knowledge base with the two flags on a few ids, as the real one inherits them.
const kb = {
  wholeOnly: (id: string) => ['egg', 'bay-leaf'].includes(id),
  seasoning: () => false,
  packs: () => [],
}

/** One recipe line: its text, its specs and the ingredient it resolved to. */
interface L {
  text: string
  specs?: Spec[]
  ingredient?: string
}

function recipe(
  servings: number | null,
  lines: L[],
  unitSystem: 'uk' | 'us' | 'au' = 'uk',
): ScaleRecipe {
  return {
    servings,
    unitSystem,
    text: lines.map((l) => l.text),
    lines: lines.map((l, i) => (l.specs ? line(i, l.text, l.specs) : plain(i))),
    ingredient: (lineIndex) => lines[lineIndex]?.ingredient ?? null,
  }
}

const texts = (r: ReturnType<typeof scale>) => r.lines.map((l) => l.text)

const tsp = (qty: string, min: number): Spec => ({ qty, min, unit: { text: 'tsp', id: 'tsp' } })

describe('the factor (scaling.md section 2)', () => {
  const lines = [{ text: '2 tsp garam masala', specs: [tsp('2', 2)] }]

  it('is target over servings', () => {
    expect(scale(recipe(4, lines), 8, kb).factor).toBe(2)
    expect(scale(recipe(4, lines), 2, kb).factor).toBe(0.5)
    expect(scale(recipe(4, lines), 6, kb).factor).toBe(1.5)
  })

  it('is 1 when the target is null (as written)', () => {
    const out = scale(recipe(4, lines), null, kb)
    expect(out.factor).toBe(1)
    expect(out.scaled).toBe(false)
  })

  it('is 1 whatever the target when servings are unknown (D13)', () => {
    const out = scale(recipe(null, lines), 6, kb)
    expect(out.factor).toBe(1)
    expect(texts(out)).toEqual(['2 tsp garam masala'])
  })

  it('takes decimal servings (D14)', () => {
    expect(scale(recipe(2.5, lines), 5, kb).factor).toBe(2)
    expect(scale(recipe(4, lines), 1.5, kb).factor).toBe(0.375)
  })

  it('rejects a target that is not a positive number', () => {
    expect(() => scale(recipe(4, lines), 0, kb)).toThrow(RangeError)
    expect(() => scale(recipe(4, lines), -1, kb)).toThrow(RangeError)
    expect(() => scale(recipe(4, lines), Number.NaN, kb)).toThrow(RangeError)
  })

  it('labels the factor for the badge', () => {
    expect(scale(recipe(4, lines), 8, kb).factorLabel).toBe('×2')
    expect(scale(recipe(4, lines), 2, kb).factorLabel).toBe('×½')
    expect(scale(recipe(4, lines), 6, kb).factorLabel).toBe('×1.5')
    expect(scale(recipe(4, lines), 4, kb).factorLabel).toBeNull()
  })

  it('treats a ranged yield as its lower bound: serves 4-6 recorded as 4, plan item 2', () => {
    expect(scale(recipe(4, lines), 2, kb).factor).toBe(0.5)
  })
})

describe('lines at a factor other than 1 (scaling.md section 4)', () => {
  it('shows the original text unchanged at factor 1', () => {
    const r = recipe(4, [
      { text: '2 large onions, finely sliced', specs: [{ qty: '2', min: 2 }] },
      {
        text: '1½ cups flour',
        specs: [{ qty: '1½', min: 1.5, unit: { text: 'cups', id: 'cup' } }],
      },
    ])
    expect(texts(scale(r, 4, kb))).toEqual(['2 large onions, finely sliced', '1½ cups flour'])
    expect(texts(scale(r, null, kb))).toEqual(['2 large onions, finely sliced', '1½ cups flour'])
  })

  it('replaces only the quantity span: 2 large onions becomes 4 large onions', () => {
    const r = recipe(4, [{ text: '2 large onions, finely sliced', specs: [{ qty: '2', min: 2 }] }])
    expect(texts(scale(r, 8, kb))).toEqual(['4 large onions, finely sliced'])
  })

  it('keeps units as written: 2 tbsp doubles to 4 tbsp', () => {
    const r = recipe(4, [
      {
        text: '2 tbsp olive oil',
        specs: [{ qty: '2', min: 2, unit: { text: 'tbsp', id: 'tbsp' } }],
      },
    ])
    expect(texts(scale(r, 8, kb))).toEqual(['4 tbsp olive oil'])
  })

  it('leaves headers and unquantified lines alone', () => {
    const r = recipe(4, [{ text: 'For the sauce' }, { text: 'salt, to taste' }])
    expect(texts(scale(r, 8, kb))).toEqual(['For the sauce', 'salt, to taste'])
  })

  it('rounds to kitchen fractions: 1½ tbsp, ⅔ cup, 1½ onions', () => {
    const tbsp = {
      text: '1 tbsp oil',
      specs: [{ qty: '1', min: 1, unit: { text: 'tbsp', id: 'tbsp' } }],
    }
    expect(texts(scale(recipe(4, [tbsp]), 6, kb))).toEqual(['1½ tbsp oil'])
    const cup = {
      text: '1 cup milk',
      specs: [{ qty: '1', min: 1, unit: { text: 'cup', id: 'cup' } }],
    }
    expect(texts(scale(recipe(3, [cup]), 2, kb))).toEqual(['⅔ cup milk'])
    const onion = { text: '1 onion', specs: [{ qty: '1', min: 1 }] }
    expect(texts(scale(recipe(4, [onion]), 6, kb))).toEqual(['1½ onion'])
  })

  it('never shows zero: below the smallest step shows the smallest step', () => {
    const r = recipe(8, [
      { text: '½ tsp salt', specs: [{ qty: '½', min: 0.5, unit: { text: 'tsp', id: 'tsp' } }] },
      { text: '3g saffron', specs: [{ qty: '3', min: 3, unit: { text: 'g', id: 'g' } }] },
    ])
    expect(texts(scale(r, 1, kb))).toEqual(['¼ tsp salt', '0.5g saffron'])
  })

  it('rounds g and ml by size and steps up to kg and l', () => {
    const g = (text: string, n: number): L => ({
      text,
      specs: [{ qty: String(n), min: n, unit: { text: 'g', id: 'g' } }],
    })
    const r = recipe(4, [
      g('250g flour', 250),
      g('500g mince', 500),
      g('15g butter', 15),
      g('120g sugar', 120),
    ])
    expect(texts(scale(r, 8, kb))).toEqual(['500g flour', '1kg mince', '30g butter', '240g sugar'])
    expect(texts(scale(r, 5, kb))).toEqual(['310g flour', '630g mince', '20g butter', '150g sugar'])
    expect(texts(scale(r, 10, kb))).toEqual([
      '630g flour',
      '1.3kg mince',
      '40g butter',
      '300g sugar',
    ])
  })

  it('writes the stepped-up unit with its own short text: 1000 g to 1 kg, 2 litres to 5 l', () => {
    const r = recipe(2, [
      { text: '600 g beef', specs: [{ qty: '600', min: 600, unit: { text: 'g', id: 'g' } }] },
      { text: '1 l stock', specs: [{ qty: '1', min: 1, unit: { text: 'l', id: 'l' } }] },
    ])
    expect(texts(scale(r, 4, kb))).toEqual(['1.2 kg beef', '2 l stock'])
    expect(texts(scale(r, 1, kb))).toEqual(['300 g beef', '500 ml stock'])
  })

  it('scales both ends of a range, and shows one number when they round together', () => {
    const cloves = {
      text: '2-3 cloves garlic',
      specs: [{ qty: '2-3', min: 2, max: 3, unit: { text: 'cloves', id: 'clove' } }],
    }
    expect(texts(scale(recipe(2, [cloves]), 4, kb))).toEqual(['4-6 cloves garlic'])
    const tight = {
      text: '4-5g yeast',
      specs: [{ qty: '4-5', min: 4, max: 5, unit: { text: 'g', id: 'g' } }],
    }
    expect(texts(scale(recipe(10, [tight]), 1, kb))).toEqual(['0.5g yeast'])
    expect(texts(scale(recipe(4, [tight]), 6, kb))).toEqual(['6-7.5g yeast'])
  })

  it('scales an alternative measure, each rounded in its own unit', () => {
    const r = recipe(4, [
      {
        text: '250g/9oz flour',
        specs: [
          {
            qty: '250',
            min: 250,
            unit: { text: 'g', id: 'g' },
            alt: { qty: '9', min: 9, unit: 'oz' },
          },
        ],
      },
    ])
    expect(texts(scale(r, 6, kb))).toEqual(['380g/13½oz flour'])
  })

  it('scales the pack count and not the pack size: 1 x 400g tin to 2 x 400g tins', () => {
    const r = recipe(2, [
      {
        text: '1 x 400g tin chopped tomatoes',
        specs: [
          {
            qty: '1',
            min: 1,
            unit: { text: 'tin', id: 'tin' },
            pack: { qty: '400g', min: 400, unit: 'g' },
          },
        ],
      },
    ])
    expect(texts(scale(r, 4, kb))).toEqual(['2 x 400g tins chopped tomatoes'])
    const three = {
      text: '3 x 400g tins tomatoes',
      specs: [
        {
          qty: '3',
          min: 3,
          unit: { text: 'tins', id: 'tin' },
          pack: { qty: '400g', min: 400, unit: 'g' },
        },
      ],
    }
    expect(texts(scale(recipe(4, [three]), 2, kb))).toEqual(['1½ x 400g tins (600 g) tomatoes'])
  })

  it('pluralises cups, pints and long-form spoons but leaves abbreviations alone', () => {
    const one = (text: string, id: string, word: string): L => ({
      text,
      specs: [{ qty: '1', min: 1, unit: { text: word, id } }],
    })
    const run = (l: L, target: number) => texts(scale(recipe(4, [l]), target, kb))[0]
    const cup = one('1 cup rice', 'cup', 'cup')
    expect(run(cup, 6)).toBe('1½ cups rice')
    expect(run(cup, 8)).toBe('2 cups rice')
    expect(run(cup, 2)).toBe('½ cup rice')
    expect(run(one('1 pint milk', 'pint', 'pint'), 8)).toBe('2 pints milk')
    expect(run(one('1 tablespoon oil', 'tbsp', 'tablespoon'), 8)).toBe('2 tablespoons oil')
    expect(run(one('1 teaspoon salt', 'tsp', 'teaspoon'), 8)).toBe('2 teaspoons salt')
    expect(run(one('1 tbsp oil', 'tbsp', 'tbsp'), 8)).toBe('2 tbsp oil')
    expect(run(one('1 tsp salt', 'tsp', 'tsp'), 8)).toBe('2 tsp salt')
  })

  it('shows a stated parenthesised pack size once, scaled, wherever it sits', () => {
    const after: L = {
      text: '1 tin (400g) tomatoes',
      specs: [
        {
          qty: '1',
          min: 1,
          unit: { text: 'tin', id: 'tin' },
          pack: { qty: '400g', min: 400, unit: 'g' },
        },
      ],
    }
    expect(texts(scale(recipe(4, [after]), 6, kb))).toEqual(['1½ tins (600 g) tomatoes'])
    const before: L = {
      text: '1 (400g) tin tomatoes',
      specs: [
        {
          qty: '1',
          min: 1,
          unit: { text: 'tin', id: 'tin' },
          pack: { qty: '400g', min: 400, unit: 'g' },
        },
      ],
    }
    expect(texts(scale(recipe(4, [before]), 6, kb))).toEqual(['1½ (600 g) tins tomatoes'])
  })

  it('uses the singular unit for one or less: 1 tin halves to ½ tin, 2 tins to 1 tin', () => {
    const tin = (text: string, qty: string, n: number, unit: string): L => ({
      text,
      specs: [{ qty, min: n, unit: { text: unit, id: 'tin' } }],
    })
    expect(texts(scale(recipe(4, [tin('1 tin chopped tomatoes', '1', 1, 'tin')]), 2, kb))).toEqual([
      '½ tin chopped tomatoes',
    ])
    expect(texts(scale(recipe(4, [tin('2 tins beans', '2', 2, 'tins')]), 2, kb))).toEqual([
      '1 tin beans',
    ])
    expect(texts(scale(recipe(4, [tin('1 tin beans', '1', 1, 'tin')]), 8, kb))).toEqual([
      '2 tins beans',
    ])
  })

  it('scales each measure of an arithmetic quantity on its own and keeps the operator', () => {
    const r = recipe(4, [
      {
        text: '1 cup plus 2 tbsp flour',
        specs: [
          {
            qty: '1',
            min: 1,
            unit: { text: 'cup', id: 'cup' },
            arith: { operator: 'plus', qty: '2', min: 2, unit: 'tbsp' },
          },
        ],
      },
    ])
    expect(texts(scale(r, 8, kb))).toEqual(['2 cups plus 4 tbsp flour'])
    const out = scale(r, 8, kb).lines[0]!.parts[0]!
    expect(out.amount?.arithmetic).toEqual({
      operator: 'plus',
      second: { min: 4, max: 4, unit: 'tbsp' },
    })
  })

  it('shows a metric hint for non-metric lines, scaled with the line', () => {
    const rice = {
      text: '1 cup long grain rice',
      specs: [
        {
          qty: '1',
          min: 1,
          unit: { text: 'cup', id: 'cup' },
          canonical: { dimension: 'mass' as const, unit: 'g' as const, min: 185 },
        },
      ],
    }
    expect(scale(recipe(4, [rice]), 4, kb).lines[0]!.parts[0]!.hint).toBe('(185 g)')
    expect(scale(recipe(4, [rice]), 6, kb).lines[0]!.parts[0]!.hint).toBe('(280 g)')
    expect(scale(recipe(4, [rice]), 8, kb).lines[0]!.parts[0]!.hint).toBe('(370 g)')
  })

  it('gives no metric hint when the canonical measure is a count', () => {
    const onion = {
      text: '1 cup chopped red onion',
      specs: [
        {
          qty: '1',
          min: 1,
          unit: { text: 'cup', id: 'cup' },
          canonical: { dimension: 'count' as const, unit: 'count' as const, min: 1 },
        },
      ],
    }
    expect(scale(recipe(4, [onion]), 4, kb).lines[0]!.parts[0]!.hint).toBeNull()
  })

  it('gives no hint for metric lines or UK spoons, but one for an Australian tablespoon', () => {
    const g = {
      text: '100g flour',
      specs: [
        {
          qty: '100',
          min: 100,
          unit: { text: 'g', id: 'g' },
          canonical: { dimension: 'mass' as const, unit: 'g' as const, min: 100 },
        },
      ],
    }
    const tbsp = {
      text: '1 tbsp oil',
      specs: [
        {
          qty: '1',
          min: 1,
          unit: { text: 'tbsp', id: 'tbsp' },
          canonical: { dimension: 'volume' as const, unit: 'ml' as const, min: 20 },
        },
      ],
    }
    expect(scale(recipe(4, [g]), 4, kb).lines[0]!.parts[0]!.hint).toBeNull()
    expect(scale(recipe(4, [tbsp], 'uk'), 4, kb).lines[0]!.parts[0]!.hint).toBeNull()
    expect(scale(recipe(4, [tbsp], 'au'), 4, kb).lines[0]!.parts[0]!.hint).toBe('(20 ml)')
  })
})

describe('whole-only counts (scaling.md section 6, 8)', () => {
  const eggs = (text: string, n: number, extra: Partial<L> = {}): L => ({
    text,
    specs: [{ qty: String(n), min: n }],
    ingredient: 'egg',
    ...extra,
  })

  it('carbonara serves 2 with 3 eggs, plan item 3: 4.5 rounds to 5, Rounded from 4½', () => {
    const out = scale(recipe(2, [eggs('3 eggs', 3)]), 3, kb)
    expect(out.factor).toBe(1.5)
    expect(texts(out)).toEqual(['5 eggs'])
    expect(out.lines[0]!.parts[0]!.notes).toEqual([{ kind: 'whole_only', text: 'Rounded from 4½' }])
  })

  it('halving 3 eggs gives 2, Rounded from 1½', () => {
    const out = scale(recipe(4, [eggs('3 eggs', 3)]), 2, kb)
    expect(texts(out)).toEqual(['2 eggs'])
    expect(out.lines[0]!.parts[0]!.notes[0]!.text).toBe('Rounded from 1½')
  })

  it('is never below 1', () => {
    const out = scale(
      recipe(8, [{ text: '1 bay leaf', specs: [{ qty: '1', min: 1 }], ingredient: 'bay-leaf' }]),
      1,
      kb,
    )
    expect(texts(out)).toEqual(['1 bay leaf'])
    expect(out.lines[0]!.parts[0]!.notes[0]!.text).toBe('Rounded from ¼')
  })

  it('bay leaves 3 at x1.5 become 5 (4½)', () => {
    const out = scale(
      recipe(4, [{ text: '3 bay leaves', specs: [{ qty: '3', min: 3 }], ingredient: 'bay-leaf' }]),
      6,
      kb,
    )
    expect(texts(out)).toEqual(['5 bay leaves'])
  })

  it('adds no note when the scaled count is already whole', () => {
    const out = scale(recipe(4, [eggs('3 eggs', 3)]), 8, kb)
    expect(texts(out)).toEqual(['6 eggs'])
    expect(out.lines[0]!.parts[0]!.notes).toEqual([])
  })

  it('rounds the use amount too, so shopping buys what the cook will use', () => {
    const out = scale(recipe(2, [eggs('3 eggs', 3)]), 3, kb)
    expect(out.lines[0]!.parts[0]!.use).toEqual({ amount: 5, unit: null })
  })

  it('rounds both ends of a range of counts', () => {
    const out = scale(
      recipe(2, [eggs('1-2 eggs', 1, { specs: [{ qty: '1-2', min: 1, max: 2 }] })]),
      3,
      kb,
    )
    expect(texts(out)).toEqual(['2-3 eggs'])
    expect(out.lines[0]!.parts[0]!.notes[0]!.text).toBe('Rounded from 1½-3')
  })

  it('does not round the same ingredient given by weight or volume', () => {
    const byWeight = {
      text: '100g egg white',
      specs: [{ qty: '100', min: 100, unit: { text: 'g', id: 'g' } }],
      ingredient: 'egg',
    }
    const out = scale(recipe(4, [byWeight]), 6, kb)
    expect(texts(out)).toEqual(['150g egg white'])
    expect(out.lines[0]!.parts[0]!.notes).toEqual([])
    const byCup = {
      text: '1 cup egg whites',
      specs: [{ qty: '1', min: 1, unit: { text: 'cup', id: 'cup' } }],
      ingredient: 'egg',
    }
    expect(texts(scale(recipe(4, [byCup]), 6, kb))).toEqual(['1½ cups egg whites'])
  })

  it('treats a missing flag as false: unresolved and unflagged ingredients scale linearly', () => {
    const plainOnion = { text: '3 onions', specs: [{ qty: '3', min: 3 }], ingredient: 'onion' }
    const unresolved = { text: '3 mystery things', specs: [{ qty: '3', min: 3 }] }
    expect(texts(scale(recipe(4, [plainOnion, unresolved]), 6, kb))).toEqual([
      '4½ onions',
      '4½ mystery things',
    ])
  })
})

describe('the use amount', () => {
  it('is the scaled max of a range, unrounded for display', () => {
    const out = scale(
      recipe(2, [
        {
          text: '2-3 cloves garlic',
          specs: [{ qty: '2-3', min: 2, max: 3, unit: { text: 'cloves', id: 'clove' } }],
        },
      ]),
      3,
      kb,
    )
    expect(out.lines[0]!.parts[0]!.use).toEqual({ amount: 4.5, unit: 'clove' })
  })

  it('is the as-written amount at factor 1', () => {
    const out = scale(recipe(4, [{ text: '2 tsp salt', specs: [tsp('2', 2)] }]), null, kb)
    expect(out.lines[0]!.parts[0]!.use).toEqual({ amount: 2, unit: 'tsp' })
  })

  it('is null for an arithmetic quantity (shopping evaluates its two measures)', () => {
    const out = scale(
      recipe(4, [
        {
          text: '1 cup plus 2 tbsp flour',
          specs: [
            {
              qty: '1',
              min: 1,
              unit: { text: 'cup', id: 'cup' },
              arith: { operator: 'plus', qty: '2', min: 2, unit: 'tbsp' },
            },
          ],
        },
      ]),
      8,
      kb,
    )
    expect(out.lines[0]!.parts[0]!.use).toBeNull()
  })
})

describe('compound lines', () => {
  it('scales each part by its own span', () => {
    const text = '2 tbsp oil and 3 cloves garlic'
    const r = recipe(2, [
      {
        text,
        specs: [
          { qty: '2', min: 2, unit: { text: 'tbsp', id: 'tbsp' } },
          { qty: '3', min: 3, unit: { text: 'cloves', id: 'clove' } },
        ],
      },
    ])
    expect(texts(scale(r, 4, kb))).toEqual(['4 tbsp oil and 6 cloves garlic'])
  })
})
