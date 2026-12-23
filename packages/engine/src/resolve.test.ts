import { describe, expect, it } from 'vitest'
import {
  defaultConfig,
  EngineOutput,
  lineHash,
  run,
  type ClefClient,
  type ClefRequest,
  type EngineConfig,
  type LineKind,
} from './index.ts'
import { choiceAnswer, extractAnswers, sourceOf, testDeps, testKb, tagAnswers } from './testing.ts'

// Stage 5, the rule rung (docs/spec/engine-pipeline.md section 3): the
// ingredient span is looked up in the KB name index.

const BASMATI = '00000000-0000-4000-8000-000000000001'
const RED_ONION = '00000000-0000-4000-8000-000000000002'
const PAPRIKA = '00000000-0000-4000-8000-000000000003'
const SALT = '00000000-0000-4000-8000-000000000004'
const CORIANDER_LEAF = '00000000-0000-4000-8000-000000000005'
const CORIANDER_SEED = '00000000-0000-4000-8000-000000000006'

const kb = testKb([
  { id: BASMATI, slug: 'basmati-rice', names: ['Basmati rice'] },
  { id: RED_ONION, slug: 'red-onion', names: ['Red onion'] },
  { id: PAPRIKA, slug: 'paprika', names: ['Paprika'] },
  { id: SALT, slug: 'salt', names: ['Salt'] },
  // Own en-gb names rank first, then other own names, then OFF names.
  { id: CORIANDER_LEAF, slug: 'coriander-leaf', names: [{ name: 'Coriander', rank: 0 }] },
  { id: CORIANDER_SEED, slug: 'coriander-seed', names: [{ name: 'Coriander', rank: 2 }] },
])

interface Labels {
  kind: LineKind
  ingredient: string | null
  /** Clef's pick among the resolution candidates it is offered, at probability `p` (default 1). */
  pick?: string
  p?: number
}

/** A fake Clef answering each line's questions as its labels say, keeping the requests. */
function labelledClef(lines: Record<string, Labels>) {
  const sent: ClefRequest[] = []
  const client: ClefClient = {
    ask: (request) => {
      if ('title' in request.state) return Promise.resolve(tagAnswers(request))
      sent.push(request)
      const line = request.state['line'] as string
      const labels = lines[line]
      if (!labels) return Promise.reject(new Error(`no labels for "${line}"`))
      const offered = request.questions['resolve'] as { criteria: object } | undefined
      const resolve =
        offered && labels.pick
          ? { resolve: choiceAnswer(labels.pick, Object.keys(offered.criteria), labels.p) }
          : {}
      return Promise.resolve({
        role: choiceAnswer('ingredient', ['header', 'ingredient', 'note']),
        compound: choiceAnswer('single', ['single', 'compound', 'alternatives']),
        kind: choiceAnswer(labels.kind, ['quantified', 'unquantified', 'not_ingredient']),
        ...extractAnswers(line, { ingredient: labels.ingredient }),
        ...resolve,
      })
    },
  }
  return { client, requests: () => sent.length, sent }
}

/** The options a request offered for the resolution question. */
function optionsOffered(request: ClefRequest): string[] {
  return Object.keys((request.questions['resolve'] as { criteria: object }).criteria)
}

async function resolutionOf(line: string, labels: Labels) {
  const clef = labelledClef({ [line]: labels })
  const output = await run(sourceOf([line]), [], testDeps({ kb, clef: clef.client }))
  expect(EngineOutput.parse(output)).toEqual(output)
  return { resolution: output.lines[0]!.parts[0]!.resolution, requests: clef.requests() }
}

describe('resolution by rule', () => {
  it('resolves a span with one hit in the name index as exact, asking Clef nothing about it', async () => {
    const { resolution, requests } = await resolutionOf('200g basmati rice', {
      kind: 'quantified',
      ingredient: 'basmati rice',
    })

    expect(resolution).toEqual({ source: 'rule', value: { kind: 'exact', ingredientId: BASMATI } })
    // The line's one request is the stages before resolution; none is added for it.
    expect(requests).toBe(1)
  })

  it('finds a plural span under its singular name', async () => {
    const { resolution } = await resolutionOf('2 red onions, finely chopped', {
      kind: 'quantified',
      ingredient: 'red onions',
    })

    expect(resolution).toEqual({
      source: 'rule',
      value: { kind: 'exact', ingredientId: RED_ONION },
    })
  })

  it('takes the best-ranked names only: an own en-gb name beats an OFF name for another ingredient', async () => {
    const { resolution } = await resolutionOf('1 bunch coriander', {
      kind: 'quantified',
      ingredient: 'coriander',
    })

    expect(resolution).toEqual({
      source: 'rule',
      value: { kind: 'exact', ingredientId: CORIANDER_LEAF },
    })
  })

  it('resolves an unquantified line as well', async () => {
    const { resolution } = await resolutionOf('Salt, to taste', {
      kind: 'unquantified',
      ingredient: 'Salt',
    })

    expect(resolution).toEqual({ source: 'rule', value: { kind: 'exact', ingredientId: SALT } })
  })

  it('leaves the line unresolved when neither the span nor any part of it is in the index', async () => {
    const { resolution } = await resolutionOf('1 dragon fruit', {
      kind: 'quantified',
      ingredient: 'dragon fruit',
    })

    expect(resolution).toEqual({
      source: 'rule',
      value: { kind: 'unresolved', ingredientId: null },
    })
  })

  it('leaves the line unresolved when it names no ingredient', async () => {
    const { resolution } = await resolutionOf('2 large', { kind: 'quantified', ingredient: null })

    expect(resolution).toEqual({
      source: 'rule',
      value: { kind: 'unresolved', ingredientId: null },
    })
  })

  it('gives a not-an-ingredient line no ingredient, so it never counts as unresolved', async () => {
    const output = await run(sourceOf(['500ml boiling water']), [], testDeps({ kb }))

    expect(output.lines[0]!.parts[0]!.kind).toEqual({ source: 'rule', value: 'not_ingredient' })
    expect(output.lines[0]!.parts[0]!.resolution).toEqual({ source: 'rule', value: null })
  })

  it('decides nothing without an ingredient span (Clef down)', async () => {
    const output = await run(sourceOf(['200g basmati rice']), [], testDeps({ kb }))

    expect(output.runStatus).toBe('partial')
    expect(output.lines[0]!.parts[0]!.resolution).toEqual({ source: null, value: null })
  })
})

// Stage 5, the Clef rung: where the rule leaves it open, Clef picks among
// candidates code built, in the line's one request.
describe('resolution by Clef', () => {
  const SPICE = '00000000-0000-4000-8000-000000000010'
  const SWEET_PAPRIKA = '00000000-0000-4000-8000-000000000011'
  const SEA_SALT = '00000000-0000-4000-8000-000000000012'
  const spices = testKb([
    { id: SPICE, slug: 'ground-spice', names: ['Ground spice'] },
    { id: PAPRIKA, slug: 'paprika', names: ['Paprika'], parents: [SPICE] },
    { id: SWEET_PAPRIKA, slug: 'sweet-paprika', names: ['Sweet paprika'], parents: [PAPRIKA] },
    { id: SALT, slug: 'salt', names: ['Salt'] },
    { id: SEA_SALT, slug: 'sea-salt', names: ['Salt'] },
  ])

  async function resolve(line: string, labels: Labels, kb = spices) {
    const clef = labelledClef({ [line]: labels })
    const output = await run(sourceOf([line]), [], testDeps({ kb, clef: clef.client }))
    expect(EngineOutput.parse(output)).toEqual(output)
    return { output, resolution: output.lines[0]!.parts[0]!.resolution, clef }
  }

  it('offers the index hits for the span and its parts, longest first, then their "is a" ancestors, then none', async () => {
    const { clef } = await resolve('1 tsp smoked sweet paprika', {
      kind: 'quantified',
      ingredient: 'smoked sweet paprika',
      pick: 'sweet-paprika',
    })

    expect(clef.sent).toHaveLength(1)
    expect(clef.sent[0]!.questions['resolve']).toEqual({
      type: 'choice',
      instructions: 'Which knowledge-base entry is the ingredient named in `line`?',
      criteria: {
        'sweet-paprika': 'Sweet paprika',
        paprika: 'Paprika',
        'ground-spice': 'Ground spice',
        none: 'None of these entries is the ingredient in the line.',
      },
    })
  })

  it('takes a confident pick of a partial-span hit as parent', async () => {
    const { resolution, clef } = await resolve('1 tsp smoked paprika', {
      kind: 'quantified',
      ingredient: 'smoked paprika',
      pick: 'paprika',
    })

    expect(resolution).toEqual({
      source: 'model',
      value: { kind: 'parent', ingredientId: PAPRIKA },
      answer: { kind: 'parent', ingredientId: PAPRIKA },
      confidence: 1,
      alternatives: [
        { value: { kind: 'parent', ingredientId: SPICE }, probability: 0 },
        { value: { kind: 'unresolved', ingredientId: null }, probability: 0 },
      ],
    })
    expect(clef.requests()).toBe(1)
  })

  it('takes a confident pick of an ancestor as parent', async () => {
    const { resolution } = await resolve('1 tsp smoked paprika', {
      kind: 'quantified',
      ingredient: 'smoked paprika',
      pick: 'ground-spice',
    })

    expect(resolution).toMatchObject({
      source: 'model',
      value: { kind: 'parent', ingredientId: SPICE },
    })
  })

  it('takes a pick whose name is the whole span as exact', async () => {
    const { resolution } = await resolve('Salt, to taste', {
      kind: 'unquantified',
      ingredient: 'Salt',
      pick: 'sea-salt',
    })

    expect(resolution).toMatchObject({
      source: 'model',
      value: { kind: 'exact', ingredientId: SEA_SALT },
    })
  })

  it('leaves the line unresolved when Clef picks none', async () => {
    const { resolution, output } = await resolve('1 tsp smoked paprika', {
      kind: 'quantified',
      ingredient: 'smoked paprika',
      pick: 'none',
    })

    expect(resolution).toMatchObject({
      source: 'model',
      value: { kind: 'unresolved', ingredientId: null },
      confidence: 1,
    })
    expect(output.flags).toEqual([])
  })

  it('below the gate leaves the line unresolved, offering the top candidate in a check flag', async () => {
    // Over three options at p 0.6: (0.6 - 1/3) / (2/3) = 0.4, under the 0.8 gate.
    const { resolution, output } = await resolve('1 tsp smoked paprika', {
      kind: 'quantified',
      ingredient: 'smoked paprika',
      pick: 'paprika',
      p: 0.6,
    })

    const alternatives = [
      { value: { kind: 'parent', ingredientId: SPICE }, probability: 0.2 },
      { value: { kind: 'unresolved', ingredientId: null }, probability: 0.2 },
    ]
    expect(resolution).toEqual({
      source: 'model',
      value: { kind: 'unresolved', ingredientId: null },
      answer: { kind: 'parent', ingredientId: PAPRIKA },
      confidence: expect.closeTo(0.4, 5) as number,
      alternatives,
    })
    expect(output.flags).toContainEqual({
      target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'ingredient' },
      code: 'low_confidence',
      severity: 'check',
      answer: { kind: 'parent', ingredientId: PAPRIKA },
      alternatives,
      // "smoked paprika" in "1 tsp smoked paprika".
      span: [6, 20],
      related: null,
    })
  })

  it('under review-first leaves resolution unknown, offering the pick in a review_first flag', async () => {
    const line = '1 tsp smoked paprika'
    const clef = labelledClef({
      [line]: { kind: 'quantified', ingredient: 'smoked paprika', pick: 'paprika' },
    })
    const config = {
      ...defaultConfig,
      questions: {
        ...defaultConfig.questions,
        resolveIngredient: { mode: 'review-first', gate: 0.8 },
      },
    } satisfies EngineConfig
    const output = await run(
      sourceOf([line]),
      [],
      testDeps({ kb: spices, clef: clef.client, config }),
    )

    expect(EngineOutput.parse(output)).toEqual(output)
    // Confident as the pick is, review-first applies nothing (engine-pipeline.md section 4).
    expect(output.lines[0]!.parts[0]!.resolution).toEqual({ source: null, value: null })
    expect(output.flags).toContainEqual({
      target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'ingredient' },
      code: 'review_first',
      severity: 'check',
      answer: { kind: 'parent', ingredientId: PAPRIKA },
      alternatives: [
        { value: { kind: 'parent', ingredientId: SPICE }, probability: 0 },
        { value: { kind: 'unresolved', ingredientId: null }, probability: 0 },
      ],
      span: [6, 20],
      related: null,
    })
  })

  it('leaves the line unresolved when only the span, not its words, has hits, so Clef was offered nothing', async () => {
    // Candidates come from the line's word tokens ("half half cream"); Clef's span is
    // the line's text between them ("half & half cream"), whose part "half & half" hits.
    const HALF_AND_HALF = '00000000-0000-4000-8000-000000000020'
    const dairy = testKb([{ id: HALF_AND_HALF, slug: 'half-and-half', names: ['Half & half'] }])
    const { resolution, clef } = await resolve(
      'a few splashes half & half cream',
      { kind: 'quantified', ingredient: 'half & half cream' },
      dairy,
    )

    expect(clef.sent[0]!.questions['resolve']).toBeUndefined()
    expect(resolution).toEqual({
      source: 'rule',
      value: { kind: 'unresolved', ingredientId: null },
    })
  })

  it('builds candidates from the line when the rules leave the span to Clef', async () => {
    const line = 'a few sprigs smoked paprika'
    const { resolution, clef } = await resolve(line, {
      kind: 'quantified',
      ingredient: 'smoked paprika',
      pick: 'paprika',
    })

    expect(optionsOffered(clef.sent[0]!)).toEqual(['paprika', 'ground-spice', 'none'])
    expect(resolution).toMatchObject({ value: { kind: 'parent', ingredientId: PAPRIKA } })
  })

  it('offers at most eight options, none included', async () => {
    const many = testKb(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((letter, i) => ({
        id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
        slug: `salt-${letter}`,
        names: ['Salt'],
      })),
    )
    const { clef } = await resolve(
      'Salt, to taste',
      { kind: 'unquantified', ingredient: 'Salt', pick: 'salt-a' },
      many,
    )

    const options = optionsOffered(clef.sent[0]!)
    expect(options).toHaveLength(8)
    expect(options.at(-1)).toBe('none')
  })

  it('asks nothing about resolution when the rule settles it', async () => {
    const { clef } = await resolve(
      '200g basmati rice',
      {
        kind: 'quantified',
        ingredient: 'basmati rice',
      },
      kb,
    )

    expect(clef.sent[0]!.questions['resolve']).toBeUndefined()
  })

  it('leaves resolution unknown with Clef down, and the run partial', async () => {
    const output = await run(sourceOf(['1 tsp smoked paprika']), [], testDeps({ kb: spices }))

    expect(output.runStatus).toBe('partial')
    expect(output.lines[0]!.parts[0]!.resolution).toEqual({ source: null, value: null })
  })

  it('leaves resolution unknown without a knowledge base', async () => {
    const line = '200g basmati rice'
    const clef = labelledClef({ [line]: { kind: 'quantified', ingredient: 'basmati rice' } })
    const output = await run(sourceOf([line]), [], testDeps({ kb: null, clef: clef.client }))

    expect(output.kbVersion).toBe('none')
    expect(output.lines[0]!.parts[0]!.resolution).toEqual({ source: null, value: null })
  })
})

describe('a pinned ingredient', () => {
  const line = '200g basmati rice'
  const pin = (value: unknown) => ({
    scope: 'line' as const,
    lineIndex: 0,
    partIndex: 0,
    lineHash: lineHash(line),
    field: 'ingredient',
    value,
  })

  it('skips the ladder: the correction is the resolution, even with Clef down', async () => {
    const output = await run(sourceOf([line]), [pin(RED_ONION)], testDeps({ kb }))

    expect(output.lines[0]!.parts[0]!.resolution).toEqual({
      source: 'correction',
      value: { kind: 'exact', ingredientId: RED_ONION },
    })
  })

  it('wins over the name index', async () => {
    const clef = labelledClef({ [line]: { kind: 'quantified', ingredient: 'basmati rice' } })
    const output = await run(
      sourceOf([line]),
      [pin(RED_ONION)],
      testDeps({ kb, clef: clef.client }),
    )

    expect(output.lines[0]!.parts[0]!.resolution).toMatchObject({
      source: 'correction',
      value: { ingredientId: RED_ONION },
    })
    expect(output.flags).toEqual([])
  })

  it('is orphaned when its value is not an ingredient id', async () => {
    const clef = labelledClef({ [line]: { kind: 'quantified', ingredient: 'basmati rice' } })
    const output = await run(sourceOf([line]), [pin('rice')], testDeps({ kb, clef: clef.client }))

    expect(output.lines[0]!.parts[0]!.resolution).toEqual({
      source: 'rule',
      value: { kind: 'exact', ingredientId: BASMATI },
    })
    expect(output.flags).toEqual([
      {
        target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'ingredient' },
        code: 'orphaned_correction',
        severity: 'check',
        answer: 'rice',
        alternatives: [],
        // "basmati rice" in "200g basmati rice".
        span: [5, 17],
        related: null,
      },
    ])
  })
})
