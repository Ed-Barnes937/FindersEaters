import { describe, expect, it } from 'vitest'
import { EngineOutput, lineHash, run, type ClefClient, type LineKind } from './index.ts'
import { choiceAnswer, extractAnswers, sourceOf, testDeps, testKb } from './testing.ts'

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
}

/** A fake Clef answering each line's questions as its labels say, counting requests. */
function labelledClef(lines: Record<string, Labels>) {
  let requests = 0
  const client: ClefClient = {
    ask: (request) => {
      requests += 1
      const line = request.state['line'] as string
      const labels = lines[line]
      if (!labels) return Promise.reject(new Error(`no labels for "${line}"`))
      return Promise.resolve({
        role: choiceAnswer('ingredient', ['header', 'ingredient', 'note']),
        compound: choiceAnswer('single', ['single', 'compound', 'alternatives']),
        kind: choiceAnswer(labels.kind, ['quantified', 'unquantified', 'not_ingredient']),
        ...extractAnswers(line, { ingredient: labels.ingredient }),
      })
    },
  }
  return { client, requests: () => requests }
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

  it('decides nothing when only part of the span is in the index: that is the Clef rung', async () => {
    const { resolution } = await resolutionOf('1 tsp smoked paprika', {
      kind: 'quantified',
      ingredient: 'smoked paprika',
    })

    expect(resolution).toEqual({ source: null, value: null })
  })

  it('decides nothing when the best-ranked names point at two ingredients', async () => {
    const twoSalts = testKb([
      { id: SALT, slug: 'salt', names: ['Salt'] },
      { id: PAPRIKA, slug: 'sea-salt', names: ['Salt'] },
    ])
    const line = 'Salt, to taste'
    const clef = labelledClef({ [line]: { kind: 'unquantified', ingredient: 'Salt' } })
    const output = await run(sourceOf([line]), [], testDeps({ kb: twoSalts, clef: clef.client }))

    expect(output.lines[0]!.parts[0]!.resolution).toEqual({ source: null, value: null })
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
      },
    ])
  })
})
