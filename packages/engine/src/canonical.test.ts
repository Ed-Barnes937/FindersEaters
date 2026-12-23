import { describe, expect, it } from 'vitest'
import {
  defaultConfig,
  EngineOutput,
  lineHash,
  run,
  type ClefClient,
  type EngineConfig,
  type KbSnapshot,
  type Pin,
} from './index.ts'
import {
  choiceAnswer,
  extractAnswers,
  sourceOf,
  testDeps,
  testKb,
  type TestIngredient,
  tagAnswers,
} from './testing.ts'

// Stage 7, Canonicalise measure, and stage 9's plausibility check
// (docs/spec/engine-pipeline.md section 3, docs/spec/food-knowledge-base.md
// section 6, docs/spec/v0.1.md section 17.7). Clef answers line kind and
// labels the ingredient span, which resolves by rule through the KB name
// index; the measure stays the rules' reading. Only stage 7 and 9 flags are
// looked at.
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ingredients: TestIngredient[] = [
  { id: id(1), slug: 'basmati-rice', names: ['Basmati rice'] },
  { id: id(2), slug: 'beef-brisket', names: ['Beef brisket'] },
  { id: id(3), slug: 'cheddar', names: ['Cheddar'] },
  { id: id(4), slug: 'double-cream', names: ['Double cream'], measures: { dimension: 'volume' } },
  {
    id: id(5),
    slug: 'chickpeas',
    names: ['Chickpeas'],
    packs: [{ noun: 'tin', amount: 400, unit: 'g' }],
  },
  { id: id(6), slug: 'black-beans', names: ['Black beans'] },
  { id: id(7), slug: 'butter-beans', names: ['Butter beans'] },
  { id: id(8), slug: 'milk', names: ['Milk'], measures: { dimension: 'volume', gramsPerMl: 1.03 } },
  { id: id(9), slug: 'flour', names: ['Flour'], measures: { dimension: 'mass', gramsPerMl: 0.5 } },
  {
    id: id(10),
    slug: 'chicken-stock',
    names: ['Chicken stock'],
    measures: { dimension: 'volume' },
  },
  { id: id(11), slug: 'olive-oil', names: ['Olive oil'], measures: { dimension: 'volume' } },
  { id: id(12), slug: 'heavy-cream', names: ['Heavy cream'], measures: { dimension: 'volume' } },
  {
    id: id(13),
    slug: 'red-onion',
    names: ['Red onion'],
    measures: {
      dimension: 'count',
      itemName: 'onion',
      itemWeights: [
        { name: 'medium', grams: 150 },
        { name: 'large', grams: 240 },
      ],
      gramsPerMl: 0.6,
    },
  },
  {
    id: id(14),
    slug: 'potato',
    names: ['Potatoes'],
    measures: {
      dimension: 'mass',
      itemWeights: [
        { name: 'medium', grams: 200 },
        { name: 'large', grams: 300 },
      ],
    },
  },
  {
    id: id(15),
    slug: 'garlic',
    names: ['Garlic'],
    measures: { dimension: 'mass', itemWeights: [{ name: 'clove', grams: 5 }] },
  },
  {
    id: id(16),
    slug: 'coriander',
    names: ['Coriander'],
    packs: [{ noun: 'bunch', amount: 30, unit: 'g' }],
  },
  {
    id: id(17),
    slug: 'egg',
    names: ['Eggs'],
    measures: { dimension: 'count', itemName: 'egg', itemWeights: [{ name: 'medium', grams: 58 }] },
    packs: [{ noun: 'carton', amount: 6, unit: 'count' }],
  },
  { id: id(18), slug: 'saffron', names: ['Saffron'] },
  { id: id(19), slug: 'caster-sugar', names: ['Caster sugar'] },
  {
    id: id(20),
    slug: 'brown-sugar',
    names: ['Brown sugar'],
    measures: { dimension: 'mass', gramsPerMl: 0.8 },
  },
  {
    id: id(21),
    slug: 'ground-cumin',
    names: ['Ground cumin'],
    measures: { dimension: 'mass', gramsPerMl: 0.5 },
  },
  { id: id(22), slug: 'floury-potatoes', names: ['Floury potatoes'] },
  { id: id(23), slug: 'lemonade', names: ['Lemonade'], measures: { dimension: 'volume' } },
  // Two ingredients behind one best-ranked name: the rule leaves it to Clef (#132).
  {
    id: id(24),
    slug: 'mint-leaf',
    names: ['Mint'],
    measures: { dimension: 'mass', gramsPerMl: 0.1 },
  },
  { id: id(25), slug: 'mint-sauce', names: ['Mint'] },
  { id: id(26), slug: 'lemongrass', names: ['Lemongrass'] },
  // A mass ingredient whose item is a clove but whose default item weight is the bulb.
  {
    id: id(27),
    slug: 'smoked-garlic',
    names: ['Smoked garlic'],
    measures: {
      dimension: 'mass',
      itemName: 'clove',
      itemWeights: [
        { name: 'bulb', grams: 50 },
        { name: 'clove', grams: 8 },
      ],
    },
  },
]
const kb = testKb(ingredients)

/**
 * A fake Clef answering the line quantified and labelling `ingredient` as its
 * ingredient; where it is offered resolution candidates, it picks `pick`.
 */
const clefFor = (ingredient: string | null, pick?: string): ClefClient => ({
  ask: (request) => {
    if ('title' in request.state) return Promise.resolve(tagAnswers(request))
    const offered = request.questions['resolve'] as { criteria: object } | undefined
    return Promise.resolve({
      role: choiceAnswer('ingredient', ['header', 'ingredient', 'note']),
      compound: choiceAnswer('single', ['single', 'compound', 'alternatives']),
      kind: choiceAnswer('quantified', ['quantified', 'unquantified', 'not_ingredient']),
      ...extractAnswers(request.state['line'] as string, { ingredient }),
      ...(offered && pick ? { resolve: choiceAnswer(pick, Object.keys(offered.criteria)) } : {}),
    })
  },
})

async function runOn(
  line: string,
  ingredient: string | null,
  {
    sourceDomain = 'bbcgoodfood.com',
    config = defaultConfig,
    pins = [],
    knowledge = kb,
    pick,
  }: {
    sourceDomain?: string
    config?: EngineConfig
    pins?: Pin[]
    knowledge?: KbSnapshot | null
    pick?: string
  } = {},
) {
  const deps = testDeps({ kb: knowledge, config, clef: clefFor(ingredient, pick) })
  const output = await run(sourceOf([line], { sourceDomain }), pins, deps)
  expect(EngineOutput.parse(output)).toEqual(output)
  const flags = output.flags.filter((f) => ['implausible_amount', 'no_conversion'].includes(f.code))
  return { output, flags, part: output.lines[0]!.parts[0]! }
}

const grams = (min: number, max = min) => ({
  dimension: 'mass',
  unit: 'g',
  min: expect.closeTo(min, 2) as unknown,
  max: expect.closeTo(max, 2) as unknown,
})
const millilitres = (min: number, max = min) => ({
  dimension: 'volume',
  unit: 'ml',
  min: expect.closeTo(min, 2) as unknown,
  max: expect.closeTo(max, 2) as unknown,
})
const items = (min: number, max = min) => ({
  dimension: 'count',
  unit: 'count',
  min: expect.closeTo(min, 2) as unknown,
  max: expect.closeTo(max, 2) as unknown,
})

describe('canonical measure from unit facts', () => {
  it.each([
    ['grams', '200g basmati rice', 'basmati rice', grams(200)],
    ['a range of kilograms', '1-1.5kg beef brisket', 'beef brisket', grams(1000, 1500)],
    ['ounces', '8oz cheddar', 'cheddar', grams(226.8)],
    ['millilitres', '300ml double cream', 'double cream', millilitres(300)],
    [
      'a count of packs, through the stated pack size',
      '2 x 400g cans chickpeas',
      'chickpeas',
      grams(800),
    ],
    ['a pack size with no count', '400g can black beans', 'black beans', grams(400)],
    ['a bracketed pack size', '1 tin (400g) butter beans', 'butter beans', grams(400)],
    ['a two-measure expression in one dimension', '1 cup + 2 tbsp milk', 'milk', millilitres(280)],
  ])('converts %s', async (_name, line, ingredient, canonical) => {
    const { part, flags } = await runOn(line, ingredient)
    expect(part.canonical).toEqual({ source: 'derived', value: canonical })
    expect(flags).toEqual([])
  })

  it.each([
    ['a UK cup', 'bbcgoodfood.com', '1 cup chicken stock', 250],
    ['an Australian cup', 'taste.com.au', '1 cup chicken stock', 250],
    ['a US cup, 8 US fl oz', 'allrecipes.com', '1 cup chicken stock', 236.59],
    ['a UK tablespoon', 'bbcgoodfood.com', '1 tbsp olive oil', 15],
    ['a US tablespoon', 'allrecipes.com', '1 tbsp olive oil', 15],
    ['an Australian tablespoon', 'taste.com.au', '1 tbsp olive oil', 20],
    ['a UK pint', 'bbcgoodfood.com', '1 pint chicken stock', 568.26],
    ['a US pint', 'seriouseats.com', '1 pint heavy cream', 473.18],
  ])('converts %s under the unit system', async (_name, sourceDomain, line, ml) => {
    const ingredient = line.replace(/^1 \w+ /, '')
    expect((await runOn(line, ingredient, { sourceDomain })).part.canonical).toEqual({
      source: 'derived',
      value: millilitres(ml),
    })
  })

  it('leaves an ambiguous unit unknown while the unit system is unknown, with no flag', async () => {
    const { part, flags } = await runOn('1 cup chicken stock', 'chicken stock', {
      sourceDomain: 'example.com',
    })
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(flags).toEqual([])
  })
})

describe('canonical measure through the resolved ingredient', () => {
  it.each([
    // Density: volume to mass for a mass ingredient, mass to volume for a volume one.
    [
      'a spoon of a mass ingredient, by density',
      '1½ tsp ground cumin',
      'ground cumin',
      grams(3.75),
    ],
    // UK cup 250 ml, tablespoon 15 ml: 440-720 ml, at 0.5 g/ml.
    [
      'a minus expression of two ranges, by density',
      '2-3 cups minus 2-4 tbsp flour',
      'flour',
      grams(220, 360),
    ],
    ['grams of a volume ingredient, by density', '515g milk', 'milk', millilitres(500)],
    [
      'two measures across dimensions, by density',
      '1 cup plus 50g brown sugar',
      'brown sugar',
      grams(250),
    ],
    // Count: the item weights, the default size first.
    ['a count of a count ingredient', '2 red onions, finely chopped', 'red onions', items(2)],
    [
      'grams of a count ingredient, by its default item weight',
      '300g red onion',
      'red onion',
      items(2),
    ],
    [
      'a cup of a count ingredient, by density and item weight',
      '1 cup red onion',
      'red onion',
      items(1),
    ],
    [
      'a count of a mass ingredient, by its default item weight',
      '2 potatoes',
      'potatoes',
      grams(400),
    ],
    ['a count with a size word, by that size', '2 large potatoes', 'potatoes', grams(600)],
    ['a unit that names an item weight', '3 cloves garlic', 'garlic', grams(15)],
    [
      'a unit that names an item weight and the item, by the weight it names',
      '3 cloves smoked garlic',
      'smoked garlic',
      grams(24),
    ],
    // Typical packs: a pack unit with no stated pack size.
    ['a pack unit, by the typical pack', '1 bunch coriander', 'coriander', grams(30)],
    ['a pack counted in items', '2 cartons eggs', 'eggs', items(12)],
  ])('converts %s', async (_name, line, ingredient, canonical) => {
    const { part, flags } = await runOn(line, ingredient)
    expect(part.canonical).toEqual({ source: 'derived', value: canonical })
    expect(flags).toEqual([])
  })

  it('converts through a pinned ingredient', async () => {
    const line = '300g red onion'
    const pin: Pin = {
      scope: 'line',
      lineIndex: 0,
      partIndex: 0,
      lineHash: lineHash(line),
      field: 'ingredient',
      value: id(14),
    }
    const { part } = await runOn(line, 'red onion', { pins: [pin] })
    expect(part.resolution).toEqual({
      source: 'correction',
      value: { kind: 'exact', ingredientId: id(14) },
    })
    expect(part.canonical).toEqual({ source: 'derived', value: grams(300) })
  })

  it.each([
    ['exact', '2 tbsp mint', 'mint'],
    ['parent', '2 tbsp garden mint', 'garden mint'],
  ])('converts through an ingredient Clef resolved as %s', async (kind, line, ingredient) => {
    const { part, flags } = await runOn(line, ingredient, { pick: 'mint-leaf' })
    expect(part.resolution).toMatchObject({
      source: 'model',
      value: { kind, ingredientId: id(24) },
    })
    // 2 UK tablespoons are 30 ml; mint leaf is 0.1 g/ml.
    expect(part.canonical).toEqual({ source: 'derived', value: grams(3) })
    expect(flags).toEqual([])
  })
})

// Tooling run before a KB artifact is built has no KB: a pinned ingredient is
// then mass with no conversions or packs.
describe('canonical measure without a knowledge base', () => {
  const pinned = (line: string): Pin => ({
    scope: 'line',
    lineIndex: 0,
    partIndex: 0,
    lineHash: lineHash(line),
    field: 'ingredient',
    value: id(13),
  })

  it('converts a mass of a pinned ingredient to grams', async () => {
    const line = '300g red onion'
    const { output, part, flags } = await runOn(line, 'red onion', {
      knowledge: null,
      pins: [pinned(line)],
    })
    expect(output.kbVersion).toBe('none')
    expect(part.canonical).toEqual({ source: 'derived', value: grams(300) })
    expect(flags).toEqual([])
  })

  it('keeps a count of a pinned ingredient as written and raises an info flag', async () => {
    const line = '2 red onions'
    const { part, flags } = await runOn(line, 'red onions', {
      knowledge: null,
      pins: [pinned(line)],
    })
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(flags.map((f) => f.code)).toEqual(['no_conversion'])
  })

  it('gives an unpinned line no canonical measure and no flag', async () => {
    const { part, flags } = await runOn('300g red onion', 'red onion', { knowledge: null })
    expect(part.resolution).toEqual({ source: null, value: null })
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(flags).toEqual([])
  })
})

describe('no conversion path', () => {
  // The span highlights the amount as written, with its unit and any second measure.
  const noConversion = (answer: unknown, span: [number, number]) => ({
    target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'quantity' },
    code: 'no_conversion',
    severity: 'info',
    answer,
    alternatives: [],
    span,
    related: null,
  })

  it.each([
    ['a count-like unit with no item weight or pack', 'a pinch of saffron', 'saffron', [0, 7]],
    ['a count with no item weights', '2 lemongrass', 'lemongrass', [0, 1]],
    ['a volume of a mass ingredient with no density', '1 cup caster sugar', 'caster sugar', [0, 5]],
    [
      'two measures across dimensions with no density',
      '1 cup plus 50g caster sugar',
      'caster sugar',
      [0, 14],
    ],
    ['a pack unit with no stated or typical pack', '1 tin basmati rice', 'basmati rice', [0, 5]],
  ] as const)(
    'keeps %s as written and raises an info flag',
    async (_name, line, ingredient, span) => {
      const { part, flags } = await runOn(line, ingredient)
      expect(part.resolution.value?.kind).toBe('exact')
      expect(part.canonical).toEqual({ source: null, value: null })
      expect(flags).toEqual([noConversion(part.quantity.value, [...span])])
    },
  )

  it.each([
    [
      'an unresolved line',
      '200g dragon fruit',
      'dragon fruit',
      { source: 'rule', value: { kind: 'unresolved', ingredientId: null } },
    ],
    ['a line whose resolution is still open', '2 tbsp mint', 'mint', { source: null, value: null }],
    ['an unquantified line', 'salt, to taste', null, expect.anything()],
    // Tap water is not an ingredient: stage 7 and the plausibility check skip it.
    ['a not-an-ingredient line', '6 l water', null, { source: 'rule', value: null }],
  ])('skips %s: no canonical measure and no flag', async (_name, line, ingredient, resolution) => {
    const { output, part } = await runOn(line, ingredient)
    expect(part.resolution).toEqual(resolution)
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(
      output.flags.filter((f) => f.code === 'no_conversion' || f.code === 'implausible_amount'),
    ).toEqual([])
  })

  it('raises no flag at all for a not-an-ingredient line over the limits', async () => {
    const { output, part } = await runOn('6 l water', null)
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(output.flags).toEqual([])
  })
})

describe('implausible amounts', () => {
  const implausible = (answer: unknown, span: [number, number]) => ({
    target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'quantity' },
    code: 'implausible_amount',
    severity: 'check',
    answer,
    alternatives: [],
    span,
    related: null,
  })

  it.each([
    ['over 5 kg', '6kg floury potatoes', 'floury potatoes', grams(6000), [0, 3]],
    ['over 5 l', '3 x 2l bottles lemonade', 'lemonade', millilitres(6000), [0, 14]],
  ] as const)('flags a canonical amount %s', async (_name, line, ingredient, canonical, span) => {
    const { flags } = await runOn(line, ingredient)
    expect(flags).toEqual([implausible(canonical, [...span])])
  })

  it('does not flag the limits themselves', async () => {
    expect((await runOn('5kg floury potatoes', 'floury potatoes')).flags).toEqual([])
    expect((await runOn('5 l chicken stock', 'chicken stock')).flags).toEqual([])
  })

  it('applies no mass or volume limit to a count', async () => {
    expect((await runOn('5001 eggs', 'eggs')).flags).toEqual([])
  })

  it('flags a zero amount, with or without a canonical amount', async () => {
    expect((await runOn('0g caster sugar', 'caster sugar')).flags).toEqual([
      implausible(grams(0), [0, 2]),
    ])
    const { flags, part } = await runOn('0 dragon fruit', 'dragon fruit')
    expect(flags).toEqual([implausible(part.quantity.value, [0, 1])])
  })

  it('reads its limits from configuration', async () => {
    const config: EngineConfig = {
      ...defaultConfig,
      plausibility: { maxGrams: 10000, maxMillilitres: 5000, flagZero: false },
    }
    expect((await runOn('6kg floury potatoes', 'floury potatoes', { config })).flags).toEqual([])
    expect((await runOn('0g caster sugar', 'caster sugar', { config })).flags).toEqual([])
  })
})
