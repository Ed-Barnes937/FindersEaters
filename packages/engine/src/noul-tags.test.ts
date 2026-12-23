import { describe, expect, it } from 'vitest'
import {
  defaultConfig,
  engineVersion,
  EngineOutput,
  run,
  type ClefClient,
  type ClefRequest,
  type Pin,
} from './index.ts'
import { choiceAnswer, sourceOf, tagAnswers, testDeps } from './testing.ts'

// Stage 8's multi-valued tag dimensions (docs/spec/tag-taxonomy.md, "Applying
// tags"; docs/spec/engine-pipeline.md sections 3 and 4): one Clef Noul per
// value of meal, protein, carb and equipment, each with its own threshold in
// engine configuration. Confidence is |2p - 1|. A yes at or above its
// threshold is applied; a yes below it is offered as a `tag_suggestion`.

/** A recipe with no ingredient lines, so the recipe-level request is the only one. */
const recipe = sourceOf([], { title: 'Chicken traybake', method: [{ text: 'Roast it all.' }] })

/** A fake Clef answering each Noul by its probability of yes (a confident no otherwise). */
function noulClef(yes: Record<string, number>): ClefClient {
  return {
    ask: (request) =>
      Promise.resolve({
        ...tagAnswers(request),
        ...Object.fromEntries(Object.entries(yes).map(([id, p]) => [id, { noul: p }])),
      }),
  }
}

const tagFlags = (output: EngineOutput) =>
  output.flags.filter((f) => f.target.scope === 'recipe' && f.target.field.startsWith('tag:'))

describe('the Noul tag dimensions', () => {
  it('applies a value at or above its threshold, with its source, confidence and alternatives', async () => {
    // Carb is not gated by the ingredients (protein is: see protein-gate.test.ts).
    const output = await run(recipe, [], testDeps({ clef: noulClef({ carb__rice: 0.95 }) }))

    expect(output.runStatus).toBe('complete')
    // |2 * 0.95 - 1| = 0.9
    expect(output.recipe.tags.carb.rice).toEqual({
      source: 'model',
      value: true,
      answer: true,
      confidence: expect.closeTo(0.9, 5) as number,
      alternatives: [{ value: false, probability: expect.closeTo(0.05, 5) as number }],
    })
    expect(tagFlags(output)).toEqual([])
    expect(EngineOutput.parse(output)).toEqual(output)
  })

  it('offers a yes below its threshold as a suggestion, and leaves the value unknown', async () => {
    // |2 * 0.85 - 1| = 0.7, below 0.8
    const output = await run(recipe, [], testDeps({ clef: noulClef({ meal__lunch: 0.85 }) }))

    expect(output.recipe.tags.meal.lunch).toMatchObject({
      source: 'model',
      value: null,
      answer: true,
      confidence: expect.closeTo(0.7, 5) as number,
    })
    expect(tagFlags(output)).toEqual([
      {
        target: { scope: 'recipe', field: 'tag:meal:lunch' },
        code: 'tag_suggestion',
        severity: 'check',
        answer: 'lunch',
        alternatives: [],
        span: null,
        related: null,
      },
    ])
  })

  it('keeps a confident no as false, leaves an unsure no unknown, and suggests neither', async () => {
    const clef = noulClef({ equipment__oven: 0.02, carb__rice: 0.3 })
    const output = await run(recipe, [], testDeps({ clef }))

    expect(output.recipe.tags.equipment.oven).toEqual({
      source: 'model',
      value: false,
      answer: false,
      confidence: expect.closeTo(0.96, 5) as number,
      alternatives: [{ value: true, probability: expect.closeTo(0.02, 5) as number }],
    })
    expect(output.recipe.tags.carb.rice).toMatchObject({ value: null, answer: false })
    expect(tagFlags(output)).toEqual([])
  })

  it('carries every value of the four dimensions', async () => {
    const output = await run(recipe, [], testDeps({ clef: noulClef({}) }))

    for (const dim of ['meal', 'protein', 'carb', 'equipment'] as const) {
      const values = Object.keys(defaultConfig.taxonomy.dimensions[dim]!.values)
      expect(Object.keys(output.recipe.tags[dim]), dim).toEqual(values)
    }
  })

  it('has a threshold of 0.8 for every value in engine configuration, part of the engine version', () => {
    for (const dim of ['meal', 'protein', 'carb', 'equipment']) {
      const values = Object.keys(defaultConfig.taxonomy.dimensions[dim]!.values)
      expect(defaultConfig.tagValueGates[dim], dim).toEqual(
        Object.fromEntries(values.map((v) => [v, 0.8])),
      )
    }
    const raised = {
      ...defaultConfig,
      tagValueGates: {
        ...defaultConfig.tagValueGates,
        protein: { ...defaultConfig.tagValueGates.protein, chicken: 0.95 },
      },
    }
    expect(engineVersion(raised)).not.toBe(engineVersion(defaultConfig))
  })

  it("follows each value's own threshold", async () => {
    const config = {
      ...defaultConfig,
      tagValueGates: {
        ...defaultConfig.tagValueGates,
        carb: { ...defaultConfig.tagValueGates.carb, rice: 0.95 },
      },
    }
    const clef = noulClef({ carb__rice: 0.95, carb__pasta: 0.95 })
    const output = await run(recipe, [], testDeps({ clef, config }))

    expect(output.recipe.tags.carb.rice).toMatchObject({ value: null, answer: true })
    expect(output.recipe.tags.carb.pasta).toMatchObject({ value: true })
    expect(tagFlags(output)).toMatchObject([{ target: { field: 'tag:carb:rice' } }])
  })

  it('leaves every value unknown when Clef is down, and the run partial, with no knowledge base', async () => {
    const output = await run(recipe, [], testDeps({ kb: null }))

    expect(output.runStatus).toBe('partial')
    for (const dim of ['meal', 'protein', 'carb', 'equipment'] as const) {
      for (const decided of Object.values(output.recipe.tags[dim])) {
        expect(decided, dim).toEqual({ source: null, value: null })
      }
    }
    expect(output.flags).toEqual([])
    expect(EngineOutput.parse(output)).toEqual(output)
  })

  it('goes partial on a Noul answer it cannot use', async () => {
    const clef: ClefClient = {
      ask: (request) => Promise.resolve({ ...tagAnswers(request), meal__dinner: { noul: 1.5 } }),
    }
    const output = await run(recipe, [], testDeps({ clef, kb: null }))

    expect(output.runStatus).toBe('partial')
    expect(output.recipe.tags.meal.dinner).toEqual({ source: null, value: null })
  })
})

describe('the meal-type fallback', () => {
  const meals = Object.keys(defaultConfig.taxonomy.dimensions.meal!.values)
  /** A fake Clef saying no to every meal Noul, and picking `pick` in the fallback Choice at 0.6. */
  const fallbackClef = (pick: string, yes: Record<string, number> = {}): ClefClient => ({
    ask: (request) =>
      Promise.resolve({
        ...tagAnswers(request),
        ...Object.fromEntries(meals.map((m) => [`meal__${m}`, { noul: 0 }])),
        ...Object.fromEntries(Object.entries(yes).map(([id, p]) => [id, { noul: p }])),
        meal_fallback: choiceAnswer(pick, meals, 0.6),
      }),
  })

  it('is one Choice over the meal values, with no `none`, in the same recipe-level request', async () => {
    const requests: ClefRequest[] = []
    const clef: ClefClient = {
      ask: (request) => (requests.push(request), fallbackClef('dinner').ask(request)),
    }
    await run(recipe, [], testDeps({ clef }))

    expect(requests).toHaveLength(1)
    expect(requests[0]!.questions.meal_fallback).toMatchObject({ type: 'choice' })
    const { criteria } = requests[0]!.questions.meal_fallback as { criteria: object }
    expect(Object.keys(criteria)).toEqual(meals)
  })

  it('applies the Choice when no meal value passes, and flags it for review', async () => {
    const output = await run(recipe, [], testDeps({ clef: fallbackClef('dinner') }))

    expect(output.runStatus).toBe('complete')
    expect(output.recipe.tags.meal.dinner).toMatchObject({ source: 'model', value: true })
    expect(Object.values(output.recipe.tags.meal).filter((d) => d.value === true)).toHaveLength(1)
    expect(tagFlags(output)).toEqual([
      {
        target: { scope: 'recipe', field: 'tag:meal:dinner' },
        code: 'meal_type_fallback',
        severity: 'check',
        answer: 'dinner',
        alternatives: [
          { value: 'breakfast', probability: expect.closeTo(0.4 / 7, 5) as number },
          { value: 'lunch', probability: expect.closeTo(0.4 / 7, 5) as number },
          { value: 'side', probability: expect.closeTo(0.4 / 7, 5) as number },
        ],
        span: null,
        related: null,
      },
    ])
    expect(EngineOutput.parse(output)).toEqual(output)
  })

  it('replaces a suggestion for the value it applies', async () => {
    // |2 * 0.85 - 1| = 0.7: below the gate, so no meal value passes.
    const clef = fallbackClef('lunch', { meal__lunch: 0.85 })
    const output = await run(recipe, [], testDeps({ clef }))

    expect(output.recipe.tags.meal.lunch).toMatchObject({ value: true })
    expect(tagFlags(output)).toMatchObject([
      { target: { field: 'tag:meal:lunch' }, code: 'meal_type_fallback' },
    ])
  })

  it('is not used when a meal value passes, by Clef or by a pin', async () => {
    const byClef = await run(
      recipe,
      [],
      testDeps({ clef: fallbackClef('dinner', { meal__lunch: 0.95 }) }),
    )
    const pins: Pin[] = [{ scope: 'recipe', field: 'tag:meal:snack', value: 'add' }]
    const byPin = await run(recipe, pins, testDeps({ clef: fallbackClef('dinner') }))

    expect(byClef.recipe.tags.meal.dinner).toMatchObject({ value: false })
    expect(byPin.recipe.tags.meal.dinner).toMatchObject({ value: false })
    expect([...tagFlags(byClef), ...tagFlags(byPin)]).toEqual([])
  })

  it('never applies or offers a value the user removed', async () => {
    const pins: Pin[] = [{ scope: 'recipe', field: 'tag:meal:dinner', value: 'remove' }]
    const output = await run(recipe, pins, testDeps({ clef: fallbackClef('dinner') }))

    expect(output.recipe.tags.meal.dinner).toEqual({ source: 'correction', value: false })
    // The next value Clef ranked (all tie at 0.4 / 7, so taxonomy order) is applied instead.
    expect(output.recipe.tags.meal.breakfast).toMatchObject({ value: true })
    const [flag] = tagFlags(output)
    expect(flag).toMatchObject({ code: 'meal_type_fallback', answer: 'breakfast' })
    expect(flag!.alternatives.map((a) => a.value)).not.toContain('dinner')
  })
})

describe('Noul tag pins', () => {
  const pin = (field: string, value: unknown): Pin => ({ scope: 'recipe', field, value })

  it('settle their own value as a correction, and leave the others to Clef', async () => {
    const pins = [pin('tag:protein:pork', 'add'), pin('tag:protein:chicken', 'remove')]
    const clef = noulClef({ protein__chicken: 1, carb__rice: 1 })
    const output = await run(recipe, pins, testDeps({ clef }))

    expect(output.recipe.tags.protein.pork).toEqual({ source: 'correction', value: true })
    expect(output.recipe.tags.protein.chicken).toEqual({ source: 'correction', value: false })
    expect(output.recipe.tags.carb.rice).toMatchObject({ source: 'model', value: true })
    expect(tagFlags(output)).toEqual([])
  })

  it('an added value wins over a removed one, and pins apply when Clef is down', async () => {
    const pins = [pin('tag:equipment:oven', 'add'), pin('tag:equipment:oven', 'remove')]
    const output = await run(recipe, [...pins, pin('tag:meal:dinner', 'remove')], testDeps())

    expect(output.runStatus).toBe('partial')
    expect(output.recipe.tags.equipment.oven).toEqual({ source: 'correction', value: true })
    expect(output.recipe.tags.meal.dinner).toEqual({ source: 'correction', value: false })
  })

  it('orphans a pin on a value the dimension does not have', async () => {
    const pins = [pin('tag:carb:quinoa_bowl', 'add')]
    const output = await run(recipe, pins, testDeps({ clef: noulClef({}) }))

    expect(tagFlags(output)).toMatchObject([
      { target: { field: 'tag:carb:quinoa_bowl' }, code: 'orphaned_correction', answer: 'add' },
    ])
  })
})
