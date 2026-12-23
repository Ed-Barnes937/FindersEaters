import { describe, expect, it } from 'vitest'
import { syntheticContext } from './fixtures.ts'
import { describeReason } from './describe.ts'
import { demoInput, parseArgs, renderReport, runReport } from './report.ts'
import { suggest } from './suggest.ts'
import { DEFAULT_WEIGHTS } from './weights.ts'

const labels = {
  names: { r1: 'Fennel and sausage pasta', fennel: 'fennel', cream: 'cream' },
  referenceDate: '2026-10-13',
}

describe('describeReason', () => {
  it('uses the spec phrasings', () => {
    const d = (r: Parameters<typeof describeReason>[0]) => describeReason(r, labels)
    expect(d({ kind: 'favourite', contribution: 0.6 })).toBe('A favourite')
    expect(d({ kind: 'effort', contribution: 0.3, value: 'easy' })).toBe('Easy')
    expect(d({ kind: 'effort', contribution: -0.3, value: 'hard' })).toBe('Hard: more hands-on')
    expect(d({ kind: 'recently_cooked', contribution: -0.3, date: '2026-10-03' })).toBe(
      'Had it 10 days ago',
    )
    expect(d({ kind: 'recently_cooked', contribution: -0.3, date: '2026-10-13' })).toBe(
      'Had it today',
    )
    expect(d({ kind: 'recently_cooked', contribution: -0.3, date: '2026-10-21' })).toBe(
      'Already planned for 21 Oct',
    )
    expect(d({ kind: 'fresh', contribution: 0, planEmpty: true })).toBe(
      'A first pick: nothing to match yet',
    )
    expect(d({ kind: 'fresh', contribution: 0, planEmpty: false })).toBe(
      'Different from the rest of the plan',
    )
    expect(
      d({
        kind: 'overlap',
        contribution: 0.5,
        shared: [{ ingredientId: 'fennel', withRecipeId: 'r1' }],
      }),
    ).toBe('Uses the rest of the fennel from Fennel and sausage pasta')
    expect(
      d({
        kind: 'overlap',
        contribution: 0.5,
        shared: [
          { ingredientId: 'fennel', withRecipeId: 'r1' },
          { ingredientId: 'cream', withRecipeId: 'r1' },
        ],
      }),
    ).toBe('Shares fennel and cream with Fennel and sausage pasta')
    expect(
      d({
        kind: 'variety',
        contribution: -0.15,
        shared: [{ dimension: 'carb', value: 'pasta', count: 1 }],
      }),
    ).toBe('Another pasta dish')
    expect(
      d({
        kind: 'variety',
        contribution: -0.3,
        shared: [{ dimension: 'protein', value: 'chicken', count: 2 }],
      }),
    ).toBe('Third chicken dish this week')
  })
})

describe('renderReport', () => {
  const input = demoInput()
  const result = suggest(input.request, input.context, input.weights)
  const text = renderReport(input, result)

  it('prints each pick with its score, card reasons, all reasons and the weights', () => {
    expect(text).toContain('Pick 1: ')
    expect(text).toMatch(/score [-0-9.]+/)
    expect(text).toContain('Card:')
    expect(text).toContain('All reasons:')
    expect(text).toContain('Weights:')
    expect(text).toContain(`overlap ${DEFAULT_WEIGHTS.overlap}`)
    expect(text).toContain('Group 0: asked')
  })

  it('shows signed contributions', () => {
    expect(text).toMatch(/[+-]\d\.\d{2} /)
  })

  it('names the recipe, not the id, when a name is known', () => {
    const first = input.context.recipes.find((r) => r.id === result.suggestions[0]!.recipeId)!
    expect(text).toContain(input.names![first.id]!)
  })

  it('applies a weights override and prints it', () => {
    const out = renderReport(
      { ...input, weights: { favourite: 0.9 } },
      suggest(input.request, input.context, { favourite: 0.9 }),
    )
    expect(out).toContain('favourite 0.9')
  })
})

describe('parseArgs and runReport', () => {
  it('parses a file, --weights and --demo', () => {
    expect(parseArgs(['in.json', '--weights', '{"overlap":2}'])).toEqual({
      file: 'in.json',
      weights: '{"overlap":2}',
      demo: false,
    })
    expect(parseArgs(['--demo'])).toEqual({ demo: true })
  })

  it('runs on JSON text with a weights flag overriding the file', () => {
    const base = syntheticContext(30)
    const json = JSON.stringify({
      request: { planId: 'p', groups: [{ count: 2 }], pending: [], skipped: [] },
      context: { ...base, pool: [base.recipes.map((r) => r.id)] },
      weights: { overlap: 0.5 },
    })
    const out = runReport(json, '{"overlap":2}')
    expect(out).toContain('overlap 2')
    expect(out).not.toContain('overlap 0.5')
  })

  it('rejects input that is not request and context', () => {
    expect(() => runReport('{"foo":1}')).toThrow(/request/)
  })
})
