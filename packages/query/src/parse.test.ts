import { describe, expect, it } from 'vitest'
import { parse } from './index.ts'
import type { Node } from './index.ts'

const root = (text: string): Node | null => {
  const result = parse(text)
  expect(result.errors).toEqual([])
  return result.tree?.root ?? null
}

describe('parse: trees', () => {
  it('parses the empty text as every recipe', () => {
    expect(parse('')).toEqual({ tree: { v: 1, root: null }, errors: [] })
    expect(parse('   ').tree).toEqual({ v: 1, root: null })
  })

  it('parses the any-of list, time and negation example from the spec', () => {
    expect(root('cuisine:italian,thai -ing:dairy time:<30 lasagne')).toEqual({
      kind: 'and',
      children: [
        { kind: 'in', field: 'cuisine', values: ['italian', 'thai'] },
        { kind: 'not', child: { kind: 'in', field: 'ing', values: ['dairy'] } },
        { kind: 'cmp', field: 'time', op: '<', minutes: 30 },
        { kind: 'text', field: 'title', text: 'lasagne' },
      ],
    })
  })

  it('gives precedence not, then and, then or', () => {
    expect(root('(carb:pasta OR carb:noodles) -protein:pork')).toEqual({
      kind: 'and',
      children: [
        {
          kind: 'or',
          children: [
            { kind: 'in', field: 'carb', values: ['pasta'] },
            { kind: 'in', field: 'carb', values: ['noodles'] },
          ],
        },
        { kind: 'not', child: { kind: 'in', field: 'protein', values: ['pork'] } },
      ],
    })
    expect(root('meal:lunch carb:rice OR meal:dinner')).toEqual({
      kind: 'or',
      children: [
        {
          kind: 'and',
          children: [
            { kind: 'in', field: 'meal', values: ['lunch'] },
            { kind: 'in', field: 'carb', values: ['rice'] },
          ],
        },
        { kind: 'in', field: 'meal', values: ['dinner'] },
      ],
    })
  })

  it('treats lowercase or as a title word, and OR only in capitals', () => {
    expect(root('salt or pepper')).toEqual({
      kind: 'and',
      children: [
        { kind: 'text', field: 'title', text: 'salt' },
        { kind: 'text', field: 'title', text: 'or' },
        { kind: 'text', field: 'title', text: 'pepper' },
      ],
    })
  })

  it('negates groups and removes double negation', () => {
    expect(root('-(meal:lunch meal:dinner)')?.kind).toBe('not')
    expect(root('--meal:lunch')).toEqual({ kind: 'in', field: 'meal', values: ['lunch'] })
  })

  it('flattens nested ands and ors', () => {
    expect(root('a (b c) d')).toEqual({
      kind: 'and',
      children: ['a', 'b', 'c', 'd'].map((text) => ({ kind: 'text', field: 'title', text })),
    })
  })

  it('normalises value lists: sorted, de-duplicated, lowercased, labels to slugs', () => {
    expect(root('CUISINE:Thai,italian,THAI')).toEqual({
      kind: 'in',
      field: 'cuisine',
      values: ['italian', 'thai'],
    })
    expect(root('cuisine:"Middle Eastern"')).toEqual({
      kind: 'in',
      field: 'cuisine',
      values: ['middle_eastern'],
    })
    expect(root('cuisine:middle-eastern')).toEqual({
      kind: 'in',
      field: 'cuisine',
      values: ['middle_eastern'],
    })
  })

  it('parses time values and operators', () => {
    const minutes = (text: string) => root(text)
    expect(minutes('time:30')).toEqual({ kind: 'cmp', field: 'time', op: '<=', minutes: 30 })
    expect(minutes('time:>=1h')).toEqual({ kind: 'cmp', field: 'time', op: '>=', minutes: 60 })
    expect(minutes('time:<1h30')).toEqual({ kind: 'cmp', field: 'time', op: '<', minutes: 90 })
    expect(minutes('time:<=45m')).toEqual({ kind: 'cmp', field: 'time', op: '<=', minutes: 45 })
    expect(minutes('time:unknown')).toEqual({ kind: 'unknown', field: 'time' })
  })

  it('parses unknown for dimensions', () => {
    expect(root('cuisine:unknown')).toEqual({ kind: 'unknown', field: 'cuisine' })
  })

  it('parses personal-layer fields', () => {
    expect(root('is:favourite -cooked:<3w')).toEqual({
      kind: 'and',
      children: [
        { kind: 'in', field: 'is', values: ['favourite'] },
        { kind: 'not', child: { kind: 'cooked', op: '<', days: 21 } },
      ],
    })
    expect(root('cooked:>14d')).toEqual({ kind: 'cooked', op: '>', days: 14 })
    expect(root('cooked:never')).toEqual({ kind: 'never-cooked' })
  })

  it('parses quoted tag values and title phrases', () => {
    expect(root('tag:"from gran" pie')).toEqual({
      kind: 'and',
      children: [
        { kind: 'in', field: 'tag', values: ['from gran'] },
        { kind: 'text', field: 'title', text: 'pie' },
      ],
    })
    expect(root('"sticky toffee"')).toEqual({ kind: 'text', field: 'title', text: 'sticky toffee' })
    expect(root('title:Pie')).toEqual({ kind: 'text', field: 'title', text: 'pie' })
    expect(root('"say \\"hi\\""')).toEqual({ kind: 'text', field: 'title', text: 'say "hi"' })
  })

  it('treats a quoted OR as a word', () => {
    expect(root('"OR"')).toEqual({ kind: 'text', field: 'title', text: 'or' })
  })
})

describe('parse: errors carry spans', () => {
  const errors = (text: string) => {
    const result = parse(text)
    expect(result.tree).toBeNull()
    return result.errors
  }

  it('suggests a close value for a misspelt one, with the span of just that value', () => {
    expect(errors('cuisine:thai,itallian')).toEqual([
      {
        message: "unknown cuisine 'itallian', did you mean 'italian'?",
        start: 13,
        end: 21,
        suggestion: 'italian',
      },
    ])
  })

  it('rejects an unregistered field instead of searching the title', () => {
    expect(errors('cusine:italian')).toEqual([
      {
        message: "unknown field 'cusine', did you mean 'cuisine'?",
        start: 0,
        end: 6,
        suggestion: 'cuisine',
      },
    ])
    expect(errors('foo:bar')[0]).toMatchObject({ message: "unknown field 'foo'", start: 0, end: 3 })
  })

  it('has no suggestion when nothing is close', () => {
    expect(errors('cuisine:zzzzzz')[0]).toEqual({
      message: "unknown cuisine 'zzzzzz'",
      start: 8,
      end: 14,
    })
  })

  it('reports every bad value, not only the first', () => {
    expect(errors('cuisine:xx meal:yy').map((e) => [e.start, e.end])).toEqual([
      [8, 10],
      [16, 18],
    ])
  })

  it.each([
    ['cuisine:', 'expected a value after "cuisine:"', 0, 8],
    ['cuisine:italian,', 'expected a value after ","', 15, 16],
    ['cuisine:<30', "'cuisine' does not take an operator", 8, 9],
    ['time:<30,40', "'time' takes a single value", 6, 11],
    ['time:abc', "invalid time 'abc', try 30, 30m, 1h or 1h30", 5, 8],
    ['time:<unknown', "'unknown' cannot take an operator", 5, 6],
    ['cooked:14d', "cooked needs '<' or '>', for example cooked:<14d", 7, 10],
    ['cooked:<soon', "invalid duration 'soon', try 14d or 2w", 8, 12],
    ['cooked:never,x', "'cooked' takes a single value", 7, 14],
    ['cuisine:italian,unknown', "'unknown' cannot be combined with other values", 16, 23],
    ['is:soup', "unknown value 'soup' for is", 3, 7],
    ['title:a,b', "'title' takes a single value", 6, 9],
    ['tag:""', 'expected a non-empty value', 4, 6],
    ['(meal:lunch', "unclosed '('", 0, 1],
    ['meal:lunch)', "unexpected ')'", 10, 11],
    ['()', "expected a search term inside '()'", 0, 2],
    ['- meal:lunch', "expected a search term after '-'", 0, 1],
    ['OR meal:lunch', "expected a search term before 'OR'", 0, 2],
    ['meal:lunch OR', "expected a search term after 'OR'", 11, 13],
    ['"abc', 'unclosed quote', 0, 4],
    [':abc', 'expected a field name before the colon', 0, 1],
  ])('%s', (text, message, start, end) => {
    expect(errors(text)).toEqual([{ message, start, end }])
  })

  it('limits the text to 500 characters', () => {
    const text = 'a '.repeat(251)
    expect(parse(text).errors).toEqual([
      { message: 'query is too long (500 characters at most)', start: 500, end: 502 },
    ])
  })

  it('limits the query to 32 predicates, flagging the first one over', () => {
    const ok = Array.from({ length: 32 }, (_, i) => `w${i}`).join(' ')
    expect(parse(ok).errors).toEqual([])
    const result = parse(`${ok} extra`)
    expect(result.errors).toEqual([
      { message: 'too many filters (32 at most)', start: ok.length + 1, end: ok.length + 6 },
    ])
  })
})
