import { describe, expect, it } from 'vitest'
import { defaultConfig, EngineOutput, run, type ClefClient, type EngineConfig } from './index.ts'
import { extractAnswers, sourceOf, testDeps } from './testing.ts'

// Stage 7, Canonicalise measure, and stage 9's plausibility check
// (docs/spec/engine-pipeline.md section 3, docs/spec/food-knowledge-base.md
// section 6, docs/spec/v0.1.md section 17.7). Clef answers line kind and
// labels every token filler, so the run completes and line flags are raised;
// the measure stays the rules' reading. Only stage 7 and 9 flags are looked at.
const clef: ClefClient = {
  ask: (request) =>
    Promise.resolve({
      kind: {
        choice: 'quantified',
        probabilities: { quantified: 1, unquantified: 0, not_ingredient: 0 },
      },
      ...extractAnswers(request.state['line'] as string),
    }),
}

async function runOn(line: string, sourceDomain = 'bbcgoodfood.com', config = defaultConfig) {
  const output = await run(sourceOf([line], { sourceDomain }), [], testDeps({ config, clef }))
  expect(EngineOutput.parse(output)).toEqual(output)
  const flags = output.flags.filter((f) => ['implausible_amount', 'no_conversion'].includes(f.code))
  return { output, flags, part: output.lines[0]!.parts[0]! }
}

const grams = (min: number, max = min) => ({ dimension: 'mass', unit: 'g', min, max })
const millilitres = (min: number, max = min) => ({
  dimension: 'volume',
  unit: 'ml',
  min: expect.closeTo(min, 2) as unknown,
  max: expect.closeTo(max, 2) as unknown,
})

describe('canonical measure from unit facts', () => {
  it.each([
    ['grams', '200g basmati rice', grams(200)],
    ['a range of kilograms', '1-1.5kg beef brisket', grams(1000, 1500)],
    [
      'ounces',
      '8oz cheddar',
      {
        ...grams(0),
        min: expect.closeTo(226.8, 1) as unknown,
        max: expect.closeTo(226.8, 1) as unknown,
      },
    ],
    ['millilitres', '300ml double cream', millilitres(300)],
    ['a teaspoon', '1½ tsp ground cumin', millilitres(7.5)],
    ['a count of packs, through the stated pack size', '2 x 400g cans chickpeas', grams(800)],
    ['a pack size with no count', '400g can black beans', grams(400)],
    ['a bracketed pack size', '1 tin (400g) butter beans', grams(400)],
    ['a two-measure expression in one dimension', '1 cup + 2 tbsp milk', millilitres(280)],
    // UK cup 250 ml, tablespoon 15 ml: the least is 500 - 60, the most 750 - 30.
    ['a minus expression of two ranges', '2-3 cups minus 2-4 tbsp flour', millilitres(440, 720)],
  ])('converts %s', async (_name, line, canonical) => {
    expect((await runOn(line)).part.canonical).toEqual({ source: 'derived', value: canonical })
  })

  it.each([
    ['a UK cup', 'bbcgoodfood.com', '1 cup frozen peas', 250],
    ['an Australian cup', 'taste.com.au', '1 cup frozen peas', 250],
    ['a US cup, 8 US fl oz', 'allrecipes.com', '1 cup frozen peas', 236.59],
    ['a UK tablespoon', 'bbcgoodfood.com', '1 tbsp olive oil', 15],
    ['a US tablespoon', 'allrecipes.com', '1 tbsp olive oil', 15],
    ['an Australian tablespoon', 'taste.com.au', '1 tbsp olive oil', 20],
    ['a UK pint', 'bbcgoodfood.com', '1 pint chicken stock', 568.26],
    ['a US pint', 'seriouseats.com', '1 pint heavy cream', 473.18],
  ])('converts %s under the unit system', async (_name, domain, line, ml) => {
    expect((await runOn(line, domain)).part.canonical).toEqual({
      source: 'derived',
      value: millilitres(ml),
    })
  })

  it.each([
    ['a count with no unit (resolution brings item weights)', '2 red onions, finely chopped'],
    ['a count-like unit', 'a pinch of saffron'],
    ['an unquantified line', 'salt, to taste'],
    ['two measures across dimensions', '1 cup plus 50g sugar'],
    // Tap water is not an ingredient: stage 7 and the plausibility check skip it.
    ['a not-an-ingredient line', '6 l water'],
  ])('leaves %s unknown, with no flag', async (_name, line) => {
    const { flags, part } = await runOn(line)
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(flags).toEqual([])
  })

  it('raises no flag at all for a not-an-ingredient line over the limits', async () => {
    const { output, part } = await runOn('6 l water')
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(output.flags).toEqual([])
  })

  it('leaves an ambiguous unit unknown while the unit system is unknown', async () => {
    const { part } = await runOn('1 cup frozen peas', 'example.com')
    expect(part.canonical).toEqual({ source: null, value: null })
  })
})

describe('implausible amounts', () => {
  const implausible = (answer: unknown) => ({
    target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'quantity' },
    code: 'implausible_amount',
    severity: 'check',
    answer,
    alternatives: [],
  })

  it.each([
    ['over 5 kg', '6kg floury potatoes', grams(6000)],
    ['over 5 l', '3 x 2l bottles lemonade', millilitres(6000)],
  ])('flags a canonical amount %s', async (_name, line, canonical) => {
    const { flags } = await runOn(line)
    expect(flags).toEqual([implausible(canonical)])
  })

  it('does not flag the limits themselves', async () => {
    expect((await runOn('5kg floury potatoes')).flags).toEqual([])
    expect((await runOn('5 l chicken stock')).flags).toEqual([])
  })

  it('flags a zero amount, with or without a canonical amount', async () => {
    expect((await runOn('0g sugar')).flags).toEqual([implausible(grams(0))])
    const { flags, part } = await runOn('0 eggs')
    expect(flags).toEqual([implausible(part.quantity.value)])
  })

  it('reads its limits from configuration', async () => {
    const config: EngineConfig = {
      ...defaultConfig,
      plausibility: { maxGrams: 10000, maxMillilitres: 5000, flagZero: false },
    }
    expect((await runOn('6kg floury potatoes', 'bbcgoodfood.com', config)).flags).toEqual([])
    expect((await runOn('0g sugar', 'bbcgoodfood.com', config)).flags).toEqual([])
  })
})
