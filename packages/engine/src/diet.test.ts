import type { Dietary } from '@finders-eaters/kb/snapshot'
import { describe, expect, it } from 'vitest'
import {
  EngineOutput,
  Line,
  lineHash,
  run,
  type ClefClient,
  type LineKind,
  type Pin,
  type Split,
} from './index.ts'
import { deriveDiet } from './stages/diet.ts'
import { choiceAnswer, extractAnswers, sourceOf, testDeps, testKb, tagAnswers } from './testing.ts'

// Stage 8's derived diet (docs/spec/tag-taxonomy.md, "Dietary derivation"):
// a value applies only when every counted line resolves to an ingredient
// whose knowledge-base facts allow it. Unknown blocks the tag.

const none: Dietary = {
  contains_meat_poultry: 'no',
  contains_fish_shellfish: 'no',
  contains_other_animal_product: 'no',
  contains_gluten: 'no',
  contains_milk: 'no',
  contains_egg: 'no',
  contains_tree_nuts_or_peanuts: 'no',
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ONION = id(1)
const OLIVE_OIL = id(2)
const DAIRY = id(3)
const BUTTER = id(4)
const CHICKEN = id(5)
const CHICKEN_STOCK = id(6)
const HONEY = id(7)
const GELATINE = id(8)
const CHEESE = id(9)
const PARMESAN = id(10)
const FLOUR = id(11)
const MYSTERY = id(12)
const SALT = id(13)
const CORIANDER_LEAF = id(14)
const CORIANDER_SEED = id(15)
const ALMOND = id(16)
const SALMON = id(17)
const EGG = id(18)
const RENNET = id(19)
const ANIMAL_RENNET = id(20)

const kb = testKb([
  { id: ONION, slug: 'onion', names: ['Onion'], dietary: none },
  { id: OLIVE_OIL, slug: 'olive-oil', names: ['Olive oil'], dietary: none },
  { id: SALT, slug: 'salt', names: ['Salt'], dietary: none },
  {
    id: DAIRY,
    slug: 'dairy',
    names: ['Dairy'],
    // As the KB's own layer has it: dairy and egg carry "other animal product" as yes.
    dietary: { ...none, contains_milk: 'yes', contains_other_animal_product: 'yes' },
  },
  { id: BUTTER, slug: 'butter', names: ['Butter'], parents: [DAIRY] },
  { id: CHEESE, slug: 'cheese', names: ['Cheese'], parents: [DAIRY] },
  { id: PARMESAN, slug: 'parmesan', names: ['Parmesan'], parents: [CHEESE] },
  {
    id: EGG,
    slug: 'egg',
    names: ['Eggs'],
    dietary: { ...none, contains_egg: 'yes', contains_other_animal_product: 'yes' },
  },
  {
    id: CHICKEN,
    slug: 'chicken',
    names: ['Chicken'],
    dietary: { ...none, contains_meat_poultry: 'yes' },
  },
  // Made from chicken: it inherits "contains meat" without having it set.
  { id: CHICKEN_STOCK, slug: 'chicken-stock', names: ['Chicken stock'], madeFrom: [CHICKEN] },
  {
    id: SALMON,
    slug: 'salmon',
    names: ['Salmon'],
    dietary: { ...none, contains_fish_shellfish: 'yes' },
  },
  {
    id: HONEY,
    slug: 'honey',
    names: ['Honey'],
    dietary: { ...none, contains_other_animal_product: 'yes' },
  },
  {
    id: GELATINE,
    slug: 'gelatin',
    names: ['Gelatine'],
    dietary: { ...none, contains_other_animal_product: 'yes' },
  },
  { id: FLOUR, slug: 'flour', names: ['Flour'], dietary: { ...none, contains_gluten: 'yes' } },
  {
    id: ALMOND,
    slug: 'almond',
    names: ['Almonds'],
    dietary: { ...none, contains_tree_nuts_or_peanuts: 'yes' },
  },
  {
    id: RENNET,
    slug: 'rennet',
    names: ['Rennet'],
    dietary: { ...none, contains_other_animal_product: 'yes' },
  },
  { id: ANIMAL_RENNET, slug: 'animal-rennet', names: ['Animal rennet'], parents: [RENNET] },
  { id: MYSTERY, slug: 'mystery-sauce', names: ['Mystery sauce'] },
  // Two ingredients behind one name: the rule cannot settle it, so it waits for Clef (#132).
  { id: CORIANDER_LEAF, slug: 'coriander-leaf', names: ['Coriander'], dietary: none },
  { id: CORIANDER_SEED, slug: 'coriander-seed', names: ['Coriander'], dietary: none },
])

const ALL = [
  'vegan',
  'vegetarian',
  'pescatarian',
  'gluten_free',
  'dairy_free',
  'egg_free',
  'nut_free',
] as const

/**
 * A line and what the fake Clef says of it: its kind, ingredient words, (if
 * not single) its structure and (where offered candidates) its pick.
 */
type Labelled = [
  line: string,
  kind: LineKind,
  ingredient: string | null,
  compound?: Split,
  pick?: string,
]

const LINES: Record<string, Labelled> = {
  onion: ['1 onion', 'quantified', 'onion'],
  oil: ['30ml olive oil', 'quantified', 'olive oil'],
  salt: ['salt, to taste', 'unquantified', 'salt'],
  water: ['500ml boiling water', 'not_ingredient', null],
  butter: ['50g butter', 'quantified', 'butter'],
  egg: ['2 eggs', 'quantified', 'eggs'],
  chicken: ['2 chicken thighs', 'quantified', 'chicken'],
  stock: ['500ml chicken stock', 'quantified', 'chicken stock'],
  salmon: ['300g salmon', 'quantified', 'salmon'],
  honey: ['20g honey', 'quantified', 'honey'],
  gelatine: ['4 sheets gelatine', 'quantified', 'gelatine'],
  parmesan: ['parmesan, to serve (optional)', 'unquantified', 'parmesan'],
  flour: ['200g flour', 'quantified', 'flour'],
  almonds: ['50g almonds', 'quantified', 'almonds'],
  mystery: ['50ml mystery sauce', 'quantified', 'mystery sauce'],
  dragonfruit: ['1 dragonfruit', 'quantified', 'dragonfruit'],
  coriander: ['5g coriander', 'quantified', 'coriander', undefined, 'none'],
  rennet: ['1 tsp rennet', 'quantified', 'rennet'],
  animalRennet: ['1 tsp animal rennet', 'quantified', 'animal rennet'],
  butterOrOil: ['50g butter or olive oil', 'quantified', 'butter', 'alternatives', 'olive-oil'],
  saltedButter: ['50g salted butter', 'quantified', 'salted butter', undefined, 'butter'],
}

/** A fake Clef labelling each line as `LINES` says. */
const clef: ClefClient = {
  ask: (request) => {
    if ('title' in request.state) return Promise.resolve(tagAnswers(request))
    const line = request.state['line'] as string
    const labelled = Object.values(LINES).find(([text]) => text === line)
    if (!labelled) return Promise.reject(new Error(`no labels for "${line}"`))
    const offered = request.questions['resolve'] as { criteria: object } | undefined
    const pick = labelled[4]
    return Promise.resolve({
      role: choiceAnswer('ingredient', ['header', 'ingredient', 'note']),
      compound: choiceAnswer(labelled[3] ?? 'single', ['single', 'compound', 'alternatives']),
      kind: choiceAnswer(labelled[1], ['quantified', 'unquantified', 'not_ingredient']),
      ...extractAnswers(line, { ingredient: labelled[2] }),
      ...(offered && pick ? { resolve: choiceAnswer(pick, Object.keys(offered.criteria)) } : {}),
    })
  },
}

async function dietOf(
  lines: (keyof typeof LINES | { text: string; heading: true })[],
  pins: Pin[] = [],
) {
  const texts = lines.map((l) => (typeof l === 'string' ? LINES[l]![0] : l))
  const output = await run(sourceOf(texts), pins, testDeps({ kb, clef }))
  expect(EngineOutput.parse(output)).toEqual(output)
  expect(output.runStatus).toBe('complete')
  return output.recipe.tags.diet
}

const derived = (values: readonly string[]) => ({ source: 'derived', value: values })

describe('derived diet', () => {
  it('gives a recipe of plant lines every value, the implied ones stored too', async () => {
    expect(await dietOf(['onion', 'oil', 'salt'])).toEqual(derived(ALL))
  })

  it('ignores not-an-ingredient lines and headers', async () => {
    expect(await dietOf([{ text: 'For the soup', heading: true }, 'onion', 'water'])).toEqual(
      derived(ALL),
    )
  })

  it('does not read dairy\'s "other animal product" against vegetarian', async () => {
    expect(await dietOf(['onion', 'butter'])).toEqual(
      derived(['vegetarian', 'pescatarian', 'gluten_free', 'egg_free', 'nut_free']),
    )
    expect(await dietOf(['onion', 'egg'])).toEqual(
      derived(['vegetarian', 'pescatarian', 'gluten_free', 'dairy_free', 'nut_free']),
    )
  })

  it('follows "made from" edges: chicken stock is not vegetarian', async () => {
    expect(await dietOf(['onion', 'stock'])).toEqual(
      derived(['gluten_free', 'dairy_free', 'egg_free', 'nut_free']),
    )
  })

  it('allows fish for pescatarian only', async () => {
    expect(await dietOf(['salmon'])).toEqual(
      derived(['pescatarian', 'gluten_free', 'dairy_free', 'egg_free', 'nut_free']),
    )
  })

  it('stops vegan, not vegetarian, for honey', async () => {
    expect(await dietOf(['onion', 'honey'])).toEqual(
      derived(['vegetarian', 'pescatarian', 'gluten_free', 'dairy_free', 'egg_free', 'nut_free']),
    )
  })

  it('reads "other animal product" against vegetarian for gelatine', async () => {
    expect(await dietOf(['gelatine'])).toEqual(
      derived(['pescatarian', 'gluten_free', 'dairy_free', 'egg_free', 'nut_free']),
    )
  })

  it('counts optional lines: "parmesan, to serve (optional)" stops vegetarian (rennet)', async () => {
    expect(await dietOf(['onion', 'parmesan'])).toEqual(
      derived(['pescatarian', 'gluten_free', 'egg_free', 'nut_free']),
    )
  })

  it('reads "other animal product" against vegetarian for rennet, and what is a rennet', async () => {
    const noVegetarian = derived([
      'pescatarian',
      'gluten_free',
      'dairy_free',
      'egg_free',
      'nut_free',
    ])
    expect(await dietOf(['onion', 'rennet'])).toEqual(noVegetarian)
    expect(await dietOf(['onion', 'animalRennet'])).toEqual(noVegetarian)
  })

  it('applies no value with an alternatives line read as one part: "butter or olive oil"', async () => {
    // Stage 3 does not split lines into parts yet: Clef's one pick (olive oil
    // here) leaves butter uncounted, so the line blocks every value.
    expect(await dietOf(['onion', 'butterOrOil'])).toEqual(derived([]))
  })

  it('counts every part of an alternatives line, not only the first-named', async () => {
    // Stage 3 does not split lines into parts yet: build the split line the
    // diet reads from two read lines, olive oil first and butter second.
    const { lines } = await run(
      sourceOf(['30ml olive oil', '50g butter']),
      [],
      testDeps({ kb, clef }),
    )
    const [oil, butter] = lines
    const split: Line = {
      ...oil!,
      split: { source: 'rule', value: 'alternatives' },
      parts: [oil!.parts[0]!, { ...butter!.parts[0]!, index: 1 }],
    }
    expect(Line.parse(split)).toEqual(split)
    expect(deriveDiet([split], kb)).toEqual([
      'vegetarian',
      'pescatarian',
      'gluten_free',
      'egg_free',
      'nut_free',
    ])
  })

  it('counts a line Clef resolved to a parent with the parent\'s facts: "salted butter" as butter', async () => {
    const output = await run(
      sourceOf([LINES.onion![0], LINES.saltedButter![0]]),
      [],
      testDeps({ kb, clef }),
    )
    expect(output.lines[1]!.parts[0]!.resolution).toMatchObject({
      source: 'model',
      value: { kind: 'parent', ingredientId: BUTTER },
    })
    expect(output.recipe.tags.diet).toEqual(
      derived(['vegetarian', 'pescatarian', 'gluten_free', 'egg_free', 'nut_free']),
    )
  })

  it('applies gluten free and nut free from their own facts', async () => {
    expect(await dietOf(['flour'])).toEqual(
      derived(['vegan', 'vegetarian', 'pescatarian', 'dairy_free', 'egg_free', 'nut_free']),
    )
    expect(await dietOf(['almonds'])).toEqual(
      derived(['vegan', 'vegetarian', 'pescatarian', 'gluten_free', 'dairy_free', 'egg_free']),
    )
  })

  it('blocks only the values whose fact is unknown', async () => {
    const kbWithGlutenUnknown = testKb([
      {
        id: ONION,
        slug: 'onion',
        names: ['Onion'],
        dietary: { ...none, contains_gluten: 'unknown' },
      },
    ])
    const output = await run(
      sourceOf([LINES.onion![0]]),
      [],
      testDeps({ kb: kbWithGlutenUnknown, clef }),
    )
    expect(output.recipe.tags.diet).toEqual(
      derived(['vegan', 'vegetarian', 'pescatarian', 'dairy_free', 'egg_free', 'nut_free']),
    )
  })

  it.each([
    ['an ingredient with no dietary facts', 'mystery'],
    ['an unresolved line', 'dragonfruit'],
    ['a line Clef finds no ingredient for', 'coriander'],
  ] as const)('applies no value at all with %s: unknown blocks the tag', async (_, line) => {
    expect(await dietOf(['onion', line])).toEqual(derived([]))
  })

  it('applies no value while a line is still being read (Clef down)', async () => {
    const output = await run(sourceOf(['1 onion', '30ml olive oil']), [], testDeps({ kb }))
    expect(output.runStatus).toBe('partial')
    expect(output.recipe.tags.diet).toEqual(derived([]))
  })

  it('applies no value to a recipe with no ingredient lines', async () => {
    expect(await dietOf(['water'])).toEqual(derived([]))
  })

  it('follows an ingredient correction: the tag follows the input', async () => {
    const line = LINES.dragonfruit![0]
    const pin: Pin = {
      scope: 'line',
      lineIndex: 1,
      partIndex: 0,
      lineHash: lineHash(line),
      field: 'ingredient',
      value: OLIVE_OIL,
    }
    expect(await dietOf(['onion', 'dragonfruit'], [pin])).toEqual(derived(ALL))
  })

  it('claims no value without a knowledge base, even for pinned ingredients', async () => {
    // Tooling run before a KB artifact is built: no dietary fact is known.
    const texts = [LINES.onion![0], LINES.oil![0]]
    const pins: Pin[] = [ONION, OLIVE_OIL].map((value, lineIndex) => ({
      scope: 'line',
      lineIndex,
      partIndex: 0,
      lineHash: lineHash(texts[lineIndex]!),
      field: 'ingredient',
      value,
    }))
    const output = await run(sourceOf(texts), pins, testDeps({ kb: null, clef }))
    expect(output.runStatus).toBe('complete')
    expect(output.lines.map((l) => l.parts[0]!.resolution.value)).toEqual([
      { kind: 'exact', ingredientId: ONION },
      { kind: 'exact', ingredientId: OLIVE_OIL },
    ])
    expect(output.recipe.tags.diet).toEqual(derived([]))
  })
})
