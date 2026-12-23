import { describe, expect, it } from 'vitest'
import { EngineOutput, run, type ClefClient, type ClefRequest } from './index.ts'
import { choiceAnswer, extractAnswers, sourceOf, testDeps, tagAnswers } from './testing.ts'

// Stage 4, Extract: size, ingredient, prep, note and the optional mark
// (docs/spec/engine-pipeline.md section 3). The rules propose the words of the
// line and Clef's token labels confirm them under the 0.6 gate. Expected spans
// follow the golden labels.

type Fields = Parameters<typeof extractAnswers>[1]
const WORD_FIELDS = ['size', 'ingredient', 'prep', 'note']

/**
 * Runs one line with a fake Clef whose token labels give `fields` at
 * probability `p`, every other question it is asked answered.
 */
async function runLabelled(line: string, fields: Fields = {}, p = 1) {
  const requests: ClefRequest[] = []
  const clef: ClefClient = {
    ask: (request) => {
      if ('title' in request.state) return Promise.resolve(tagAnswers(request))
      requests.push(request)
      return Promise.resolve({
        role: choiceAnswer('ingredient', ['header', 'ingredient', 'note']),
        compound: choiceAnswer('single', ['single', 'compound', 'alternatives']),
        kind: choiceAnswer('quantified', ['quantified', 'unquantified', 'not_ingredient']),
        ...extractAnswers(line, fields, p),
      })
    },
  }
  // A UK site, so the unit system is the domain table's.
  const source = sourceOf([line], { sourceDomain: 'bbcgoodfood.com' })
  const output = await run(source, [], testDeps({ clef }))
  expect(EngineOutput.parse(output)).toEqual(output)
  const fieldOf = (f: (typeof output.flags)[number]) =>
    f.target.scope === 'line' ? f.target.field : null
  const extractFlags = output.flags.filter((f) => WORD_FIELDS.includes(fieldOf(f) ?? ''))
  return { output, part: output.lines[0]!.parts[0]!, requests, extractFlags }
}

/** The line's part when Clef's labels agree with the expected `fields`. */
async function partOf(line: string, fields: Fields = {}) {
  const { part, extractFlags } = await runLabelled(line, fields)
  expect(extractFlags).toEqual([])
  return part
}

const textOf = (decided: { value: unknown }) =>
  decided.value !== null && typeof decided.value === 'object' && 'text' in decided.value
    ? decided.value.text
    : decided.value

describe('extract: words of the line by rule', () => {
  it('keeps each field with its original span', async () => {
    const line = '2 red onions, finely chopped'
    const part = await partOf(line, { ingredient: 'red onions', prep: 'finely chopped' })

    expect(part.ingredient).toMatchObject({ value: { text: 'red onions', span: [2, 12] } })
    expect(part.prep).toMatchObject({ value: { text: 'finely chopped', span: [14, 28] } })
    expect(part.note).toMatchObject({ value: null })
    expect(part.size).toMatchObject({ value: null })
    expect(part.optional).toEqual({ source: 'rule', value: false })
  })

  it.each([
    ['200g basmati rice', null, 'basmati rice', null, null],
    ['1 x 400g tin chopped tomatoes, drained', '400g', 'chopped tomatoes', 'drained', null],
    [
      '1 large onion, finely chopped (about 200g)',
      'large',
      'onion',
      'finely chopped',
      '(about 200g)',
    ],
    ['salt, to taste', null, 'salt', null, 'to taste'],
    ['a splash of milk', null, 'milk', null, null],
    ['1½ tsp ground cumin', null, 'ground cumin', null, null],
    ['2-3 fat garlic cloves, crushed', 'fat', 'garlic cloves', 'crushed', null],
    [
      '100g plain flour, plus extra for dusting',
      null,
      'plain flour',
      null,
      'plus extra for dusting',
    ],
    ['1 cup (240ml) whole milk', null, 'whole milk', null, '(240ml)'],
    ['Olive oil, for frying', null, 'Olive oil', null, 'for frying'],
    ['1 x 25g pack coriander, leaves picked', '25g', 'coriander', 'leaves picked', null],
    ['250g/9oz spaghetti', null, 'spaghetti', null, null],
    [
      '1kg floury potatoes, such as Maris Piper, peeled and cut into chunks',
      null,
      'floury potatoes',
      'peeled and cut into chunks',
      'such as Maris Piper',
    ],
    [
      '2 x 400g cans chickpeas, drained and rinsed',
      '400g',
      'chickpeas',
      'drained and rinsed',
      null,
    ],
    ['Juice of 1 lemon', null, 'lemon', 'Juice of', null],
    ['zest and juice of 1 unwaxed lemon', null, 'unwaxed lemon', 'zest and juice of', null],
    ['6 large free-range eggs', 'large', 'free-range eggs', null, null],
    [
      '1 cup (2 sticks) unsalted butter, softened',
      null,
      'unsalted butter',
      'softened',
      '(2 sticks)',
    ],
    [
      '1 vegetable stock cube, crumbled into 500ml boiling water',
      null,
      'vegetable stock cube',
      'crumbled',
      'into 500ml boiling water',
    ],
    ['freshly ground black pepper', null, 'black pepper', 'freshly ground', null],
    ['400g can black beans', '400g', 'black beans', null, null],
    // A bracketed pack size is the size, not a note.
    ['1 tin (400g) butter beans', '400g', 'butter beans', null, null],
  ])('reads "%s"', async (line, size, ingredient, prep, note) => {
    const part = await partOf(line, { size, ingredient, prep, note })

    expect(textOf(part.size)).toBe(size)
    expect(textOf(part.ingredient)).toBe(ingredient)
    expect(textOf(part.prep)).toBe(prep)
    expect(textOf(part.note)).toBe(note)
  })

  it('keeps a stated pack size on the size field, with its measure', async () => {
    const part = await partOf('2 x 400g cans chickpeas', { size: '400g', ingredient: 'chickpeas' })

    expect(part.size).toMatchObject({
      value: {
        text: '400g',
        span: [4, 8],
        pack: { text: '400g', span: [4, 8], min: 400, max: 400, unit: 'g', unitSpan: [7, 8] },
      },
    })
    expect(part.unit.value).toMatchObject({ id: 'can', text: 'cans' })
  })

  it.each([
    ['a bracketed note', '1 tbsp capers (optional)'],
    ['a note after a comma', '2 tsp chilli flakes, optional'],
    ['a longer note', '1 tsp sugar, optional, to balance'],
  ])('marks a line optional from %s', async (_name, line) => {
    const { part } = await runLabelled(line)
    expect(part.optional).toEqual({ source: 'rule', value: true })
  })

  it('leaves the words to Clef when a clause has a shape the rules do not know', async () => {
    const requests: ClefRequest[] = []
    const clef: ClefClient = {
      ask: (request) => {
        if ('title' in request.state) return Promise.resolve(tagAnswers(request))
        requests.push(request)
        return Promise.reject(new Error('down'))
      },
    }
    const output = await run(
      sourceOf(['200g basmati rice, which keeps well']),
      [],
      testDeps({ clef }),
    )

    expect(Object.keys(requests[0]!.questions).some((id) => id.startsWith('tok_'))).toBe(true)
    // Quantity and unit stay the rules' reading; the words are unknown while Clef is down.
    const part = output.lines[0]!.parts[0]!
    expect(part.quantity.source).toBe('rule')
    expect(part.prep).toEqual({ source: null, value: null })
    expect(part.ingredient).toEqual({ source: null, value: null })
  })
})

describe("extract: Clef's token labels confirm the rules' words", () => {
  const LINE = '2 red onions, finely chopped'
  const AGREED = { ingredient: 'red onions', prep: 'finely chopped' }
  const target = (field: string) => ({ scope: 'line', lineIndex: 0, partIndex: 0, field })

  it('sends a line the rules read whole for token labels and the span pick', async () => {
    const { requests } = await runLabelled(LINE, AGREED)

    expect(Object.keys(requests[0]!.questions)).toEqual(
      expect.arrayContaining(['tok_0', 'tok_1', 'tok_2', 'tok_4', 'tok_5', 'ingredient_span']),
    )
  })

  it('applies the words silently when the labels agree at or above the 0.6 gate', async () => {
    // Jev normalised over 7 labels: (0.7 - 1/7) / (1 - 1/7) = 0.65.
    const { part, extractFlags } = await runLabelled(LINE, AGREED, 0.7)

    expect(part.ingredient).toEqual({
      source: 'model',
      value: { text: 'red onions', span: [2, 12] },
      answer: { text: 'red onions', span: [2, 12] },
      confidence: expect.closeTo(0.65, 5) as unknown,
      alternatives: [],
    })
    expect(extractFlags).toEqual([])
    // The numbers stay the rules'.
    expect(part.quantity.source).toBe('rule')
  })

  it('applies the words and flags each low_confidence when the labels agree below the gate', async () => {
    const { part, extractFlags } = await runLabelled(LINE, AGREED, 0.6)

    expect(part.prep).toMatchObject({ source: 'model', value: { text: 'finely chopped' } })
    expect(extractFlags.map((f) => [f.target, f.code, f.severity])).toEqual(
      WORD_FIELDS.map((field) => [target(field), 'low_confidence', 'check']),
    )
  })

  it("keeps the rules' word and flags extract_disagreement, with Clef's reading, when a label disagrees", async () => {
    const { part, extractFlags } = await runLabelled(LINE, {
      ingredient: 'onions',
      prep: 'finely chopped',
    })

    expect(part.ingredient).toMatchObject({
      source: 'model',
      value: { text: 'red onions', span: [2, 12] },
      answer: { text: 'onions', span: [6, 12] },
    })
    expect(extractFlags).toEqual([
      {
        target: target('ingredient'),
        code: 'extract_disagreement',
        severity: 'check',
        answer: { text: 'onions', span: [6, 12] },
        alternatives: [],
        // The words the rules read, which Clef's reading falls inside.
        span: [2, 12],
        related: null,
      },
    ])
  })

  it("leaves the words unknown, and the numbers and optional mark the rules', while Clef is down", async () => {
    const output = await run(sourceOf(['1 tbsp capers (optional)']), [], testDeps())

    expect(output.runStatus).toBe('partial')
    const part = output.lines[0]!.parts[0]!
    expect(part.quantity.source).toBe('rule')
    expect(part.unit.source).toBe('rule')
    expect(part.optional).toEqual({ source: 'rule', value: true })
    for (const field of [part.size, part.ingredient, part.prep, part.note]) {
      expect(field).toEqual({ source: null, value: null })
    }
  })
})

describe('extract: the ingredient span pick cross-checks Clef token labels', () => {
  const LABELS = ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note', 'filler']
  const label = (choice: string) => ({
    choice,
    probabilities: Object.fromEntries(LABELS.map((l) => [l, l === choice ? 0.9 : 0.1 / 6])),
  })
  const span = (choice: string) => ({ choice, probabilities: { [choice]: 0.9, none: 0.1 } })

  // "1 x 400g" with no pack word is a shape the rules leave to Clef.
  async function runWithSpan(pick: string) {
    const requests: ClefRequest[] = []
    const clef: ClefClient = {
      ask: (request) => {
        if ('title' in request.state) return Promise.resolve(tagAnswers(request))
        requests.push(request)
        return Promise.resolve({
          kind: {
            choice: 'quantified',
            probabilities: { quantified: 1, unquantified: 0, not_ingredient: 0 },
          },
          tok_0: label('quantity'),
          tok_1: label('filler'),
          tok_2: label('size'),
          tok_3: label('size'),
          tok_4: label('ingredient'),
          tok_5: label('ingredient'),
          ingredient_span: span(pick),
        })
      },
    }
    const source = sourceOf(['1 x 400g chopped tomatoes'], { sourceDomain: 'bbcgoodfood.com' })
    const output = await run(source, [], testDeps({ clef }))
    expect(EngineOutput.parse(output)).toEqual(output)
    return { output, requests }
  }

  it("asks the spike's span question: every run of word tokens, verbatim, and none", async () => {
    const { requests } = await runWithSpan('chopped tomatoes')

    const question = requests[0]!.questions.ingredient_span
    expect(question).toMatchObject({
      type: 'choice',
      instructions:
        "Which span of `line` is the shopping name of the ingredient, without amount, unit, pack size, preparation or notes? Keep words that pick out the product, as in 'smoked paprika', 'frozen spinach' or 'caster sugar'.",
    })
    const criteria = question?.type === 'choice' ? question.criteria : {}
    expect(Object.keys(criteria)).toContain('chopped tomatoes')
    expect(Object.keys(criteria)).toContain('1 x 400g chopped tomatoes')
    expect(Object.keys(criteria).at(-1)).toBe('none')
    expect(criteria.none).toBe('The line names no ingredient.')
    expect(criteria['chopped tomatoes']).toBeNull()
  })

  it('raises no flag when the pick agrees with the labels', async () => {
    const { output } = await runWithSpan('chopped tomatoes')
    expect(output.flags.filter((f) => f.code === 'extract_disagreement')).toEqual([])
  })

  it('flags the ingredient when the pick disagrees with the labels', async () => {
    const { output } = await runWithSpan('tomatoes')
    expect(output.flags.filter((f) => f.code === 'extract_disagreement')).toEqual([
      {
        target: { scope: 'line', lineIndex: 0, partIndex: 0, field: 'ingredient' },
        code: 'extract_disagreement',
        severity: 'check',
        answer: 'tomatoes',
        alternatives: [{ value: 'none', probability: 0.1 }],
        // The ingredient as Clef's token labels read it.
        span: [9, 25],
        related: null,
      },
    ])
  })
})
