import { describe, expect, it } from 'vitest'
import { EngineOutput, run, type Pin } from './index.ts'
import type { SourceDocument } from './source.ts'
import { sourceOf, testDeps } from './testing.ts'

// Stage 8 by rule (docs/spec/engine-pipeline.md section 3): title, servings
// and total time, read from the source document's recipe-level fields.

async function recipeOf(overrides: Partial<SourceDocument>, pins: Pin[] = []) {
  const output = await run(sourceOf([], overrides), pins, testDeps())
  expect(EngineOutput.parse(output)).toEqual(output)
  return output
}

describe('title', () => {
  it('is the source document title, by rule', async () => {
    const { recipe } = await recipeOf({ title: 'Chicken tikka masala' })
    expect(recipe.title).toEqual({ source: 'rule', value: 'Chicken tikka masala' })
  })
})

describe('total time', () => {
  it.each([
    [{ totalTime: 'PT45M' }, 45],
    [{ totalTime: 'PT1H30M' }, 90],
    [{ totalTime: 'P1DT2H' }, 1560],
    [{ totalTime: 'PT90S' }, 1.5],
    [{ totalTime: 'PT1H', prepTime: 'PT10M', cookTime: 'PT20M' }, 60],
    [{ prepTime: 'PT15M', cookTime: 'PT1H' }, 75],
    [{ totalTime: 'soon', prepTime: 'PT15M', cookTime: 'PT0M' }, 15],
    [{ totalTime: 'PT0M', prepTime: 'PT5M', cookTime: 'PT10M' }, 15],
  ])('reads %j as %d minutes, by rule', async (times, minutes) => {
    const { recipe } = await recipeOf({ times })
    expect(recipe.totalTime).toEqual({ source: 'rule', value: minutes })
  })

  it.each([{}, { prepTime: 'PT15M' }, { cookTime: 'PT1H' }, { totalTime: 'about an hour' }])(
    'is unknown for %j, with no flag',
    async (times) => {
      const { recipe, flags } = await recipeOf({ times })
      expect(recipe.totalTime).toEqual({ source: null, value: null })
      expect(flags).toEqual([])
    },
  )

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
  ] as const)('reduces the range "%s" to its lower bound', async (text, kind, count) => {
    const { recipe } = await recipeOf({ yield: text })
    expect(recipe.servings).toEqual({ source: 'rule', value: { kind, count } })
  })

  it.each([null, '', 'A crowd', '12 biscuits', 'Serves 0'])(
    'is unknown for %j, and flagged for review',
    async (text) => {
      const { recipe, flags } = await recipeOf({ yield: text })
      expect(recipe.servings).toEqual({ source: null, value: null })
      expect(flags).toEqual([
        {
          target: { scope: 'recipe', field: 'servings' },
          code: 'servings_unknown',
          severity: 'check',
          answer: null,
          alternatives: [],
        },
      ])
    },
  )

  it('is flagged unknown on a partial run too: the rule does not need Clef', async () => {
    const output = await run(sourceOf(['2 onions'], { yield: null }), [], testDeps())
    expect(output.runStatus).toBe('partial')
    expect(output.flags.map((f) => f.code)).toEqual(['servings_unknown'])
  })
})
