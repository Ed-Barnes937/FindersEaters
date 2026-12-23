import { describe, expect, it } from 'vitest'
import {
  EngineOutput,
  FlagCode,
  lineHash,
  run,
  type ClefClient,
  type Flag,
  type Pin,
  type SourceDocument,
} from './index.ts'
import { choiceAnswer, extractAnswers, sourceOf, tagAnswers, testDeps, testKb } from './testing.ts'

// The review contract (docs/spec/engine-pipeline.md section 5, recipe-review.md
// sections 2 and 3): every flag carries what review needs to ask its question
// in words. Recipes below raise every code the engine raises so far; each flag they
// raise is checked against the contract.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const kb = testKb([
  { id: id(1), slug: 'butter', names: ['Butter'] },
  { id: id(2), slug: 'caster-sugar', names: ['Caster sugar'] },
  {
    id: id(3),
    slug: 'egg',
    names: ['Eggs'],
    measures: { dimension: 'count', itemName: 'egg', itemWeights: [{ name: 'medium', grams: 58 }] },
  },
  { id: id(4), slug: 'floury-potatoes', names: ['Floury potatoes'] },
  { id: id(10), slug: 'ground-spice', names: ['Ground spice'] },
  { id: id(11), slug: 'paprika', names: ['Paprika'], parents: [id(10)] },
])

interface LineAnswer {
  ingredient?: string
  prep?: string
  kind?: string
  /** The probability of the kind answer: under 1 for a low-confidence kind. */
  kindP?: number
  /** Clef's ingredient span pick, when it disagrees with the token labels. */
  span?: string
  /** Clef's resolution pick among the candidates offered, at `pickP`. */
  pick?: string
  pickP?: number
}

/**
 * A fake Clef answering each line as `lines` says and, in the recipe-level
 * request, the unit system (when asked) as US at 0.6 and each tag as `tags`
 * says (at probability 0.7), `none` otherwise, and each Noul in `nouls` at
 * its probability of yes.
 */
function clefFor(
  lines: Record<string, LineAnswer>,
  tags: Record<string, string> = {},
  nouls: Record<string, number> = {},
): ClefClient {
  return {
    ask: (request) => {
      if ('title' in request.state) {
        const probabilities = { us_customary: 0.6, uk_imperial: 0.2, metric_cup: 0.1 }
        const tagged = Object.entries(tags).map(([dim, choice]) => {
          const options = Object.keys((request.questions[dim] as { criteria: object }).criteria)
          return [dim, choiceAnswer(choice, options, 0.7)]
        })
        return Promise.resolve({
          ...tagAnswers(request),
          ...Object.fromEntries(tagged),
          ...Object.fromEntries(Object.entries(nouls).map(([id, p]) => [id, { noul: p }])),
          ...('unit_system' in request.questions && {
            unit_system: {
              choice: 'us_customary',
              probabilities: { ...probabilities, not_applicable: 0.1 },
            },
          }),
        })
      }
      const line = request.state['line'] as string
      const answer = lines[line] ?? {}
      const offered = request.questions['resolve'] as { criteria: object } | undefined
      return Promise.resolve({
        role: choiceAnswer('ingredient', ['header', 'ingredient', 'note']),
        compound: choiceAnswer('single', ['single', 'compound', 'alternatives']),
        kind: choiceAnswer(
          answer.kind ?? 'quantified',
          ['quantified', 'unquantified', 'not_ingredient'],
          answer.kindP,
        ),
        ...extractAnswers(line, {
          ingredient: answer.ingredient ?? null,
          prep: answer.prep ?? null,
        }),
        ...(answer.span && {
          ingredient_span: { choice: answer.span, probabilities: { [answer.span]: 1 } },
        }),
        ...(offered &&
          answer.pick && {
            resolve: choiceAnswer(answer.pick, Object.keys(offered.criteria), answer.pickP),
          }),
      })
    },
  }
}

const linePin = (lineIndex: number, text: string, field: string, value: unknown): Pin => ({
  scope: 'line',
  lineIndex,
  partIndex: 0,
  lineHash: lineHash(text),
  field,
  value,
})

/** Each recipe with the Clef answers and pins that make it raise its flags. */
const recipes: { name: string; source: SourceDocument; clef: ClefClient; pins: Pin[] }[] = [
  {
    name: 'Clef-decided lines on an unknown site',
    source: sourceOf(
      [
        '2 red onions, finely chopped',
        'freshly ground black pepper',
        '1 tsp smoked paprika',
        '1 x 400g chopped tomatoes',
        '2 cups flour',
      ],
      { sourceDomain: 'example.com' },
    ),
    clef: clefFor(
      {
        '2 red onions, finely chopped': { ingredient: 'red onions', prep: 'finely chopped' },
        'freshly ground black pepper': {
          ingredient: 'black pepper',
          prep: 'freshly ground',
          kind: 'unquantified',
          kindP: 0.6,
        },
        '1 tsp smoked paprika': { ingredient: 'smoked paprika', pick: 'paprika', pickP: 0.6 },
        '1 x 400g chopped tomatoes': { ingredient: 'chopped tomatoes', span: 'tomatoes' },
        '2 cups flour': { ingredient: 'flour' },
      },
      // Effort is always offered as a tag_suggestion, never applied.
      { effort: 'easy' },
    ),
    pins: [],
  },
  {
    name: 'rule findings on a UK site',
    source: sourceOf(
      [
        '1 cup plus 50g caster sugar',
        '6kg floury potatoes',
        '500ml eggs',
        '50g butter',
        '25g butter',
        'a pinch of salt',
      ],
      { sourceDomain: 'bbcgoodfood.com' },
    ),
    clef: clefFor({
      '1 cup plus 50g caster sugar': { ingredient: 'caster sugar' },
      '6kg floury potatoes': { ingredient: 'floury potatoes' },
      '500ml eggs': { ingredient: 'eggs' },
      '50g butter': { ingredient: 'butter' },
      '25g butter': { ingredient: 'butter' },
      'a pinch of salt': { ingredient: 'salt' },
    }),
    pins: [
      // The line text changed since the correction, and a line the recipe no longer has.
      linePin(5, 'a pinch of sea salt', 'kind', 'unquantified'),
      linePin(9, 'a bay leaf', 'kind', 'unquantified'),
    ],
  },
  {
    name: 'no ingredient lines and no servings',
    source: sourceOf(['For the sauce:'], { yield: null }),
    // No meal Noul says yes, so the meal-type fallback Choice is applied.
    clef: clefFor({}, { meal_fallback: 'basics' }, { meal__dinner: 0 }),
    pins: [],
  },
]

async function flagsOf(recipe: (typeof recipes)[number]) {
  const output = await run(recipe.source, recipe.pins, testDeps({ kb, clef: recipe.clef }))
  expect(output.runStatus).toBe('complete')
  expect(EngineOutput.parse(output)).toEqual(output)
  return output
}

const lineFlags = (flags: Flag[]) => flags.filter((f) => f.target.scope === 'line')

describe('every flag carries the question review asks', () => {
  it('the recipes raise every code the engine raises so far', async () => {
    const codes = new Set<string>()
    for (const recipe of recipes)
      for (const flag of (await flagsOf(recipe)).flags) codes.add(flag.code)
    expect([...codes].sort()).toEqual([...FlagCode.options].sort())
  })

  it.each(recipes)('$name: a target, a code, a severity and an answer', async (recipe) => {
    for (const flag of (await flagsOf(recipe)).flags) {
      expect(flag).toHaveProperty('answer')
      expect(['check', 'info']).toContain(flag.severity)
    }
  })

  it.each(recipes)(
    '$name: a line flag highlights a span inside its original line, a recipe flag none',
    async (recipe) => {
      const { flags } = await flagsOf(recipe)
      for (const flag of flags) {
        const original =
          flag.target.scope === 'line' ? recipe.source.ingredientLines[flag.target.lineIndex] : null
        if (!original) {
          expect(flag.span, flag.code).toBeNull()
          continue
        }
        const [start, end] = flag.span ?? [-1, -1]
        expect(start, flag.code).toBeGreaterThanOrEqual(0)
        expect(end, flag.code).toBeGreaterThan(start)
        expect(end, flag.code).toBeLessThanOrEqual(original.text.length)
      }
    },
  )

  it.each(recipes)(
    '$name: up to three alternatives, none of them the answer itself',
    async (recipe) => {
      for (const flag of (await flagsOf(recipe)).flags) {
        expect(flag.alternatives.length, flag.code).toBeLessThanOrEqual(3)
        for (const alternative of flag.alternatives) {
          expect(alternative.value, flag.code).not.toEqual(flag.answer)
        }
      }
    },
  )

  it('a duplicate names the earlier line with the same ingredient; no other flag names a line', async () => {
    const recipe = recipes[1]!
    const { flags, lines } = await flagsOf(recipe)
    const duplicate = flags.find((f) => f.code === 'duplicate_ingredient')!
    expect(duplicate.target).toMatchObject({ lineIndex: 4 })
    expect(duplicate.related).toEqual({ lineIndex: 3, partIndex: 0 })
    expect(lines[3]!.parts[0]!.resolution.value).toEqual(duplicate.answer)
    expect(flags.filter((f) => f !== duplicate).map((f) => f.related)).toEqual(
      flags.filter((f) => f !== duplicate).map(() => null),
    )
  })

  it('a flag on a line the recipe no longer has highlights nothing', async () => {
    const { flags } = await flagsOf(recipes[1]!)
    const gone = lineFlags(flags).find((f) => f.target.scope === 'line' && f.target.lineIndex === 9)
    expect(gone).toMatchObject({ code: 'orphaned_correction', answer: 'unquantified', span: null })
  })
})
