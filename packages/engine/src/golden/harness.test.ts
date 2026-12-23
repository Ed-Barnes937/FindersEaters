import { describe, expect, it } from 'vitest'
import { defaultConfig, engineVersion, type ClefClient, type ClefRequest } from '../index.ts'
import { choiceAnswer, extractAnswers, testDeps, testKb } from '../testing.ts'
import { goldenClef } from './golden-clef.ts'
import { formatReport, GoldenSet, linesOf, runGolden, type FieldScore } from './index.ts'

const fields = (overrides: Record<string, unknown> = {}) => ({
  quantity: null,
  unit: null,
  size: null,
  ingredient: null,
  prep: null,
  note: null,
  ...overrides,
})

const golden = GoldenSet.parse({
  lines: [
    { id: 'D1', line: 'For the sauce:', source: 'example.com', role: 'header' },
    { id: 'D2', line: 'Marinade', source: 'example.com', role: 'header' },
    {
      id: 'D3',
      line: '1½ tsp &amp; ground cumin',
      source: 'example.com',
      role: 'ingredient',
      compound: 'single',
      kind: 'quantified',
      fields: fields({ quantity: '1½', unit: 'tsp', ingredient: ['ground cumin', 'cumin'] }),
    },
    // Labelled a note, but it starts with a number: the role rule gets it wrong.
    { id: 'D4', line: '4 servings', source: 'example.com', role: 'note' },
    {
      id: 'H1',
      line: 'Held-out line',
      source: 'example.com',
      role: 'note',
      set: 'heldout',
      recipe: 'R9',
      capture: 'manual',
    },
    {
      id: 'H2',
      line: '3 held-out eggs',
      source: 'example.com',
      role: 'note',
      set: 'heldout',
      recipe: 'R9',
      capture: 'manual',
    },
  ],
  recipes: [],
})

function score(report: { fields: FieldScore[] }, field: string): FieldScore {
  const found = report.fields.find((f) => f.field === field)
  if (!found) throw new Error(`no score for ${field}`)
  return found
}

describe('golden harness', () => {
  it('scores each field per stage: right, wrong and unknown, with the source of each answer', async () => {
    const report = await runGolden(golden, 'dev', testDeps())

    expect(report.lines).toBe(4)
    expect(score(report, 'segment.role')).toMatchObject({
      n: 4,
      correct: 2,
      wrong: 1,
      unknown: 1,
      bySource: { rule: 3 },
    })
    expect(score(report, 'segment.structure')).toMatchObject({
      n: 1,
      correct: 1,
      wrong: 0,
      unknown: 0,
    })
    expect(score(report, 'classify.kind')).toMatchObject({ n: 1, correct: 0, wrong: 0, unknown: 1 })
    // Quantity and unit are scored on the text they read from the line.
    expect(score(report, 'extract.quantity')).toMatchObject({
      n: 1,
      correct: 1,
      unknown: 0,
      bySource: { rule: 1 },
    })
    expect(score(report, 'extract.unit')).toMatchObject({ n: 1, correct: 1, bySource: { rule: 1 } })
    // The words need Clef's labels, and Clef is down here.
    expect(score(report, 'extract.ingredient')).toMatchObject({ n: 1, correct: 0, unknown: 1 })
    expect(score(report, 'extract.optional')).toMatchObject({ n: 1, correct: 1, unknown: 0 })
    // Resolution looks up the ingredient span, which needs Clef's labels.
    expect(score(report, 'resolve.ingredient')).toMatchObject({ n: 1, unknown: 1 })
  })

  it('reports canonical measure as coverage only, since the golden set has no canonical labels', async () => {
    const cumin = '00000000-0000-4000-8000-000000000001'
    const kb = testKb([
      {
        id: cumin,
        slug: 'ground-cumin',
        names: ['Ground cumin'],
        measures: { dimension: 'mass', gramsPerMl: 0.5 },
      },
    ])
    const deps = testDeps({ kb, clef: goldenClef(linesOf(golden, 'dev')) })
    const report = await runGolden(golden, 'dev', deps)

    // D3, "1½ tsp ground cumin", resolves by rule and converts by the unit facts and its density.
    expect(score(report, 'canonicalise.measure')).toMatchObject({
      n: 1,
      correct: 0,
      wrong: 0,
      unknown: 0,
      graded: false,
      bySource: { derived: 1 },
    })
    expect(formatReport(report)).toContain(
      '| canonicalise.measure | 1 | - | - | 0 | - | 0 | 0 | 0 | 1 |',
    )
  })

  // The golden resolve labels are the spike's candidate keys, not KB ids, so nothing is graded.
  it('reports resolution as coverage, by source and by kind, on every single ingredient line', async () => {
    const cumin = '00000000-0000-4000-8000-000000000001'
    const deps = testDeps({
      kb: testKb([{ id: cumin, slug: 'ground-cumin', names: ['Ground cumin'] }]),
      clef: goldenClef(linesOf(golden, 'dev')),
    })
    const report = await runGolden(golden, 'dev', deps)

    expect(score(report, 'resolve.ingredient')).toMatchObject({
      n: 1,
      correct: 0,
      wrong: 0,
      unknown: 0,
      graded: false,
      bySource: { rule: 1 },
      byKind: { exact: 1 },
    })
    expect(report.misses?.filter((m) => m.field === 'resolve.ingredient')).toEqual([])
    const text = formatReport(report)
    expect(text).toContain('| resolve.ingredient | 1 | - | - | 0 | - | 1 | 0 | 0 | 0 |')
    expect(text).toContain('Resolution kinds: 1 exact, 0 parent, 0 unresolved.')
  })

  it('scores normalise on every golden span surviving it and mapping back to the original', async () => {
    const report = await runGolden(golden, 'dev', testDeps())
    expect(score(report, 'normalise.spans')).toMatchObject({ n: 1, correct: 1, wrong: 0 })
  })

  it('finds a golden span at any of its places in the line, not only the first', async () => {
    // The first "2" in the normalised line is part of the "1/2" that "½" became.
    const repeated = GoldenSet.parse({
      lines: [
        {
          id: 'D5',
          line: '½ lime, cut into 2',
          source: 'example.com',
          role: 'ingredient',
          compound: 'single',
          kind: 'quantified',
          fields: fields({ quantity: '½', ingredient: 'lime', prep: 'cut into', note: '2' }),
        },
      ],
      recipes: [],
    })
    const report = await runGolden(repeated, 'dev', testDeps())
    expect(score(report, 'normalise.spans')).toMatchObject({ n: 1, correct: 1, wrong: 0 })
  })

  it('lists the dev misses, but only counts held-out ones', async () => {
    const dev = await runGolden(golden, 'dev', testDeps())
    expect(dev.misses).toEqual([
      { id: 'D4', field: 'segment.role', expected: 'note', got: 'ingredient', source: 'rule' },
    ])

    const heldout = await runGolden(golden, 'heldout', testDeps())
    expect(score(heldout, 'segment.role')).toMatchObject({ n: 2, wrong: 1 })
    expect(heldout.misses).toBeNull()
  })

  it('sends Clef nothing but dev lines in dev mode', async () => {
    const asked: ClefRequest[] = []
    const clef: ClefClient = {
      ask: (request) => {
        asked.push(request)
        return Promise.reject(new Error('offline'))
      },
    }
    await runGolden(golden, 'dev', testDeps({ clef }))

    expect(asked.map((r) => r.state['line'])).toEqual([
      'Marinade',
      '1½ tsp &amp; ground cumin',
      '4 servings',
    ])
  })

  it('counts, per field, the model answers at or above the stage gate and how many were right', async () => {
    // "Marinade" (labelled a header) is the one line Clef is asked the role of; it answers header at p 0.98.
    const clef: ClefClient = {
      ask: (request) =>
        Promise.resolve(
          Object.fromEntries(
            Object.entries(request.questions).map(([id, question]) => {
              const options = Object.keys(question.type === 'choice' ? question.criteria : {})
              const top = id === 'role' ? 'header' : options[0]!
              const probabilities = Object.fromEntries(
                options.map((o) => [o, o === top ? 0.98 : 0.01]),
              )
              return [id, { choice: top, probabilities }]
            }),
          ),
        ),
    }
    const report = await runGolden(golden, 'dev', testDeps({ clef }))
    const role = score(report, 'segment.role')
    expect(role.bySource.model).toBe(1)
    expect(role.atGate).toEqual({ n: 1, correct: 1 })
    expect(score(report, 'segment.structure').atGate).toEqual({ n: 0, correct: 0 })
  })

  it("counts Extract's token-label answers at or above the Extract gate", async () => {
    // D3's kind is asked and its tokens labelled at p 0.98: the ingredient is read from the labels.
    const clef: ClefClient = {
      ask: (request) => {
        const line = String(request.state['line'])
        const answers: Record<string, unknown> = {
          ...extractAnswers(
            line,
            { quantity: '1½', unit: 'tsp', ingredient: 'ground cumin' },
            0.98,
          ),
        }
        return Promise.resolve(
          Object.fromEntries(
            Object.entries(request.questions).map(([id, question]) => {
              const options = Object.keys(question.type === 'choice' ? question.criteria : {})
              const top = id === 'kind' ? 'quantified' : options[0]!
              return [id, answers[id] ?? choiceAnswer(top, options, 0.98)]
            }),
          ),
        )
      },
    }
    const report = await runGolden(golden, 'dev', testDeps({ clef }))
    const ingredient = score(report, 'extract.ingredient')
    expect(ingredient.bySource.model).toBe(1)
    expect(ingredient.atGate).toEqual({ n: 1, correct: 1 })
  })

  it('records the engine version, model id, answer fingerprint and confidence formula', async () => {
    const report = await runGolden(golden, 'dev', testDeps())
    expect(report.engine).toEqual({
      version: engineVersion(defaultConfig),
      modelId: '@cf/cloudflare/clef',
      answerFingerprint: null,
      confidenceFormula: 'jev-normalised',
      framingVersion: 'v2',
    })

    const text = formatReport(report)
    expect(text).toContain('@cf/cloudflare/clef')
    expect(text).toContain('jev-normalised')
    expect(text).toContain('| segment.role | 4 | 2 | 1 | 1 |')
  })
})
