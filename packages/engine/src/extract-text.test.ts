import { describe, expect, it } from 'vitest'
import { EngineOutput, run, type ClefClient, type ClefRequest } from './index.ts'
import { sourceOf, testDeps } from './testing.ts'

// Stage 4, Extract: size, ingredient, prep, note and the optional mark by rule
// (docs/spec/engine-pipeline.md section 3). Clef is down here, so what is
// decided was decided by rule. Expected spans follow the golden labels.
async function partOf(line: string) {
  const output = await run(sourceOf([line]), [], testDeps())
  expect(EngineOutput.parse(output)).toEqual(output)
  return output.lines[0]!.parts[0]!
}

const textOf = (decided: { value: unknown }) =>
  decided.value !== null && typeof decided.value === 'object' && 'text' in decided.value
    ? decided.value.text
    : decided.value

describe('extract: words of the line by rule', () => {
  it('keeps each field with its original span', async () => {
    const line = '2 red onions, finely chopped'
    const part = await partOf(line)

    expect(part.ingredient).toEqual({
      source: 'rule',
      value: { text: 'red onions', span: [2, 12] },
    })
    expect(part.prep).toEqual({ source: 'rule', value: { text: 'finely chopped', span: [14, 28] } })
    expect(part.note).toEqual({ source: 'rule', value: null })
    expect(part.size).toEqual({ source: 'rule', value: null })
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
    ['a splash of water', null, 'water', null, null],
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
    const part = await partOf(line)

    expect(textOf(part.size)).toBe(size)
    expect(textOf(part.ingredient)).toBe(ingredient)
    expect(textOf(part.prep)).toBe(prep)
    expect(textOf(part.note)).toBe(note)
    for (const field of [part.size, part.ingredient, part.prep, part.note]) {
      expect(field.source).toBe('rule')
    }
  })

  it('keeps a stated pack size on the size field, with its measure', async () => {
    const part = await partOf('2 x 400g cans chickpeas')

    expect(part.size).toEqual({
      source: 'rule',
      value: {
        text: '400g',
        span: [4, 8],
        pack: { text: '400g', span: [4, 8], min: 400, max: 400, unit: 'g' },
      },
    })
    expect(part.unit.value).toMatchObject({ id: 'can', text: 'cans' })
  })

  it.each([
    ['a bracketed note', '1 tbsp capers (optional)'],
    ['a note after a comma', '2 tsp chilli flakes, optional'],
    ['a longer note', '1 tsp sugar, optional, to balance'],
  ])('marks a line optional from %s', async (_name, line) => {
    expect((await partOf(line)).optional).toEqual({ source: 'rule', value: true })
  })

  it('leaves the words to Clef when a clause has a shape the rules do not know', async () => {
    const requests: ClefRequest[] = []
    const clef: ClefClient = {
      ask: (request) => {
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
      },
    ])
  })
})
