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
    // Resolution looks up the ingredient span, which needs Clef's labels: no kind is decided.
    expect(score(report, 'resolve.ingredient').byKind).toBeUndefined()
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

  describe('resolution', () => {
    const CUMIN = '00000000-0000-4000-8000-000000000001'
    const GROUND_CUMIN = '00000000-0000-4000-8000-000000000002'
    const kb = testKb([
      { id: CUMIN, slug: 'cumin', names: ['Cumin'] },
      { id: GROUND_CUMIN, slug: 'ground-cumin', names: ['Ground cumin'], parents: [CUMIN] },
    ])
    // The labels are the spike's candidate keys: each is graded through its description's KB entry.
    const resolveLabel = (expected: string) => ({
      candidates: { cumin_ground: 'ground cumin', cumin_seed: 'cumin seeds' },
      expected,
    })
    const labelled = (line: string, ingredient: string, expected: string) =>
      GoldenSet.parse({
        lines: [
          {
            id: 'D1',
            line,
            source: 'example.com',
            role: 'ingredient',
            compound: 'single',
            kind: 'quantified',
            fields: fields({ quantity: '1', unit: 'tsp', ingredient }),
            resolve: resolveLabel(expected),
          },
          // No resolve label: counted by kind, not graded.
          {
            id: 'D2',
            line: '2 tsp cumin',
            source: 'example.com',
            role: 'ingredient',
            compound: 'single',
            kind: 'quantified',
            fields: fields({ quantity: '2', unit: 'tsp', ingredient: 'cumin' }),
          },
        ],
        recipes: [],
      })

    it('grades lines with a resolve label and counts kinds on every single ingredient line', async () => {
      const set = labelled('1 tsp ground cumin', 'ground cumin', 'cumin_ground')
      const deps = testDeps({ kb, clef: goldenClef(linesOf(set, 'dev')) })
      const report = await runGolden(set, 'dev', deps)

      expect(score(report, 'resolve.ingredient')).toMatchObject({
        n: 1,
        correct: 1,
        wrong: 0,
        unknown: 0,
        graded: true,
        bySource: { rule: 1 },
        byKind: { exact: 2 },
      })
      const text = formatReport(report)
      expect(text).toContain('| resolve.ingredient | 1 | 1 | 0 | 0 | 1.00 | 1 | 0 | 0 | 0 |')
      expect(text).toContain('Resolution kinds: 2 exact, 0 parent, 0 unresolved.')
    })

    it('grades a Clef pick right when it is the labelled entry, counting it at the gate', async () => {
      const set = labelled('1 tsp smoked ground cumin', 'smoked ground cumin', 'cumin_ground')
      const deps = testDeps({ kb, clef: goldenClef(linesOf(set, 'dev')) })
      const report = await runGolden(set, 'dev', deps)

      expect(score(report, 'resolve.ingredient')).toMatchObject({
        n: 1,
        correct: 1,
        bySource: { model: 1 },
        atGate: { n: 1, correct: 1 },
        byKind: { parent: 1, exact: 1 },
      })
    })

    it('grades a Clef pick of another entry wrong, as a miss with its confidence at the gate', async () => {
      const set = labelled('1 tsp smoked ground cumin', 'smoked ground cumin', 'cumin_ground')
      const labels = goldenClef(linesOf(set, 'dev'))
      const picksCumin: ClefClient = {
        ask: async (request) => {
          const answers = await labels.ask(request)
          const offered = request.questions['resolve'] as { criteria: object } | undefined
          return offered
            ? { ...answers, resolve: choiceAnswer('cumin', Object.keys(offered.criteria)) }
            : answers
        },
      }
      const report = await runGolden(set, 'dev', testDeps({ kb, clef: picksCumin }))

      expect(score(report, 'resolve.ingredient')).toMatchObject({
        n: 1,
        correct: 0,
        wrong: 1,
        atGate: { n: 1, correct: 0 },
      })
      expect(report.misses).toContainEqual({
        id: 'D1',
        field: 'resolve.ingredient',
        expected: 'cumin_ground',
        got: { kind: 'parent', ingredientId: CUMIN },
        source: 'model',
      })
    })

    it('leaves a label ungraded when the KB has no entry under its description', async () => {
      const set = labelled('1 tsp smoked ground cumin', 'smoked ground cumin', 'cumin_seed')
      const report = await runGolden(
        set,
        'dev',
        testDeps({ kb, clef: goldenClef(linesOf(set, 'dev')) }),
      )

      expect(score(report, 'resolve.ingredient')).toMatchObject({ n: 0 })
      expect(score(report, 'resolve.ingredient').byKind).toMatchObject({ unresolved: 1 })
    })

    it('grades an unresolved line right when the label is none', async () => {
      const set = labelled('1 tsp smoked ground cumin', 'smoked ground cumin', 'none')
      const labels = goldenClef(linesOf(set, 'dev'))
      const report = await runGolden(set, 'dev', testDeps({ kb, clef: labels }))

      expect(score(report, 'resolve.ingredient')).toMatchObject({ n: 1, correct: 1 })
      expect(score(report, 'resolve.ingredient').byKind).toMatchObject({ unresolved: 1 })
    })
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
    ]) // A golden line runs as a one-line recipe: tagging it would only spend requests.
    expect(asked.filter((r) => 'title' in r.state)).toEqual([])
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

describe('golden harness: recipe tags', () => {
  const recipe = (id: string, labels: Record<string, unknown>, set?: 'heldout') => ({
    id,
    title: `Recipe ${id}`,
    ingredients: ['400g chopped tomatoes', '2 eggs'],
    method_summary: 'Simmer the tomatoes, then poach the eggs in them.',
    expected_v01: labels,
    ...(set && { set }),
  })
  const withRecipes = GoldenSet.parse({
    lines: [],
    recipes: [
      recipe('R1', { cuisine: 'north_african', method: 'simmer', effort: 'easy' }),
      recipe('R2', {
        cuisine: 'british',
        method: 'slow_cook',
        effort: 'easy',
        near: { effort: ['medium'] },
      }),
      recipe('R9', { cuisine: 'italian', method: 'bake', effort: 'hard' }, 'heldout'),
    ],
  })
  const options = (request: ClefRequest, id: string) =>
    Object.keys((request.questions[id] as { criteria: Record<string, string> }).criteria)

  /** Clef's answers by recipe title: cuisine, method and effort at the given p. */
  function recipeClef(by: Record<string, Record<string, [string, number]>>) {
    const asked: ClefRequest[] = []
    const clef: ClefClient = {
      ask: (request) => {
        asked.push(request)
        const answers = by[request.state['title'] as string]
        if (!answers) return Promise.reject(new Error('not a dev recipe'))
        return Promise.resolve(
          Object.fromEntries(
            Object.entries(answers).map(([id, [choice, p]]) => [
              id,
              choiceAnswer(choice, options(request, id), p),
            ]),
          ),
        )
      },
    }
    return { clef, asked }
  }

  it("scores cuisine, method and effort on Clef's answer to each dev recipe's one request, with the answers at each dimension's gate", async () => {
    const { clef, asked } = recipeClef({
      'Recipe R1': {
        cuisine: ['middle_eastern', 0.95],
        method: ['simmer', 1],
        effort: ['easy', 1],
      },
      'Recipe R2': { cuisine: ['british', 0.5], method: ['slow_cook', 1], effort: ['medium', 1] },
    })
    const report = await runGolden(withRecipes, 'dev', testDeps({ clef }))

    expect(asked.map((r) => r.state['title'])).toEqual(['Recipe R1', 'Recipe R2'])
    // The spike's state, tag questions only.
    expect(asked[0]!.state).toEqual({
      title: 'Recipe R1',
      ingredients: ['400g chopped tomatoes', '2 eggs'],
      method: 'Simmer the tomatoes, then poach the eggs in them.',
    })
    // The Choices are scored here; the 37 value Nouls (meal, protein, carb,
    // equipment) are asked too, and the meal-type fallback Choice is asked unscored.
    const ids = Object.keys(asked[0]!.questions)
    expect(ids.filter((id) => !id.includes('__'))).toEqual([
      'cuisine',
      'method',
      'effort',
      'meal_fallback',
    ])
    expect(ids.filter((id) => id.includes('__'))).toHaveLength(37)
    expect(report.recipes).toBe(2)
    expect(report.runs).toEqual({ complete: 2, partial: 0 })
    const score = (field: string) => report.fields.find((f) => f.field === field)
    // R1's near miss (middle_eastern for north_african) is wrong; R2's british is right but below 0.8.
    expect(score('tag.cuisine')).toMatchObject({
      n: 2,
      correct: 1,
      wrong: 1,
      unknown: 0,
      bySource: { model: 2 },
      atGate: { n: 1, correct: 0 },
    })
    expect(score('tag.method')).toMatchObject({ n: 2, correct: 2, atGate: { n: 2, correct: 2 } })
    // Effort is never applied, but Clef's answer is still scored, at the 0.8 gate it was measured on.
    expect(score('tag.effort')).toMatchObject({ n: 2, correct: 1, atGate: { n: 2, correct: 1 } })
    expect(report.misses).toEqual([
      {
        id: 'R1',
        field: 'tag.cuisine',
        expected: 'north_african',
        got: 'middle_eastern',
        source: 'model',
      },
      { id: 'R2', field: 'tag.effort', expected: 'easy', got: 'medium', source: 'model' },
    ])
    expect(formatReport(report)).toContain('| tag.cuisine | 2 | 1 | 1 | 0 | 0.50 |')
  })

  it('leaves the tags unknown and the recipe run partial when Clef is down', async () => {
    const report = await runGolden(withRecipes, 'dev', testDeps())

    expect(report.runs).toEqual({ complete: 0, partial: 2 })
    for (const field of ['tag.cuisine', 'tag.method', 'tag.effort']) {
      expect(
        report.fields.find((f) => f.field === field),
        field,
      ).toMatchObject({ n: 2, unknown: 2 })
    }
  })

  it("scores each meal, protein, carb and equipment value on Clef's raw Noul answer, at the value's own gate", async () => {
    const labels = {
      cuisine: 'north_african',
      method: 'simmer',
      effort: 'easy',
      meal: ['dinner'],
      protein: ['egg'],
      carb: [],
      equipment: ['oven'],
      // Either answer is right for an optional value, as the spike graded it.
      optional: { carb: ['bread'] },
    }
    const valued = GoldenSet.parse({
      lines: [],
      recipes: [recipe('R1', labels), recipe('R9', { ...labels, meal: ['lunch'] }, 'heldout')],
    })
    // Clef says no to every value with p(yes) 0, except these; it leaves oven unanswered.
    const yes: Record<string, number> = {
      meal__dinner: 0.95,
      meal__lunch: 0.7,
      protein__egg: 0.2,
      carb__bread: 0.95,
    }
    const asked: ClefRequest[] = []
    const clef: ClefClient = {
      ask: (request) => {
        asked.push(request)
        const answers: Record<string, unknown> = {
          cuisine: choiceAnswer('north_african', options(request, 'cuisine')),
          method: choiceAnswer('simmer', options(request, 'method')),
          effort: choiceAnswer('easy', options(request, 'effort')),
        }
        for (const [id, question] of Object.entries(request.questions)) {
          if (question.type === 'noul' && id !== 'equipment__oven') {
            answers[id] = { noul: yes[id] ?? 0 }
          }
        }
        return Promise.resolve(answers)
      },
    }
    // Dinner's own gate is above its 0.9 confidence; every other value is at 0.8.
    const config = {
      ...defaultConfig,
      tagValueGates: {
        ...defaultConfig.tagValueGates,
        meal: { ...defaultConfig.tagValueGates['meal'], dinner: 0.95 },
      },
    }
    const report = await runGolden(valued, 'dev', testDeps({ clef, config }))

    expect(asked.map((r) => r.state['title'])).toEqual(['Recipe R1'])
    expect(
      report.fields.filter((f) => f.field.startsWith('tag.meal.')).map((f) => f.field),
    ).toEqual([
      'tag.meal.breakfast',
      'tag.meal.lunch',
      'tag.meal.dinner',
      'tag.meal.side',
      'tag.meal.dessert',
      'tag.meal.baking',
      'tag.meal.snack',
      'tag.meal.basics',
    ])
    const score = (field: string) => report.fields.find((f) => f.field === field)
    // A right no at confidence 1, counted at the 0.8 gate.
    expect(score('tag.meal.breakfast')).toMatchObject({
      n: 1,
      correct: 1,
      wrong: 0,
      unknown: 0,
      graded: true,
      bySource: { model: 1 },
      atGate: { n: 1, correct: 1 },
    })
    // A right yes at 0.9, below dinner's own 0.95 gate.
    expect(score('tag.meal.dinner')).toMatchObject({
      n: 1,
      correct: 1,
      atGate: { n: 0, correct: 0 },
    })
    expect(score('tag.meal.lunch')).toMatchObject({ n: 1, correct: 0, wrong: 1 })
    expect(score('tag.protein.egg')).toMatchObject({ n: 1, wrong: 1, atGate: { n: 0, correct: 0 } })
    expect(score('tag.carb.bread')).toMatchObject({
      n: 1,
      correct: 1,
      atGate: { n: 1, correct: 1 },
    })
    expect(score('tag.equipment.oven')).toMatchObject({ n: 1, unknown: 1, correct: 0, wrong: 0 })
    expect(score('tag.equipment.grill')).toMatchObject({ n: 1, correct: 1 })
    expect(report.misses).toEqual([
      { id: 'R1', field: 'tag.meal.lunch', expected: false, got: true, source: 'model' },
      { id: 'R1', field: 'tag.protein.egg', expected: true, got: false, source: 'model' },
    ])
    expect(formatReport(report)).toContain('| tag.meal.lunch | 1 | 0 | 1 | 0 | 0.00 |')
  })
})
