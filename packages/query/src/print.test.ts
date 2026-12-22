import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  DIMENSIONS,
  MAX_DAYS,
  MAX_MINUTES,
  MAX_PREDICATES,
  MAX_TEXT_LENGTH,
  countPredicates,
  fields,
  normalise,
  parse,
  print,
} from './index.ts'
import type { Leaf, Node } from './index.ts'

const printed = (text: string): string => {
  const { tree, errors } = parse(text)
  expect(errors).toEqual([])
  return print(tree ?? { v: 1, root: null })
}

describe('print: canonical text', () => {
  it.each([
    ['', ''],
    [
      'cuisine:italian,thai -ing:dairy time:<30 lasagne',
      'cuisine:italian,thai -ing:dairy time:<30 lasagne',
    ],
    ['is:favourite -cooked:<3w', 'is:favourite -cooked:<3w'],
    ['(carb:pasta OR carb:noodles) -protein:pork', '(carb:pasta OR carb:noodles) -protein:pork'],
    ['cuisine:unknown', 'cuisine:unknown'],
    ['tag:"from gran" pie', 'tag:"from gran" pie'],
  ])('%s', (text, expected) => {
    expect(printed(text)).toBe(expected)
  })

  it('prints a bare time as an explicit operator', () => {
    expect(printed('time:30')).toBe('time:<=30')
    expect(printed('time:1h')).toBe('time:<=60')
  })

  it('prints cooked durations in weeks when they divide evenly', () => {
    expect(printed('cooked:<14d')).toBe('cooked:<2w')
    expect(printed('cooked:>10d')).toBe('cooked:>10d')
  })

  it('makes queries that mean the same thing print the same', () => {
    const canonical = 'cuisine:italian,thai -ing:dairy'
    expect(printed('CUISINE:Thai,italian,thai ---ing:Dairy')).toBe(canonical)
    expect(printed('(cuisine:thai,italian) (-ing:dairy)')).toBe(canonical)
  })

  it('brackets an or inside an and, and a group under a negation', () => {
    expect(printed('a (b OR c)')).toBe('a (b OR c)')
    expect(printed('-(a b)')).toBe('-(a b)')
    expect(printed('-(a OR b)')).toBe('-(a OR b)')
    expect(printed('a b OR c')).toBe('a b OR c')
  })

  it('quotes title words and values that would read as syntax', () => {
    const tree = (text: string): Node => ({ kind: 'text', field: 'title', text })
    const textOf = (text: string) => print({ v: 1, root: tree(text) })
    expect(textOf('pie')).toBe('pie')
    expect(textOf('sticky toffee')).toBe('"sticky toffee"')
    expect(textOf('-x')).toBe('"-x"')
    expect(textOf('a:b')).toBe('"a:b"')
    expect(textOf('say "hi"')).toBe('"say \\"hi\\""')
    expect(textOf('')).toBe('""')
  })
})

// Arbitrary normalised trees. Free text uses an alphabet full of syntax characters;
// a value is never blank, which the schema also requires.
const alphabet = [...'abz09 :,"()\\<>-']
const word = fc
  .array(fc.constantFrom(...alphabet), { maxLength: 8 })
  .map((chars) => chars.join(''))
  .filter((text) => text.trim() !== '')
const dimensionLeaf = fc.constantFrom(...DIMENSIONS).chain((field) =>
  fc.oneof(
    fc.constant<Leaf>({ kind: 'unknown', field }),
    fc
      .subarray(
        (fields[field].kind === 'dimension' ? fields[field].values : []).map((value) => value.slug),
        { minLength: 1 },
      )
      .map<Leaf>((values) => ({ kind: 'in', field, values })),
  ),
)
const leaf: fc.Arbitrary<Leaf> = fc.oneof(
  dimensionLeaf,
  fc
    .array(word, { minLength: 1, maxLength: 3 })
    .map<Leaf>((values) => ({ kind: 'in', field: 'tag', values })),
  fc
    .array(word, { minLength: 1, maxLength: 3 })
    .map<Leaf>((values) => ({ kind: 'in', field: 'ing', values })),
  fc.constant<Leaf>({ kind: 'in', field: 'is', values: ['favourite'] }),
  fc.constant<Leaf>({ kind: 'unknown', field: 'time' }),
  fc
    .tuple(fc.constantFrom('<', '<=', '>', '>=' as const), fc.integer({ min: 0, max: MAX_MINUTES }))
    .map<Leaf>(([op, minutes]) => ({ kind: 'cmp', field: 'time', op, minutes })),
  fc
    .tuple(fc.constantFrom('<', '>' as const), fc.integer({ min: 1, max: MAX_DAYS }))
    .map<Leaf>(([op, days]) => ({ kind: 'cooked', op, days })),
  fc.constant<Leaf>({ kind: 'never-cooked' }),
  word.map<Leaf>((text) => ({ kind: 'text', field: 'title', text })),
)
const tree = fc.letrec<{ node: Node }>((tie) => ({
  node: fc.oneof(
    { depthSize: 'small', maxDepth: 3 },
    leaf,
    fc.record({ kind: fc.constant('not' as const), child: tie('node') }),
    fc.record({
      kind: fc.constantFrom('and' as const, 'or' as const),
      children: fc.array(tie('node'), { minLength: 1, maxLength: 4 }),
    }),
  ),
})).node

const normalisedQueries = tree
  .map((root) => normalise({ v: 1, root }))
  .filter(
    (query) =>
      countPredicates(query.root) <= MAX_PREDICATES && print(query).length <= MAX_TEXT_LENGTH,
  )

describe('round trip', () => {
  it('parse(print(tree)) equals every normalised tree', async () => {
    await fc.assert(
      fc.property(normalisedQueries, (query) => {
        const result = parse(print(query))
        expect(result.errors).toEqual([])
        expect(result.tree).toEqual(query)
      }),
      { numRuns: 500 },
    )
  })

  it('print is a fixed point: print(parse(print(tree))) is print(tree)', async () => {
    await fc.assert(
      fc.property(normalisedQueries, (query) => {
        const text = print(query)
        const reparsed = parse(text).tree
        expect(reparsed && print(reparsed)).toBe(text)
      }),
      { numRuns: 300 },
    )
  })
})

// Token soup: field prefixes, operators, quotes, brackets, long digit runs, non-ASCII.
const piece = fc.oneof(
  fc.constantFrom(
    'time:',
    'cooked:',
    'cuisine:',
    'tag:',
    'ing:',
    'is:',
    '-',
    'OR',
    '(',
    ')',
    '"',
    ',',
    '<',
    '>',
    '<=',
    '>=',
    ' ',
    'h',
    'm',
    'd',
    'w',
    'unknown',
    'never',
    'italian',
    'favourite',
    'crème',
    '日本',
    '\\',
  ),
  fc.stringMatching(/^[0-9]{1,30}$/),
  fc.string({ maxLength: 4 }),
)
// A whole number clause with a digit run past the caps, so a missing cap fails the property.
const bigNumber = fc
  .tuple(
    fc.constantFrom('time:', 'time:<', 'cooked:<', 'cooked:>'),
    fc.stringMatching(/^[1-9][0-9]{6,30}$/),
    fc.constantFrom('', 'm', 'h', 'd', 'w'),
  )
  .map((parts) => parts.join(''))
const soup = fc
  .array(fc.oneof({ weight: 4, arbitrary: piece }, { weight: 1, arbitrary: bigNumber }), {
    maxLength: 12,
  })
  .map((pieces) => pieces.join(''))

describe('round trip from text', () => {
  it('whatever parses prints to text that parses back to the same tree', async () => {
    await fc.assert(
      fc.property(soup, (text) => {
        const { tree } = parse(text)
        if (tree === null) return
        const again = parse(print(tree))
        expect(again.errors).toEqual([])
        expect(again.tree).toEqual(tree)
      }),
      // Fixed seed and a modest count keep this fast and deterministic.
      { numRuns: 1500, seed: 20260101 },
    )
  })

  it.each([
    'time:9999999999999999999999',
    'cooked:<9999999999999999999999d',
    `time:${'9'.repeat(400)}`,
  ])('rejects the huge number in %s with a span', (text) => {
    const { tree, errors } = parse(text)
    expect(tree).toBeNull()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.end).toBeGreaterThan(errors[0]?.start ?? 0)
  })

  it('accepts the largest allowed time and cooked values', () => {
    expect(parse(`time:${MAX_MINUTES}`).errors).toEqual([])
    expect(parse(`cooked:<${MAX_DAYS}d`).errors).toEqual([])
    expect(parse(`time:${MAX_MINUTES + 1}`).errors).toHaveLength(1)
    expect(parse(`cooked:<${MAX_DAYS + 1}d`).errors).toHaveLength(1)
  })
})
