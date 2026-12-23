import { describe, expect, it } from 'vitest'
import { defaultConfig, EngineOutput, run, type ClefClient, type Pin } from './index.ts'
import { choiceAnswer, sourceOf, tagAnswers, testDeps } from './testing.ts'

// Stage 8's single-valued tag dimensions (docs/spec/tag-taxonomy.md, "How tags
// are assigned"; docs/spec/engine-pipeline.md sections 3 to 5): one Clef
// Choice each, with `none`. Cuisine and method apply at their gate and are
// offered as a suggestion below it; effort is always a suggestion.

const optionsOf = (dim: string) => {
  const values = Object.keys(defaultConfig.taxonomy.dimensions[dim]!.values)
  return values.includes('none') ? values : [...values, 'none']
}

/** A recipe with no ingredient lines, so the recipe-level request is the only one. */
const recipe = sourceOf([], { title: 'Spaghetti carbonara', method: [{ text: 'Cook the pasta.' }] })

/** A fake Clef answering each tag Choice as given (`none` at p 1 otherwise). */
function tagClef(answers: Record<string, Record<string, unknown>>): ClefClient {
  return {
    ask: (request) => Promise.resolve({ ...tagAnswers(request), ...answers }),
  }
}

/**
 * The flags on tag fields. The recipe has no ingredient lines, so stage 9 also
 * flags it `no_ingredient_lines`; that flag is not what these tests are about.
 */
const tagFlags = (output: EngineOutput) =>
  output.flags.filter((f) => f.target.scope === 'recipe' && f.target.field.startsWith('tag:'))

const at = (dim: string, choice: string, p: number) => ({
  [dim]: choiceAnswer(choice, optionsOf(dim), p),
})

describe('the Choice tag dimensions', () => {
  it('applies a cuisine at or above its gate, with its source, confidence and alternatives', async () => {
    const probabilities = Object.fromEntries(optionsOf('cuisine').map((o) => [o, 0]))
    const clef = tagClef({
      cuisine: {
        choice: 'italian',
        probabilities: { ...probabilities, italian: 0.9, french: 0.06, none: 0.03, british: 0.01 },
      },
    })
    const output = await run(recipe, [], testDeps({ clef }))

    // cuisine over 21 options at p_max 0.9: (0.9 - 1/21) / (1 - 1/21) = 0.895
    expect(output.recipe.tags.cuisine).toEqual({
      source: 'model',
      value: 'italian',
      answer: 'italian',
      confidence: expect.closeTo(0.895, 3) as number,
      alternatives: [
        { value: 'french', probability: 0.06 },
        { value: 'none', probability: 0.03 },
        { value: 'british', probability: 0.01 },
      ],
    })
    expect(tagFlags(output)).toEqual([])
    expect(EngineOutput.parse(output)).toEqual(output)
  })

  it('offers a cuisine below its gate as a check suggestion and applies nothing', async () => {
    const probabilities = Object.fromEntries(optionsOf('cuisine').map((o) => [o, 0]))
    const clef = tagClef({
      cuisine: {
        choice: 'italian',
        probabilities: { ...probabilities, italian: 0.6, none: 0.3, french: 0.07, british: 0.03 },
      },
    })
    const output = await run(recipe, [], testDeps({ clef }))

    expect(output.recipe.tags.cuisine).toMatchObject({
      source: 'model',
      value: null,
      answer: 'italian',
    })
    // The target is the correction that accepting it stores (`tag:cuisine:italian`
    // with `add`); `none` is no chip, so it is left out of the alternatives.
    expect(tagFlags(output)).toEqual([
      {
        target: { scope: 'recipe', field: 'tag:cuisine:italian' },
        code: 'tag_suggestion',
        severity: 'check',
        answer: 'italian',
        alternatives: [
          { value: 'french', probability: 0.07 },
          { value: 'british', probability: 0.03 },
        ],
        // A recipe-level flag highlights nothing and names no other line.
        span: null,
        related: null,
      },
    ])
    expect(EngineOutput.parse(output)).toEqual(output)
  })

  it('applies a method at its gate the same way', async () => {
    const above = await run(recipe, [], testDeps({ clef: tagClef(at('method', 'simmer', 1)) }))
    expect(above.recipe.tags.method).toMatchObject({ source: 'model', value: 'simmer' })
    expect(tagFlags(above)).toEqual([])

    const below = await run(recipe, [], testDeps({ clef: tagClef(at('method', 'simmer', 0.5)) }))
    expect(below.recipe.tags.method).toMatchObject({ value: null, answer: 'simmer' })
    expect(tagFlags(below)).toMatchObject([
      { target: { field: 'tag:method:simmer' }, code: 'tag_suggestion' },
    ])
  })

  it('never applies an effort, however confident: it is always a suggestion', async () => {
    const output = await run(recipe, [], testDeps({ clef: tagClef(at('effort', 'easy', 1)) }))

    expect(output.recipe.tags.effort).toMatchObject({
      source: 'model',
      value: null,
      answer: 'easy',
      confidence: 1,
    })
    expect(tagFlags(output)).toMatchObject([
      {
        target: { scope: 'recipe', field: 'tag:effort:easy' },
        code: 'tag_suggestion',
        severity: 'check',
        answer: 'easy',
      },
    ])
  })

  it('applies nothing and raises no flag for a `none` answer, at any confidence', async () => {
    const clef = tagClef({
      ...at('cuisine', 'none', 0.3),
      ...at('method', 'none', 1),
      ...at('effort', 'none', 0.5),
    })
    const output = await run(recipe, [], testDeps({ clef }))

    for (const dim of ['cuisine', 'method', 'effort'] as const) {
      expect(output.recipe.tags[dim], dim).toMatchObject({
        source: 'model',
        value: null,
        answer: 'none',
      })
    }
    expect(tagFlags(output)).toEqual([])
  })

  it('follows the gate in engine configuration', async () => {
    const config = {
      ...defaultConfig,
      tagModes: { ...defaultConfig.tagModes, cuisine: { mode: 'auto', gate: 0.95 } as const },
    }
    const clef = tagClef(at('cuisine', 'italian', 0.9))
    const output = await run(recipe, [], testDeps({ clef, config }))

    expect(output.recipe.tags.cuisine).toMatchObject({ value: null, answer: 'italian' })
    expect(tagFlags(output)).toMatchObject([{ code: 'tag_suggestion' }])
  })

  it('leaves every Choice tag unknown when Clef is down, and the run partial, with no knowledge base', async () => {
    const output = await run(recipe, [], testDeps({ kb: null }))

    expect(output.runStatus).toBe('partial')
    for (const dim of ['cuisine', 'method', 'effort'] as const) {
      expect(output.recipe.tags[dim], dim).toEqual({ source: null, value: null })
    }
    expect(output.flags).toEqual([])
    expect(EngineOutput.parse(output)).toEqual(output)
  })
})

describe('tag pins', () => {
  const pin = (field: string, value: unknown): Pin => ({ scope: 'recipe', field, value })

  it('an added value skips the ladder: applied as a correction, no suggestion', async () => {
    const clef = tagClef({ ...at('cuisine', 'italian', 0.5), ...at('effort', 'easy', 1) })
    const output = await run(
      recipe,
      [pin('tag:cuisine:french', 'add'), pin('tag:effort:medium', 'add')],
      testDeps({ clef }),
    )

    expect(output.recipe.tags.cuisine).toEqual({ source: 'correction', value: 'french' })
    expect(output.recipe.tags.effort).toEqual({ source: 'correction', value: 'medium' })
    expect(tagFlags(output)).toEqual([])
  })

  it('a removed value leaves the dimension unset, as a correction', async () => {
    const clef = tagClef(at('cuisine', 'italian', 1))
    const output = await run(recipe, [pin('tag:cuisine:italian', 'remove')], testDeps({ clef }))

    expect(output.recipe.tags.cuisine).toEqual({ source: 'correction', value: null })
    expect(tagFlags(output)).toEqual([])
  })

  it('a removed value suppresses only that value: a different answer is decided as normal', async () => {
    const removed = [pin('tag:cuisine:italian', 'remove'), pin('tag:method:bake', 'remove')]
    const clef = tagClef({ ...at('cuisine', 'french', 1), ...at('method', 'simmer', 0.5) })
    const output = await run(recipe, removed, testDeps({ clef }))

    expect(output.recipe.tags.cuisine).toMatchObject({ source: 'model', value: 'french' })
    expect(output.recipe.tags.method).toMatchObject({
      source: 'model',
      value: null,
      answer: 'simmer',
    })
    expect(tagFlags(output)).toMatchObject([
      { target: { field: 'tag:method:simmer' }, code: 'tag_suggestion' },
    ])
  })

  it("a removed value is not offered among a suggestion's alternatives", async () => {
    const probabilities = { ...Object.fromEntries(optionsOf('cuisine').map((o) => [o, 0])) }
    const clef = tagClef({
      cuisine: {
        choice: 'italian',
        probabilities: { ...probabilities, italian: 0.6, french: 0.3, greek_turkish: 0.1 },
      },
    })
    const output = await run(recipe, [pin('tag:cuisine:french', 'remove')], testDeps({ clef }))

    const [suggestion] = tagFlags(output)
    expect(suggestion).toMatchObject({ target: { field: 'tag:cuisine:italian' } })
    const offered = suggestion!.alternatives.map((a) => a.value)
    expect(offered).not.toContain('french')
    expect(offered[0]).toBe('greek_turkish')
  })

  it('an added value wins over a removed one', async () => {
    const pins = [pin('tag:cuisine:italian', 'remove'), pin('tag:cuisine:french', 'add')]
    const output = await run(recipe, pins, testDeps({ clef: tagClef(at('cuisine', 'italian', 1)) }))

    expect(output.recipe.tags.cuisine).toEqual({ source: 'correction', value: 'french' })
  })

  it('applies even when Clef is down', async () => {
    const output = await run(recipe, [pin('tag:method:bake', 'add')], testDeps())

    expect(output.runStatus).toBe('partial')
    expect(output.recipe.tags.method).toEqual({ source: 'correction', value: 'bake' })
  })

  it('orphans a pin whose value the dimension does not have, or that is neither add nor remove', async () => {
    const output = await run(
      recipe,
      [pin('tag:cuisine:martian', 'add'), pin('tag:method:bake', 'yes')],
      testDeps({ clef: tagClef(at('method', 'simmer', 1)) }),
    )

    expect(output.recipe.tags.cuisine).toMatchObject({ source: 'model' })
    expect(output.recipe.tags.method).toMatchObject({ source: 'model', value: 'simmer' })
    expect(tagFlags(output)).toEqual([
      {
        target: { scope: 'recipe', field: 'tag:cuisine:martian' },
        code: 'orphaned_correction',
        severity: 'check',
        answer: 'add',
        alternatives: [],
        span: null,
        related: null,
      },
      {
        target: { scope: 'recipe', field: 'tag:method:bake' },
        code: 'orphaned_correction',
        severity: 'check',
        answer: 'yes',
        alternatives: [],
        span: null,
        related: null,
      },
    ])
  })
})
