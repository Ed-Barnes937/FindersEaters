import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { defaultConfig, run, type ClefClient, type ClefRequest } from './index.ts'
import { readTagAnswers } from './stages/recipe-request.ts'
import { choiceAnswer, extractAnswers, sourceOf, tagAnswers, testDeps } from './testing.ts'

// Stage 8's Clef request (docs/spec/engine-pipeline.md sections 3 and 4): one
// recipe-level request per recipe, carrying the tag questions in the spike's
// v2 template with `--taxonomy v01`, plus stage 6's unit system question when
// the recipe needs it.

/** run_spike.py's `build_recipe_request_v01` for one recipe, dumped unchanged. */
const spike = (
  JSON.parse(
    readFileSync(new URL('../fixtures/spike-v01-recipe-request.json', import.meta.url), 'utf8'),
  ) as { request: ClefRequest }
).request
const spikeState = spike.state as { title: string; ingredients: string[]; method: string }
const spikeRecipe = sourceOf(spikeState.ingredients, {
  title: spikeState.title,
  method: spikeState.method.split('\n').map((text) => ({ text })),
  sourceDomain: 'bbcgoodfood.com',
})

/** A fake Clef that answers everything: lines by their words, tags `none`, unit system US. */
function answeringClef() {
  const requests: ClefRequest[] = []
  const client: ClefClient = {
    ask: (request) => {
      requests.push(request)
      if ('title' in request.state) {
        return Promise.resolve({
          ...tagAnswers(request),
          ...('unit_system' in request.questions && {
            unit_system: {
              choice: 'us_customary',
              probabilities: { us_customary: 1, uk_imperial: 0, metric_cup: 0, not_applicable: 0 },
            },
          }),
        })
      }
      // Any other line question (role, compound) gets its first option.
      const firstOptions = Object.entries(request.questions).flatMap(([id, q]) =>
        q.type === 'choice'
          ? [[id, choiceAnswer(Object.keys(q.criteria)[0]!, Object.keys(q.criteria))]]
          : [],
      )
      return Promise.resolve({
        ...Object.fromEntries(firstOptions),
        role: { choice: 'ingredient', probabilities: { ingredient: 1 } },
        kind: {
          choice: 'quantified',
          probabilities: { quantified: 1, unquantified: 0, not_ingredient: 0 },
        },
        ...extractAnswers(request.state['line'] as string),
      })
    },
  }
  const recipeLevel = () => requests.filter((r) => 'title' in r.state)
  return { client, recipeLevel }
}

describe('the recipe-level Clef request', () => {
  it("asks every recipe once, with the spike's v01 tag questions in its order", async () => {
    const clef = answeringClef()
    const output = await run(spikeRecipe, [], testDeps({ clef: clef.client }))

    expect(output.runStatus).toBe('complete')
    const [asked, ...more] = clef.recipeLevel()
    expect(more).toEqual([])
    expect(asked!.state).toEqual(spike.state)
    // A Choice for cuisine, method and effort; one Noul per value of meal,
    // protein, carb and equipment, as `<dimension>__<value>`. Then the
    // meal-type fallback Choice, which the spike did not have.
    const { meal_fallback: fallback, ...spikeQuestions } = asked!.questions
    expect(Object.keys(asked!.questions)).toEqual([
      ...Object.keys(spike.questions),
      'meal_fallback',
    ])
    expect(spikeQuestions).toEqual(spike.questions)
    expect(fallback).toMatchObject({ type: 'choice' })
  })

  it('carries the unit system question in the same request when the recipe needs one', async () => {
    const clef = answeringClef()
    const output = await run(
      sourceOf(['200g butter', '1 cup milk'], { title: 'Pancakes', sourceDomain: 'example.com' }),
      [],
      testDeps({ clef: clef.client }),
    )

    const [asked, ...more] = clef.recipeLevel()
    expect(more).toEqual([])
    expect(asked!.state).toEqual({
      title: 'Pancakes',
      ingredients: ['200g butter', '1 cup milk'],
      method: '',
      line: '1 cup milk',
      source_site: 'example.com',
    })
    expect(Object.keys(asked!.questions)).toEqual([
      ...Object.keys(spike.questions),
      'meal_fallback',
      'unit_system',
    ])
    expect(output.recipe.unitSystem).toMatchObject({ source: 'model', value: 'us' })
  })

  it('reads a recipe with no knowledge base without throwing', async () => {
    const clef = answeringClef()
    const output = await run(spikeRecipe, [], testDeps({ kb: null, clef: clef.client }))

    expect(output.runStatus).toBe('complete')
    expect(clef.recipeLevel()).toHaveLength(1)
  })

  it('leaves the run partial when Clef is down, with no knowledge base', async () => {
    const output = await run(spikeRecipe, [], testDeps({ kb: null }))

    expect(output.runStatus).toBe('partial')
    expect(output.recipe.tags).toMatchObject({
      cuisine: { source: null },
      method: { source: null },
      effort: { source: null },
    })
  })

  it('makes the run partial when a tag answer is unusable', async () => {
    const clef = answeringClef()
    const client: ClefClient = {
      ask: async (request) => {
        const answer = await clef.client.ask(request)
        return 'title' in request.state ? { ...answer, cuisine: { choice: 'martian' } } : answer
      },
    }
    const output = await run(spikeRecipe, [], testDeps({ clef: client }))

    expect(output.runStatus).toBe('partial')
  })
})

describe('the parsed tag answers', () => {
  it('give each Choice dimension its answer, confidence and top three alternatives', () => {
    const cuisine = Object.keys(defaultConfig.taxonomy.dimensions.cuisine!.values)
    const raw = {
      cuisine: {
        choice: 'spanish_portuguese',
        probabilities: {
          ...Object.fromEntries(cuisine.map((c) => [c, 0])),
          spanish_portuguese: 0.9,
          british: 0.05,
          none: 0.03,
          italian: 0.02,
        },
      },
      method: { choice: 'roast', probabilities: { roast: 1 } },
      effort: { choice: 'easy', probabilities: { easy: 0.5, medium: 0.5 } },
    }
    const tags = readTagAnswers(raw, defaultConfig)

    // cuisine over 21 options at p_max 0.9: (0.9 - 1/21) / (1 - 1/21) = 0.895
    expect(tags.cuisine).toEqual({
      source: 'model',
      value: 'spanish_portuguese',
      answer: 'spanish_portuguese',
      confidence: expect.closeTo(0.895, 5) as number,
      alternatives: [
        { value: 'british', probability: 0.05 },
        { value: 'none', probability: 0.03 },
        { value: 'italian', probability: 0.02 },
      ],
    })
    expect(tags.method).toMatchObject({ value: 'roast', confidence: 1 })
    // effort over 4 options (easy, medium, hard, none) at p_max 0.5: (0.5 - 1/4) / (3/4)
    expect(tags.effort).toMatchObject({
      value: 'easy',
      confidence: expect.closeTo(1 / 3, 5) as number,
    })
    expect(Object.keys(tags)).toEqual(['cuisine', 'method', 'effort'])
  })
})
