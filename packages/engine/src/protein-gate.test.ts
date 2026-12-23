import { describe, expect, it } from 'vitest'
import { EngineOutput, run, type ClefClient, type EngineDeps, type Pin } from './index.ts'
import { choiceAnswer, extractAnswers, sourceOf, tagAnswers, testDeps, testKb } from './testing.ts'

// Stage 8's protein gate (docs/spec/tag-taxonomy.md, "Applying tags"): a
// `protein` value only applies if a parsed ingredient resolves under the
// matching branch of the ingredient hierarchy. Unknown beats wrong: when the
// gate cannot be checked (no knowledge base, no branch for the value, or a
// line not resolved) Clef's yes is left unknown and offered for review.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const CHICKEN = id(1)
const CHICKEN_THIGH = id(2)
const PORK = id(3)
const ONION = id(4)
const CHICKEN_STOCK = id(5)
const MEAT = id(6)

const kb = testKb([
  { id: CHICKEN, slug: 'chicken', names: ['Chicken'], protein: 'chicken' },
  { id: CHICKEN_THIGH, slug: 'chicken-thigh', names: ['Chicken thighs'], parents: [CHICKEN] },
  { id: MEAT, slug: 'meat', names: ['Meat'] },
  { id: PORK, slug: 'pork', names: ['Pork'], protein: 'pork', parents: [MEAT] },
  { id: ONION, slug: 'onion', names: ['Onion'] },
  // Made from chicken, not a chicken: it does not open the chicken branch.
  { id: CHICKEN_STOCK, slug: 'chicken-stock', names: ['Chicken stock'], madeFrom: [CHICKEN] },
])

/** Each line the fake Clef reads, with the words it labels as the ingredient. */
const INGREDIENT: Record<string, string> = {
  '4 chicken thighs': 'chicken thighs',
  '1 onion': 'onion',
  '500ml chicken stock': 'chicken stock',
  '1 dragonfruit': 'dragonfruit',
  '500g minced meat': 'minced meat',
}

/**
 * A fake Clef reading a line ending in a colon as a header and any other as a
 * quantified single ingredient, picking the first ingredient it is offered,
 * and saying yes to each Noul in `yes`.
 */
function clefSaying(yes: Record<string, number>): ClefClient {
  return {
    ask: (request) => {
      if ('title' in request.state) {
        return Promise.resolve({
          ...tagAnswers(request),
          ...Object.fromEntries(Object.entries(yes).map(([q, p]) => [q, { noul: p }])),
        })
      }
      const line = request.state['line'] as string
      const offered = request.questions['resolve'] as { criteria: object } | undefined
      const pick = offered ? Object.keys(offered.criteria)[0] : undefined
      return Promise.resolve({
        role: choiceAnswer(line.endsWith(':') ? 'header' : 'ingredient', [
          'header',
          'ingredient',
          'note',
        ]),
        compound: choiceAnswer('single', ['single', 'compound', 'alternatives']),
        kind: choiceAnswer('quantified', ['quantified', 'unquantified', 'not_ingredient']),
        ...extractAnswers(line, { ingredient: INGREDIENT[line] ?? null }),
        ...(pick ? { resolve: choiceAnswer(pick, Object.keys(offered!.criteria)) } : {}),
      })
    },
  }
}

const recipeOf = (lines: string[]) => sourceOf(lines, { title: 'Traybake' })
const tagFlags = (output: EngineOutput) =>
  output.flags.filter((f) => f.target.scope === 'recipe' && f.target.field.startsWith('tag:'))
const deps = (yes: Record<string, number>, overrides: Partial<EngineDeps> = {}) =>
  testDeps({ kb, clef: clefSaying(yes), ...overrides })

describe('the protein gate', () => {
  it('applies a value when a line resolves under its branch', async () => {
    const output = await run(
      recipeOf(['4 chicken thighs', '1 onion']),
      [],
      deps({ protein__chicken: 0.95 }),
    )

    expect(output.runStatus).toBe('complete')
    expect(output.recipe.tags.protein.chicken).toMatchObject({ source: 'model', value: true })
    expect(tagFlags(output)).toEqual([])
  })

  it('makes a yes a no when every line is resolved and none is under the branch', async () => {
    // Chicken stock is made from chicken, not a chicken; pork has a branch but no line.
    const output = await run(
      recipeOf(['500ml chicken stock', '1 onion']),
      [],
      deps({ protein__chicken: 0.95, protein__pork: 0.7 }),
    )

    expect(output.recipe.tags.protein.chicken).toMatchObject({ value: false, answer: true })
    expect(output.recipe.tags.protein.pork).toMatchObject({ value: false, answer: true })
    expect(tagFlags(output)).toEqual([])
  })

  it('leaves a yes unknown and offers it when a line is not resolved', async () => {
    const output = await run(
      recipeOf(['1 dragonfruit', '1 onion']),
      [],
      deps({ protein__chicken: 0.95 }),
    )

    expect(output.recipe.tags.protein.chicken).toMatchObject({ value: null, answer: true })
    expect(tagFlags(output)).toMatchObject([
      { target: { field: 'tag:protein:chicken' }, code: 'tag_suggestion', answer: 'chicken' },
    ])
  })

  it('leaves a yes unknown and offers it when a line resolves only to a parent above the branch', async () => {
    // Minced meat resolves to meat, which may be pork: not a known no.
    const output = await run(
      recipeOf(['500g minced meat', '1 onion']),
      [],
      deps({ protein__pork: 0.95 }),
    )

    expect(output.lines[0]?.parts[0]?.resolution.value).toEqual({
      kind: 'parent',
      ingredientId: MEAT,
    })
    expect(output.recipe.tags.protein.pork).toMatchObject({ value: null, answer: true })
    expect(tagFlags(output)).toMatchObject([
      { target: { field: 'tag:protein:pork' }, code: 'tag_suggestion', answer: 'pork' },
    ])
  })

  it('leaves a yes unknown and offers it when no line is counted', async () => {
    const output = await run(recipeOf(['For the sauce:']), [], deps({ protein__chicken: 0.95 }))

    expect(output.lines[0]?.role.value).toBe('header')
    expect(output.recipe.tags.protein.chicken).toMatchObject({ value: null, answer: true })
    expect(tagFlags(output)).toMatchObject([
      { target: { field: 'tag:protein:chicken' }, code: 'tag_suggestion', answer: 'chicken' },
    ])
  })

  it('leaves a yes unknown and offers it when the knowledge base has no branch for the value', async () => {
    const output = await run(recipeOf(['1 onion']), [], deps({ protein__beef: 0.95 }))

    expect(output.recipe.tags.protein.beef).toMatchObject({ value: null, answer: true })
    expect(tagFlags(output)).toMatchObject([{ target: { field: 'tag:protein:beef' } }])
  })

  it('leaves a yes unknown and offers it with no knowledge base, without throwing', async () => {
    const output = await run(
      recipeOf(['4 chicken thighs']),
      [],
      deps({ protein__chicken: 0.95 }, { kb: null }),
    )

    expect(output.recipe.tags.protein.chicken).toMatchObject({ value: null, answer: true })
    expect(tagFlags(output)).toMatchObject([{ target: { field: 'tag:protein:chicken' } }])
    expect(EngineOutput.parse(output)).toEqual(output)
  })

  it('does not gate a no, a pin or another dimension', async () => {
    const pins: Pin[] = [{ scope: 'recipe', field: 'tag:protein:pork', value: 'add' }]
    const output = await run(
      recipeOf(['1 onion']),
      pins,
      deps({ protein__chicken: 0.02, carb__rice: 0.95 }),
    )

    expect(output.recipe.tags.protein.chicken).toMatchObject({ value: false, answer: false })
    expect(output.recipe.tags.protein.pork).toEqual({ source: 'correction', value: true })
    expect(output.recipe.tags.carb.rice).toMatchObject({ value: true })
  })
})
