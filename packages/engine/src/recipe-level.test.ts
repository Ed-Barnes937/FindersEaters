import { describe, expect, it } from 'vitest'
import { EngineOutput, run, type Pin } from './index.ts'
import type { SourceDocument } from './source.ts'
import { sourceOf, tagsOnlyClef, testDeps } from './testing.ts'

// Stage 8 by rule (docs/spec/engine-pipeline.md section 3): title, servings
// and total time, read from the source document's recipe-level fields.

async function recipeOf(overrides: Partial<SourceDocument>, pins: Pin[] = []) {
  // No line asks Clef; the recipe-level request is answered, so the run is complete.
  const output = await run(sourceOf([], overrides), pins, testDeps({ clef: tagsOnlyClef }))
  expect(EngineOutput.parse(output)).toEqual(output)
  // These recipes have no ingredient lines, which stage 9 flags (validate.test.ts).
  return { ...output, flags: output.flags.filter((f) => f.code !== 'no_ingredient_lines') }
}

describe('title', () => {
  it('is the source document title, by rule', async () => {
    const { recipe } = await recipeOf({ title: 'Chicken tikka masala' })
    expect(recipe.title).toEqual({ source: 'rule', value: 'Chicken tikka masala' })
  })
})

describe('recipe-level pins', () => {
  const pin = (field: string, value: unknown): Pin => ({ scope: 'recipe', field, value })

  it('decide title, servings and total time before the rules, as corrections', async () => {
    const { recipe, flags } = await recipeOf(
      { title: 'Stew', yield: 'Serves 4', times: { totalTime: 'PT1H' } },
      [pin('title', 'Beef stew'), pin('servings', 6), pin('total_time', 150)],
    )
    expect(recipe.title).toEqual({ source: 'correction', value: 'Beef stew' })
    expect(recipe.servings).toEqual({ source: 'correction', value: { kind: 'serves', count: 6 } })
    expect(recipe.totalTime).toEqual({ source: 'correction', value: 150 })
    expect(flags).toEqual([])
  })

  it('set servings on a recipe whose servings were unknown, clearing the flag', async () => {
    const { recipe, flags } = await recipeOf({ yield: 'A crowd' }, [pin('servings', 8)])
    expect(recipe.servings).toEqual({ source: 'correction', value: { kind: 'serves', count: 8 } })
    expect(flags).toEqual([])
  })

  it('keep the yield kind the rule read: a servings pin is a count in that kind', async () => {
    const { recipe } = await recipeOf({ yield: 'Makes 12 biscuits' }, [pin('servings', 24)])
    expect(recipe.servings).toEqual({ source: 'correction', value: { kind: 'makes', count: 24 } })
  })

  it.each([
    ['title', ''],
    ['servings', 0],
    ['servings', '4'],
    ['total_time', -5],
  ])('are orphaned when %s takes no value %j, and the rule decides', async (field, value) => {
    const output = await recipeOf(
      { title: 'Stew', yield: 'Serves 4', times: { totalTime: 'PT1H' } },
      [pin(field, value)],
    )
    expect(output.recipe.title.value).toBe('Stew')
    expect(output.recipe.servings.value).toEqual({ kind: 'serves', count: 4 })
    expect(output.recipe.totalTime.value).toBe(60)
    expect(output.flags).toContainEqual({
      target: { scope: 'recipe', field },
      code: 'orphaned_correction',
      severity: 'check',
      answer: value,
      alternatives: [],
      span: null,
      related: null,
    })
  })
})

describe('total time', () => {
  it.each([
    [{ totalTime: 'PT45M' }, 45],
    [{ totalTime: 'PT1H30M' }, 90],
    [{ totalTime: 'P1DT2H' }, 1560],
    [{ totalTime: 'PT90S' }, 1.5],
    // ISO 8601 allows a comma as the decimal sign, and weeks.
    [{ totalTime: 'PT1,5H' }, 90],
    [{ totalTime: 'PT0.5H' }, 30],
    [{ totalTime: 'P1W' }, 10080],
    [{ totalTime: 'P1WT2H' }, 10200],
    [{ totalTime: 'PT1H', prepTime: 'PT10M', cookTime: 'PT20M' }, 60],
    [{ prepTime: 'PT15M', cookTime: 'PT1H' }, 75],
    [{ totalTime: 'soon', prepTime: 'PT15M', cookTime: 'PT0M' }, 15],
    [{ totalTime: 'PT0M', prepTime: 'PT5M', cookTime: 'PT10M' }, 15],
  ])('reads %j as %d minutes, by rule', async (times, minutes) => {
    const { recipe } = await recipeOf({ times })
    expect(recipe.totalTime).toEqual({ source: 'rule', value: minutes })
  })

  it.each([
    {},
    { prepTime: 'PT15M' },
    { cookTime: 'PT1H' },
    { totalTime: 'about an hour' },
    // Years and months have no fixed length in minutes; a bare "P" or "PT" names no time.
    { totalTime: 'P1M' },
    { totalTime: 'P1Y' },
    { totalTime: 'PT' },
    { totalTime: 'PT1,H' },
  ])('is unknown for %j, with no flag', async (times) => {
    const { recipe, flags } = await recipeOf({ times })
    expect(recipe.totalTime).toEqual({ source: null, value: null })
    expect(flags).toEqual([])
  })

  it('is never read from the method text', async () => {
    const { recipe } = await recipeOf({
      times: {},
      method: [{ text: 'Simmer for 20 minutes.' }, { text: 'Bake for 1 hour.' }],
    })
    expect(recipe.totalTime).toEqual({ source: null, value: null })
  })
})

describe('servings', () => {
  it.each([
    ['Serves 4', 'serves', 4],
    ['serves: 6', 'serves', 6],
    ['4 servings', 'serves', 4],
    ['1 serving', 'serves', 1],
    ['4', 'serves', 4],
    ['Makes 12', 'makes', 12],
    ['Makes 12 biscuits', 'makes', 12],
    ['makes 1 loaf', 'makes', 1],
    // Ordinary punctuation and whitespace around a form it reads.
    ['Serves 4.', 'serves', 4],
    ['Serves 4 ', 'serves', 4],
    ['serves 4:', 'serves', 4],
    ['  4 servings.', 'serves', 4],
    ['4.', 'serves', 4],
    ['Serves 4, generously', 'serves', 4],
    ['Makes 12.', 'makes', 12],
    ['Makes 12, about', 'makes', 12],
  ] as const)('reads "%s" as %s %d, by rule', async (text, kind, count) => {
    const { recipe, flags } = await recipeOf({ yield: text })
    expect(recipe.servings).toEqual({ source: 'rule', value: { kind, count } })
    expect(flags.filter((f) => f.code === 'servings_unknown')).toEqual([])
  })

  it.each([
    ['Serves 4-6', 'serves', 4],
    ['Serves 4 to 6', 'serves', 4],
    ['6–8 servings', 'serves', 6],
    ['Makes 12-14 biscuits', 'makes', 12],
    // Long dashes by escape, so the source holds none: an en dash and an em dash.
    ['Serves 4\u20136.', 'serves', 4],
    ['Serves 4 \u2014 6', 'serves', 4],
  ] as const)('reduces the range "%s" to its lower bound', async (text, kind, count) => {
    const { recipe } = await recipeOf({ yield: text })
    expect(recipe.servings).toEqual({ source: 'rule', value: { kind, count } })
  })

  it.each([
    null,
    '',
    'A crowd',
    '12 biscuits',
    'Serves 0',
    // Outside the forms stage 8 reads: no guessing from free text.
    'Makes about 12',
    'Yield: 4 servings',
    '4 portions',
    '.',
    'Serves.',
  ])('is unknown for %j, and flagged for review', async (text) => {
    const { recipe, flags } = await recipeOf({ yield: text })
    expect(recipe.servings).toEqual({ source: null, value: null })
    expect(flags).toEqual([
      {
        target: { scope: 'recipe', field: 'servings' },
        code: 'servings_unknown',
        severity: 'check',
        answer: null,
        alternatives: [],
        span: null,
        related: null,
      },
    ])
  })

  it('is flagged unknown on a partial run too: the rule does not need Clef', async () => {
    const output = await run(sourceOf(['2 onions'], { yield: null }), [], testDeps())
    expect(output.runStatus).toBe('partial')
    expect(output.flags.map((f) => f.code)).toEqual(['servings_unknown'])
  })
})
