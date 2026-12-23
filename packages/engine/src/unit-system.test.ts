import { describe, expect, it } from 'vitest'
import {
  defaultConfig,
  EngineOutput,
  run,
  type ClefClient,
  type ClefRequest,
  type EngineConfig,
} from './index.ts'
import { extractAnswers, sourceOf, tagAnswers, testDeps, testKb } from './testing.ts'

// Stage 6, the recipe's unit system (docs/spec/engine-pipeline.md section 3,
// docs/spec/v0.1.md section 17.4): the source-domain table, else Clef for an
// unknown domain whose recipe uses a unit the systems disagree on.

const kindAnswer = {
  choice: 'quantified',
  probabilities: { quantified: 1, unquantified: 0, not_ingredient: 0 },
}

/**
 * A fake Clef: the unit system question gets `system` (in the recipe-level
 * request, beside the tags, which get `none`), every line gets `kindAnswer`
 * and every token labelled filler. Only recipe-level flags are looked at here.
 */
function clefAnswering(system: Record<string, number>) {
  const requests: ClefRequest[] = []
  const choice = Object.entries(system).sort((a, b) => b[1] - a[1])[0]?.[0]
  const client: ClefClient = {
    ask: (request) => {
      requests.push(request)
      if ('title' in request.state) {
        return Promise.resolve({
          ...tagAnswers(request),
          ...('unit_system' in request.questions && {
            unit_system: { choice, probabilities: system },
          }),
        })
      }
      return Promise.resolve({
        kind: kindAnswer,
        ...extractAnswers(request.state['line'] as string),
      })
    },
  }
  return { client, requests }
}

async function runOn(
  lines: string[],
  sourceDomain: string | null,
  clef?: ClefClient,
  config: EngineConfig = defaultConfig,
) {
  const output = await run(
    sourceOf(lines, { sourceDomain }),
    [],
    testDeps({ config, ...(clef && { clef }) }),
  )
  expect(EngineOutput.parse(output)).toEqual(output)
  return { ...output, flags: output.flags.filter((f) => f.target.scope === 'recipe') }
}

describe('unit system: the source-domain table', () => {
  it.each([
    ['bbcgoodfood.com', 'uk'],
    ['www.bbcgoodfood.com', 'uk'],
    ['bbc.co.uk/food', 'uk'],
    ['any-site.co.uk', 'uk'],
    ['taste.com.au', 'au'],
    ['someone.net.au', 'au'],
    ['https://www.recipetineats.com/chicken-curry/', 'au'],
    ['allrecipes.com', 'us'],
    ['cooking.nytimes.com', 'us'],
  ])('decides %s as %s by rule, with no Clef question', async (domain, system) => {
    const clef = clefAnswering({})
    const output = await runOn(['1 cup frozen peas'], domain, clef.client)

    expect(output.recipe.unitSystem).toEqual({ source: 'rule', value: system })
    expect(output.runStatus).toBe('complete')
    expect(clef.requests.some((r) => 'unit_system' in r.questions)).toBe(false)
  })

  it('leaves the system unknown, and asks nothing, when no unit depends on it', async () => {
    const clef = clefAnswering({})
    const lines = ['200g basmati rice', '1 tsp ground cumin']
    const output = await runOn(lines, 'example.com', clef.client)

    expect(output.recipe.unitSystem).toEqual({ source: null, value: null })
    expect(output.runStatus).toBe('complete')
    expect(clef.requests.some((r) => 'unit_system' in r.questions)).toBe(false)
    expect(output.flags).toEqual([])
  })

  it('ships auto at gate 0.8 in configuration', () => {
    expect(defaultConfig.questions.unitSystem).toEqual({ mode: 'auto', gate: 0.8 })
  })
})

describe('unit system: Clef for an unknown domain with an ambiguous unit', () => {
  it("asks the spike's question about the first ambiguous line, with the site", async () => {
    const clef = clefAnswering({
      us_customary: 1,
      uk_imperial: 0,
      metric_cup: 0,
      not_applicable: 0,
    })
    const output = await runOn(
      ['200g butter', '1 pint heavy cream'],
      'deliaonline.com',
      clef.client,
    )

    const asked = clef.requests.find((r) => 'unit_system' in r.questions)!
    // The spike's unit system state, beside the tags' state in the one recipe-level request.
    expect(asked.state).toMatchObject({
      line: '1 pint heavy cream',
      source_site: 'deliaonline.com',
    })
    expect(asked.questions.unit_system).toMatchObject({
      type: 'choice',
      instructions:
        'Which measurement system do the cup or pint measures in `line` use, given `source_site`?',
    })
    expect(output.recipe.unitSystem).toMatchObject({ source: 'model', value: 'us', confidence: 1 })
    expect(output.flags).toEqual([])
  })

  it('asks about the first cup or pint line before an earlier tablespoon line', async () => {
    const clef = clefAnswering({
      us_customary: 1,
      uk_imperial: 0,
      metric_cup: 0,
      not_applicable: 0,
    })
    await runOn(['1 tbsp oil', '2 cups flour'], null, clef.client)

    const asked = clef.requests.find((r) => 'unit_system' in r.questions)!
    expect(asked.state).toMatchObject({ line: '2 cups flour', source_site: '' })
  })

  it("applies UK below the gate and flags unit_system_assumed with Clef's answer as the alternative", async () => {
    const clef = clefAnswering({
      us_customary: 0.6,
      uk_imperial: 0.2,
      metric_cup: 0.1,
      not_applicable: 0.1,
    })
    const output = await runOn(['2 cups flour'], null, clef.client)

    const asked = clef.requests.find((r) => 'unit_system' in r.questions)!
    expect(asked.state).toMatchObject({ line: '2 cups flour', source_site: '' })
    expect(output.recipe.unitSystem).toMatchObject({ source: 'model', value: 'uk', answer: 'us' })
    expect(output.flags).toEqual([
      {
        target: { scope: 'recipe', field: 'unitSystem' },
        code: 'unit_system_assumed',
        severity: 'check',
        answer: 'uk',
        // UK is the answer, so it is not offered again as an alternative.
        alternatives: [{ value: 'us', probability: 0.6 }],
        span: null,
        related: null,
      },
    ])
  })

  it('does not offer the applied system as its own alternative', async () => {
    const clef = clefAnswering({
      us_customary: 0.1,
      uk_imperial: 0.3,
      metric_cup: 0.5,
      not_applicable: 0.1,
    })
    const output = await runOn(['2 cups flour'], null, clef.client)

    expect(output.recipe.unitSystem).toMatchObject({ value: 'uk', answer: 'uk' })
    const flag = output.flags.find((f) => f.code === 'unit_system_assumed')!
    expect(flag.alternatives.map((a) => a.value)).toEqual(['us'])
  })

  it('applies UK and flags it when Clef says no system applies', async () => {
    const clef = clefAnswering({
      us_customary: 0,
      uk_imperial: 0,
      metric_cup: 0,
      not_applicable: 1,
    })
    const output = await runOn(['1 tbsp honey'], 'example.com', clef.client)

    expect(output.recipe.unitSystem).toMatchObject({ source: 'model', value: 'uk' })
    expect(output.flags.map((f) => f.code)).toEqual(['unit_system_assumed'])
  })

  it('runs review-first from configuration alone: the answer applied and flagged', async () => {
    const config: EngineConfig = {
      ...defaultConfig,
      questions: { ...defaultConfig.questions, unitSystem: { mode: 'review-first', gate: 0.8 } },
    }
    const clef = clefAnswering({
      us_customary: 0,
      uk_imperial: 0,
      metric_cup: 1,
      not_applicable: 0,
    })
    const output = await runOn(['1 cup frozen peas'], 'example.com', clef.client, config)

    expect(output.recipe.unitSystem).toMatchObject({ source: 'model', value: 'uk' })
    expect(output.flags.map((f) => [f.target, f.code])).toEqual([
      [{ scope: 'recipe', field: 'unitSystem' }, 'review_first'],
    ])
  })

  // D16: a metric cup is a 250 ml cup with a 15 ml tablespoon, unless the source is Australian.
  // Both ingredients are volume, so the canonical millilitres are the unit system's cup and tablespoon.
  const milkAndHoney = testKb([
    {
      id: '00000000-0000-4000-8000-000000000001',
      slug: 'milk',
      names: ['milk'],
      measures: { dimension: 'volume' },
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      slug: 'honey',
      names: ['honey'],
      measures: { dimension: 'volume' },
    },
  ])

  it('reads a metric cup from a New Zealand site as a 250 ml cup and a 15 ml tablespoon', async () => {
    const clef = clefAnswering({
      us_customary: 0,
      uk_imperial: 0,
      metric_cup: 1,
      not_applicable: 0,
    })
    const output = await run(
      sourceOf(['1 cup milk', '1 tbsp honey'], { sourceDomain: 'nzherald.co.nz' }),
      [],
      testDeps({ kb: milkAndHoney, clef: clef.client }),
    )

    expect(output.recipe.unitSystem).toMatchObject({ source: 'model', value: 'uk' })
    const ml = output.lines.map((l) => l.parts[0]!.canonical)
    expect(ml.map((c) => (c as { value: { min: number } }).value.min)).toEqual([250, 15])
  })

  it('reads an Australian source with a 20 ml tablespoon without asking Clef', async () => {
    const clef = clefAnswering({
      us_customary: 0,
      uk_imperial: 0,
      metric_cup: 1,
      not_applicable: 0,
    })
    const output = await run(
      sourceOf(['1 cup milk', '1 tbsp honey'], { sourceDomain: 'taste.com.au' }),
      [],
      testDeps({ kb: milkAndHoney, clef: clef.client }),
    )

    expect(output.recipe.unitSystem).toEqual({ source: 'rule', value: 'au' })
    expect(clef.requests.some((r) => 'unit_system' in r.questions)).toBe(false)
    const ml = output.lines.map((l) => l.parts[0]!.canonical)
    expect(ml.map((c) => (c as { value: { min: number } }).value.min)).toEqual([250, 20])
  })

  it('leaves the system unknown and the run partial when Clef is down', async () => {
    const output = await runOn(['1 cup frozen peas'], 'example.com')

    expect(output.runStatus).toBe('partial')
    expect(output.recipe.unitSystem).toEqual({ source: null, value: null })
    expect(output.flags).toEqual([])
  })
})
