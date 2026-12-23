import { describe, expect, it } from 'vitest'
import {
  EngineOutput,
  lineHash,
  run,
  type ClefClient,
  type KbSnapshot,
  type Pin,
  type SourceLine,
} from './index.ts'
import {
  choiceAnswer,
  extractAnswers,
  sourceOf,
  tagAnswers,
  testDeps,
  testKb,
  unavailableClef,
} from './testing.ts'

// Stage 9, Validate and flag (docs/spec/engine-pipeline.md sections 3 and 5):
// rule-only checks over the decided recipe, each finding a flag. The
// plausibility check is covered with stage 7 in canonical.test.ts and the
// anchor orphans in pins.test.ts.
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
  { id: id(4), slug: 'milk', names: ['Milk'], measures: { dimension: 'volume' } },
])

/**
 * A fake Clef: every line it is asked about is an ingredient line, quantified
 * unless `kinds` says otherwise, with `ingredients[line]` as its ingredient
 * span; lines named in `notes` are notes. Where it is offered resolution
 * candidates, it picks `picks[line]`. The recipe-level request's tags get `none`.
 */
function clefFor(
  ingredients: Record<string, string | null>,
  {
    notes = [],
    kinds = {},
    picks = {},
  }: { notes?: string[]; kinds?: Record<string, string>; picks?: Record<string, string> } = {},
): ClefClient {
  return {
    ask: (request) => {
      if ('title' in request.state) return Promise.resolve(tagAnswers(request))
      const line = request.state['line'] as string
      const offered = request.questions['resolve'] as { criteria: object } | undefined
      const pick = picks[line]
      return Promise.resolve({
        role: choiceAnswer(notes.includes(line) ? 'note' : 'ingredient', [
          'header',
          'ingredient',
          'note',
        ]),
        compound: choiceAnswer('single', ['single', 'compound', 'alternatives']),
        kind: choiceAnswer(kinds[line] ?? 'quantified', [
          'quantified',
          'unquantified',
          'not_ingredient',
        ]),
        ...extractAnswers(line, { ingredient: ingredients[line] ?? null }),
        ...(offered && pick ? { resolve: choiceAnswer(pick, Object.keys(offered.criteria)) } : {}),
      })
    },
  }
}

async function runOn(
  lines: (string | SourceLine)[],
  clef: ClefClient,
  { pins = [], knowledge = kb }: { pins?: Pin[]; knowledge?: KbSnapshot | null } = {},
) {
  const output = await run(sourceOf(lines), pins, testDeps({ kb: knowledge, clef }))
  expect(EngineOutput.parse(output)).toEqual(output)
  return output
}

const flagsOf = (output: EngineOutput, code: string) => output.flags.filter((f) => f.code === code)

describe('no ingredient lines', () => {
  const noIngredientLines = {
    target: { scope: 'recipe', field: 'lines' },
    code: 'no_ingredient_lines',
    severity: 'check',
    answer: null,
    alternatives: [],
    span: null,
    related: null,
  }

  it.each([
    ['no lines at all', []],
    ['only headers and notes', ['For the sauce:', 'Serves 4']],
  ])('flags a recipe with %s', async (_name, lines) => {
    const output = await runOn(lines, clefFor({}, { notes: ['Serves 4'] }))
    expect(output.runStatus).toBe('complete')
    expect(flagsOf(output, 'no_ingredient_lines')).toEqual([noIngredientLines])
  })

  it('does not flag a recipe with an ingredient line', async () => {
    const lines = ['For the sauce:', '50g butter']
    const output = await runOn(lines, clefFor({ '50g butter': 'butter' }))
    expect(flagsOf(output, 'no_ingredient_lines')).toEqual([])
  })

  it('raises nothing in a partial run, where a role may still be unknown', async () => {
    const output = await runOn(['For the sauce:', 'Serves 4'], unavailableClef)
    expect(output.runStatus).toBe('partial')
    expect(output.flags).toEqual([])
  })
})

describe('the same ingredient twice in one section', () => {
  const duplicate = (lineIndex: number, ingredientId: string, earlier: number) => ({
    target: { scope: 'line', lineIndex, partIndex: 0, field: 'ingredient' },
    code: 'duplicate_ingredient',
    severity: 'check',
    answer: { kind: 'exact', ingredientId },
    alternatives: [],
    // The ingredient's words in "25g butter".
    span: [4, 10],
    // "Butter is also on line 1": the first line in the section naming it.
    related: { lineIndex: earlier, partIndex: 0 },
  })
  const ingredients = {
    '50g butter': 'butter',
    '25g butter': 'butter',
    '100g caster sugar': 'caster sugar',
    'butter, for greasing': 'butter',
  }

  it('flags each later quantified line naming an ingredient already in its section', async () => {
    const lines = ['50g butter', '100g caster sugar', '25g butter', '25g butter']
    const output = await runOn(lines, clefFor(ingredients))
    expect(flagsOf(output, 'duplicate_ingredient')).toEqual([
      duplicate(2, id(1), 0),
      duplicate(3, id(1), 0),
    ])
  })

  it.each([
    ['in different sections', ['50g butter', 'For the topping:', '25g butter']],
    ['when one line is unquantified', ['50g butter', 'butter, for greasing']],
    ['when the lines are unresolved', ['200g dragon fruit', '100g dragon fruit']],
  ])('does not flag the same ingredient %s', async (_name, lines) => {
    const output = await runOn(
      lines,
      clefFor({
        ...ingredients,
        '200g dragon fruit': 'dragon fruit',
        '100g dragon fruit': 'dragon fruit',
      }),
    )
    expect(flagsOf(output, 'duplicate_ingredient')).toEqual([])
  })

  it('does not flag lines that only share an approximated parent', async () => {
    // "Salted butter" and "unsalted butter" are both approximated to butter;
    // they may be different ingredients, so only an exact match is a repeat.
    const lines = ['50g salted butter', '25g unsalted butter']
    const output = await runOn(
      lines,
      clefFor(
        { '50g salted butter': 'salted butter', '25g unsalted butter': 'unsalted butter' },
        { picks: { '50g salted butter': 'butter', '25g unsalted butter': 'butter' } },
      ),
    )
    expect(output.lines.map((l) => l.parts[0]!.resolution.value)).toEqual([
      { kind: 'parent', ingredientId: id(1) },
      { kind: 'parent', ingredientId: id(1) },
    ])
    expect(flagsOf(output, 'duplicate_ingredient')).toEqual([])
  })

  it('raises nothing in a partial run', async () => {
    const output = await runOn(['50g butter', '25g butter'], unavailableClef)
    expect(output.flags).toEqual([])
  })
})

describe('a unit that cannot measure its ingredient', () => {
  const ingredients = {
    '500ml eggs': 'eggs',
    '200g eggs': 'eggs',
    '1 cup caster sugar': 'caster sugar',
    '2 tbsp milk': 'milk',
  }

  it('flags a mass or volume unit on a counted ingredient with no conversion, in place of no_conversion', async () => {
    const output = await runOn(['500ml eggs'], clefFor(ingredients))
    const part = output.lines[0]!.parts[0]!
    expect(part.canonical).toEqual({ source: null, value: null })
    expect(output.flags.filter((f) => f.code !== 'review_first')).toEqual([
      {
        target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'unit' },
        code: 'unit_mismatch',
        severity: 'check',
        answer: part.unit.value,
        alternatives: [],
        // "ml" in "500ml eggs".
        span: [3, 5],
        related: null,
      },
    ])
  })

  it('flags it when a correction points the line at a counted ingredient', async () => {
    const line = '500ml milk'
    const pin: Pin = {
      scope: 'line',
      lineIndex: 0,
      partIndex: 0,
      lineHash: lineHash(line),
      field: 'ingredient',
      value: id(3),
    }
    const output = await runOn([line], clefFor({ [line]: 'milk' }), { pins: [pin] })
    expect(output.flags.map((f) => [f.code, f.target])).toEqual([
      ['unit_mismatch', { scope: 'line', lineIndex: 0, partIndex: 0, field: 'unit' }],
    ])
  })

  it.each([
    ['a mass of a counted ingredient with an item weight', '200g eggs'],
    ['a volume of a mass ingredient with no density (a knowledge base gap)', '1 cup caster sugar'],
    ['a volume of a volume ingredient', '2 tbsp milk'],
  ])('does not flag %s', async (_name, line) => {
    const output = await runOn([line], clefFor(ingredients))
    expect(flagsOf(output, 'unit_mismatch')).toEqual([])
  })
})

describe('a correction to an ingredient the knowledge base does not know', () => {
  const line = '50g butter'
  const pin: Pin = {
    scope: 'line',
    lineIndex: 0,
    partIndex: 0,
    lineHash: lineHash(line),
    field: 'ingredient',
    value: id(99),
  }

  it('is orphaned: kept, not applied, and flagged with its old value', async () => {
    const output = await runOn([line], clefFor({ [line]: 'butter' }), { pins: [pin] })
    expect(output.lines[0]!.parts[0]!.resolution).toEqual({
      source: 'rule',
      value: { kind: 'exact', ingredientId: id(1) },
    })
    expect(output.flags).toEqual([
      {
        target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'ingredient' },
        code: 'orphaned_correction',
        severity: 'check',
        answer: id(99),
        alternatives: [],
        // The line's ingredient as it reads now.
        span: [4, 10],
        related: null,
      },
    ])
  })

  it('applies without a knowledge base, which has nothing to check it against', async () => {
    const output = await runOn([line], clefFor({ [line]: 'butter' }), {
      pins: [pin],
      knowledge: null,
    })
    expect(output.lines[0]!.parts[0]!.resolution).toEqual({
      source: 'correction',
      value: { kind: 'exact', ingredientId: id(99) },
    })
    expect(output.flags).toEqual([])
  })
})
