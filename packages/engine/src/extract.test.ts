import { describe, expect, it } from 'vitest'
import {
  defaultConfig,
  EngineOutput,
  run,
  type ClefClient,
  type ClefRequest,
  type EngineConfig,
} from './index.ts'
import { extractAnswers, sourceOf, testDeps, tagAnswers } from './testing.ts'

// Stage 4, Extract: quantity and unit by rule (docs/spec/engine-pipeline.md
// section 3). Clef is down here, so what is decided was decided by rule.
async function partOf(line: string) {
  const output = await run(sourceOf([line]), [], testDeps())
  expect(EngineOutput.parse(output)).toEqual(output)
  return output.lines[0]!.parts[0]!
}

describe('extract: quantity and unit by rule', () => {
  it('splits "200g" into a quantity and a unit, each with its original span', async () => {
    const part = await partOf('200g basmati rice')

    expect(part.quantity).toEqual({
      source: 'rule',
      value: { text: '200', span: [0, 3], min: 200, max: 200, alternative: null, arithmetic: null },
    })
    expect(part.unit).toEqual({
      source: 'rule',
      value: { id: 'g', text: 'g', span: [3, 4], modifier: null },
    })
  })

  it.each([
    ['an integer', '2 red onions, finely chopped', '2', 2, 2],
    ['a decimal', '1.5kg beef brisket', '1.5', 1.5, 1.5],
    ['a fraction', '3/4 cup granulated sugar', '3/4', 0.75, 0.75],
    ['a vulgar fraction', '½ tsp chilli flakes', '½', 0.5, 0.5],
    ['a mixed number', '1½ tsp ground cumin', '1½', 1.5, 1.5],
    ['a spaced mixed number', '1 1/2 cups milk', '1 1/2', 1.5, 1.5],
    ['a range with a dash', '2-3 fat garlic cloves, crushed', '2-3', 2, 3],
    ['a range of decimals', '1-1.5kg beef brisket', '1-1.5', 1, 1.5],
    ['a range with "to"', '1 to 2 tbsp honey', '1 to 2', 1, 2],
    ['a quantity word', 'A knob of butter', 'A', 1, 1],
    ['an amount after "of"', 'Juice of 1 lemon', '1', 1, 1],
  ])('reads %s as the quantity', async (_name, line, text, min, max) => {
    expect((await partOf(line)).quantity).toMatchObject({
      source: 'rule',
      value: { text, min, max },
    })
  })

  it.each([
    ['a mass unit', '200g basmati rice', 'g', 'g', null],
    ['a plural unit word', '2 cups all-purpose flour', 'cup', 'cups', null],
    ['a modified unit', '1 heaped tbsp tomato purée', 'tbsp', 'heaped tbsp', 'heaped'],
    ['a two-word unit', '4 fl oz double cream', 'fl_oz', 'fl oz', null],
    ['a unit after a size word', '1 large handful of rocket', 'handful', 'handful', null],
    ['a count-like unit', 'a pinch of saffron', 'pinch', 'pinch', null],
    ['an imprecise unit', 'a dash of Worcestershire sauce', 'dash', 'dash', null],
  ])('reads %s as the unit', async (_name, line, id, text, modifier) => {
    expect((await partOf(line)).unit).toMatchObject({
      source: 'rule',
      value: { id, text, modifier },
    })
  })

  it.each([
    ['no unit after the amount', '6 large free-range eggs'],
    ['a word the lexicon does not list', '2 bay leaves'],
    ['a unit word not right after the amount', '1 vegetable stock cube, crumbled into 500ml water'],
  ])('decides there is no unit for %s', async (_name, line) => {
    expect((await partOf(line)).unit).toEqual({ source: 'rule', value: null })
  })

  it('decides a line with no amount and no unit has neither', async () => {
    const part = await partOf('freshly ground black pepper')
    expect(part.quantity).toEqual({ source: 'rule', value: null })
    expect(part.unit).toEqual({ source: 'rule', value: null })
  })

  it('reads a unit starting the line before "of" as an implicit amount: no quantity', async () => {
    const part = await partOf('Dash of hot sauce')
    expect(part.quantity).toEqual({ source: 'rule', value: null })
    expect(part.unit).toMatchObject({ source: 'rule', value: { id: 'dash', text: 'Dash' } })
  })

  // The size is a proposal Clef's labels confirm, so these lines run with a Clef that agrees.
  it('keeps a count of packs as quantity and pack unit, with the pack size apart', async () => {
    const line = '2 x 400g cans chickpeas, drained and rinsed'
    const fields = { size: '400g', ingredient: 'chickpeas', prep: 'drained and rinsed' }
    // The comma and "and" are split points, so Clef is asked the structure too.
    const compound = {
      choice: 'single',
      probabilities: { single: 1, compound: 0, alternatives: 0 },
    }
    const answers = { kind: quantified, compound, ...extractAnswers(line, fields) }
    const { output, part } = await runWith(line, answers)
    expect(part.quantity).toMatchObject({ source: 'rule', value: { text: '2', min: 2 } })
    expect(part.unit).toEqual({
      source: 'rule',
      value: { id: 'can', text: 'cans', span: [9, 13], modifier: null },
    })
    expect(part.size).toMatchObject({
      source: 'model',
      value: {
        text: '400g',
        pack: { text: '400g', span: [4, 8], min: 400, max: 400, unit: 'g', unitSpan: [7, 8] },
      },
    })
    // Structure is review-first; nothing in Extract is flagged.
    expect(output.flags.map((f) => f.code)).toEqual(['review_first'])
  })

  it('reads a pack size with no count ("400g can") as no quantity, the pack unit and its size', async () => {
    const line = '400g can cherry tomatoes'
    const fields = { size: '400g', ingredient: 'cherry tomatoes' }
    const { part } = await runWith(line, { kind: quantified, ...extractAnswers(line, fields) })
    expect(part.quantity).toEqual({ source: 'rule', value: null })
    expect(part.unit).toMatchObject({ source: 'rule', value: { id: 'can', text: 'can' } })
    expect(part.size).toMatchObject({
      source: 'model',
      value: { pack: { text: '400g', min: 400, unit: 'g', unitSpan: [3, 4] } },
    })
  })

  it('reads a bracketed measure right after a pack unit ("1 tin (400g)") as the pack size', async () => {
    const line = '1 tin (400g) butter beans'
    const fields = { size: '400g', ingredient: 'butter beans' }
    const { output, part } = await runWith(line, {
      kind: quantified,
      ...extractAnswers(line, fields),
    })
    expect(output.flags).toEqual([])
    expect(part.quantity).toMatchObject({ source: 'rule', value: { text: '1', min: 1 } })
    expect(part.unit).toMatchObject({ source: 'rule', value: { id: 'tin', text: 'tin' } })
    expect(part.size).toMatchObject({
      source: 'model',
      value: {
        text: '400g',
        span: [7, 11],
        pack: { text: '400g', span: [7, 11], min: 400, max: 400, unit: 'g', unitSpan: [10, 11] },
      },
    })
  })

  it('keeps the second measure of a slashed conversion as an alternative', async () => {
    const part = await partOf('250g/9oz spaghetti')
    expect(part.quantity).toMatchObject({
      source: 'rule',
      value: {
        text: '250',
        min: 250,
        alternative: { text: '9oz', span: [5, 8], min: 9, max: 9, unit: 'oz', unitSpan: [6, 8] },
      },
    })
    expect(part.unit).toMatchObject({ value: { id: 'g' } })
  })

  it('spans the unit of a spaced slashed conversion on its own', async () => {
    const part = await partOf('250g / 9 oz spaghetti')
    expect(part.quantity).toMatchObject({
      value: {
        alternative: { text: '9 oz', span: [7, 11], min: 9, unit: 'oz', unitSpan: [9, 11] },
      },
    })
  })

  it('keeps the original spans when normalise changed the text', async () => {
    const part = await partOf('•  1&frac12; tsp ground cumin')
    expect(part.quantity).toMatchObject({ value: { text: '1&frac12;', span: [3, 12] } })
    expect(part.unit).toMatchObject({ value: { text: 'tsp', span: [13, 16] } })
  })

  it.each([
    ['a vague amount', 'a few sprigs of thyme'],
    ['a number the rules did not account for', '1 tbsp 2 tsp sugar'],
    ['a multiplier with no pack', '1 x 400g chopped tomatoes'],
    ['a unit word with no amount and no "of"', 'garlic cloves, crushed'],
  ])('leaves quantity and unit to Clef for %s', async (_name, line) => {
    const part = await partOf(line)
    expect(part.quantity).toEqual({ source: null, value: null })
    expect(part.unit).toEqual({ source: null, value: null })
  })
})

/** A fake Clef answering every line from one script, recording each request. */
function scriptedClef(answers: Record<string, unknown>) {
  const requests: ClefRequest[] = []
  const client: ClefClient = {
    ask: (request) => {
      if ('title' in request.state) return Promise.resolve(tagAnswers(request))
      requests.push(request)
      return Promise.resolve(answers)
    },
  }
  return { client, requests }
}

const LABELS = ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note', 'filler']

/** Clef's answer for one token: `p` on the label, the rest shared out. */
const label = (choice: string, p = 0.9) => ({
  choice,
  probabilities: Object.fromEntries(
    LABELS.map((l) => [l, l === choice ? p : (1 - p) / (LABELS.length - 1)]),
  ),
})

const quantified = {
  choice: 'quantified',
  probabilities: { quantified: 1, unquantified: 0, not_ingredient: 0 },
}

// "1 x 400g" with no pack word is a shape the rules leave to Clef.
const CLEF_LINE = '1 x 400g chopped tomatoes'
const tokenLabels = (overrides: Record<string, unknown> = {}) => ({
  kind: quantified,
  tok_0: label('quantity'),
  tok_1: label('filler'),
  tok_2: label('size'),
  tok_3: label('size'),
  tok_4: label('ingredient'),
  tok_5: label('ingredient'),
  // The span pick agrees with the ingredient labels.
  ingredient_span: { choice: 'chopped tomatoes', probabilities: { 'chopped tomatoes': 1 } },
  ...overrides,
})

function withExtract(extract: EngineConfig['questions']['extract']): EngineConfig {
  return { ...defaultConfig, questions: { ...defaultConfig.questions, extract } }
}

async function runWith(line: string, answers: Record<string, unknown>, config = defaultConfig) {
  const clef = scriptedClef(answers)
  // A UK site, so the unit system is the domain table's and Clef only sees Extract's questions.
  const source = sourceOf([line], { sourceDomain: 'bbcgoodfood.com' })
  const output = await run(source, [], testDeps({ clef: clef.client, config }))
  expect(EngineOutput.parse(output)).toEqual(output)
  return { output, part: output.lines[0]!.parts[0]!, requests: clef.requests }
}

describe('extract: two-measure arithmetic', () => {
  it.each([
    ['plus', '1 cup + 2 tbsp milk', '2 tbsp', 2, 'tbsp', [10, 14], 'milk'],
    ['minus', '2 cups minus 2 tablespoons flour', '2 tablespoons', 2, 'tbsp', [15, 26], 'flour'],
  ])(
    'keeps a %s expression of two measures and flags it',
    async (operator, line, text, min, unit, unitSpan, ingredient) => {
      const answers = { kind: quantified, ...extractAnswers(line, { ingredient }) }
      const { output, part } = await runWith(line, answers)

      expect(part.quantity).toMatchObject({
        source: 'rule',
        value: { arithmetic: { operator, second: { text, min, max: min, unit, unitSpan } } },
      })
      expect(part.unit).toMatchObject({ source: 'rule', value: { id: 'cup' } })
      expect(output.flags).toEqual([
        {
          target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'quantity' },
          code: 'arithmetic_quantity',
          severity: 'info',
          answer: part.quantity.value,
          alternatives: [],
          // The whole expression, from the first amount to the second unit.
          span: [0, unitSpan[1]],
          related: null,
        },
      ])
    },
  )
})

describe('extract: Clef token labels for lines the rules leave open', () => {
  it('asks one v2 Choice per word token, the token marked inside the line', async () => {
    const { requests } = await runWith(CLEF_LINE, tokenLabels())

    const questions = requests[0]!.questions
    expect(Object.keys(questions)).toEqual([
      'kind',
      'tok_0',
      'tok_1',
      'tok_2',
      'tok_3',
      'tok_4',
      'tok_5',
      'ingredient_span',
    ])
    expect(questions['tok_2']).toEqual({
      type: 'choice',
      instructions:
        'In the ingredient line "1 x «400»g chopped tomatoes", which part is the marked word «400»?',
      criteria: expect.objectContaining({
        quantity:
          "The main amount only: a number, fraction, range, or a word like 'a' in 'a dash'. Not a number inside a pack size, a conversion or a note.",
      }) as unknown,
    })
    const token = questions['tok_2']
    expect(Object.keys(token?.type === 'choice' ? token.criteria : {})).toEqual(LABELS)
  })

  it('applies labels at or above the 0.6 gate silently, with the lowest token confidence', async () => {
    const { output, part } = await runWith(
      CLEF_LINE,
      tokenLabels({ tok_4: label('ingredient', 0.7) }),
    )

    // Jev normalised over 7 labels: (0.7 - 1/7) / (1 - 1/7) = 0.65.
    expect(part.quantity).toEqual({
      source: 'model',
      value: { text: '1', span: [0, 1], min: 1, max: 1, alternative: null, arithmetic: null },
      answer: { text: '1', span: [0, 1], min: 1, max: 1, alternative: null, arithmetic: null },
      confidence: expect.closeTo(0.65, 5) as unknown,
      alternatives: [],
    })
    expect(part.unit).toMatchObject({ source: 'model', value: null })
    expect(output.flags).toEqual([])
  })

  it('applies labels below the gate and flags every Extract field low_confidence', async () => {
    const { output, part } = await runWith(CLEF_LINE, tokenLabels({ tok_3: label('size', 0.5) }))

    expect(part.quantity).toMatchObject({ source: 'model', value: { text: '1' } })
    expect(part.size).toMatchObject({
      source: 'model',
      value: { text: '400g', pack: { min: 400, unit: 'g' } },
    })
    expect(part.ingredient).toMatchObject({
      source: 'model',
      value: { text: 'chopped tomatoes', span: [9, 25] },
    })
    const target = (field: string) => ({ scope: 'line', lineIndex: 0, partIndex: 0, field })
    expect(output.flags.map((f) => [f.target, f.code, f.severity])).toEqual(
      ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note'].map((field) => [
        target(field),
        'low_confidence',
        'check',
      ]),
    )
  })

  it('runs review-first from configuration alone: every Clef extraction flagged', async () => {
    const config = withExtract({ mode: 'review-first', gate: 0.6 })
    const { output } = await runWith(
      CLEF_LINE,
      tokenLabels({ tok_0: label('quantity', 1) }),
      config,
    )

    expect(output.flags.map((f) => [f.target.scope === 'line' && f.target.field, f.code])).toEqual(
      ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note'].map((field) => [
        field,
        'review_first',
      ]),
    )
  })

  it('does not flag rule-read numbers under review-first, but flags the words Clef confirmed', async () => {
    const config = withExtract({ mode: 'review-first', gate: 0.6 })
    const line = '200g basmati rice'
    const answers = { kind: quantified, ...extractAnswers(line, { ingredient: 'basmati rice' }) }
    const { output, part } = await runWith(line, answers, config)

    expect(output.runStatus).toBe('complete')
    expect(part.quantity.source).toBe('rule')
    expect(output.flags.map((f) => [f.target.scope === 'line' && f.target.field, f.code])).toEqual(
      ['size', 'ingredient', 'prep', 'note'].map((field) => [field, 'review_first']),
    )
  })

  it('flags a quantity label that does not parse as a number, and leaves the value unknown', async () => {
    const { output, part } = await runWith(CLEF_LINE, tokenLabels({ tok_1: label('quantity') }))

    expect(part.quantity).toMatchObject({ source: 'model', value: null })
    expect(output.flags).toContainEqual({
      target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'quantity' },
      code: 'extract_disagreement',
      severity: 'check',
      answer: '1 x',
      alternatives: [],
      // The failed label has no words of its own to point at: the whole line.
      span: [0, 25],
      related: null,
    })
  })

  it('flags a unit label that is not in the unit lexicon', async () => {
    const { output, part } = await runWith(CLEF_LINE, tokenLabels({ tok_5: label('unit') }))

    expect(part.unit).toMatchObject({ source: 'model', value: null })
    expect(output.flags).toContainEqual(
      expect.objectContaining({ code: 'extract_disagreement', answer: 'tomatoes' }),
    )
  })

  it('reads a unit Clef labelled, from the unit lexicon', async () => {
    const { part } = await runWith(
      CLEF_LINE,
      tokenLabels({ tok_2: label('quantity'), tok_3: label('unit') }),
    )
    // "1" and "400" are not one run: only the first run of quantity tokens is the quantity.
    expect(part.quantity).toMatchObject({ value: { text: '1' } })
    expect(part.unit).toMatchObject({
      source: 'model',
      value: { id: 'g', text: 'g', span: [7, 8] },
    })
  })

  it('runs partial and keeps rule readings when Clef is down', async () => {
    const output = await run(sourceOf([CLEF_LINE, '200g basmati rice']), [], testDeps())

    expect(output.runStatus).toBe('partial')
    expect(output.lines[0]!.parts[0]!.quantity).toEqual({ source: null, value: null })
    expect(output.lines[1]!.parts[0]!.quantity.source).toBe('rule')
  })
})
