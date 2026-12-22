import { describe, expect, it } from 'vitest'
import {
  MAX_DAYS,
  MAX_DEPTH,
  MAX_MINUTES,
  MAX_PREDICATES,
  fieldNames,
  fieldOf,
  fields,
  parse,
  querySchema,
} from './index.ts'

describe('querySchema (the tRPC boundary)', () => {
  it('accepts what parse produces', () => {
    const { tree } = parse(
      '(cuisine:italian OR carb:pasta) -ing:dairy time:<30 cooked:never tag:"from gran" pie',
    )
    expect(querySchema.safeParse(tree).success).toBe(true)
    expect(querySchema.safeParse({ v: 1, root: null }).success).toBe(true)
  })

  it.each([
    ['another version', { v: 2, root: null }],
    [
      'an and with one child',
      { v: 1, root: { kind: 'and', children: [{ kind: 'never-cooked' }] } },
    ],
    ['an unregistered field', { v: 1, root: { kind: 'in', field: 'foo', values: ['x'] } }],
    ['an unknown slug', { v: 1, root: { kind: 'in', field: 'cuisine', values: ['itallian'] } }],
    ['an empty value list', { v: 1, root: { kind: 'in', field: 'tag', values: [] } }],
    ['a blank text', { v: 1, root: { kind: 'text', field: 'title', text: ' ' } }],
    [
      'minutes beyond the cap',
      { v: 1, root: { kind: 'cmp', field: 'time', op: '<', minutes: 1e22 } },
    ],
    ['days beyond the cap', { v: 1, root: { kind: 'cooked', op: '<', days: MAX_DAYS + 1 } }],
    ['a bad operator', { v: 1, root: { kind: 'cmp', field: 'time', op: '=', minutes: 3 } }],
  ])('rejects %s', (_name, value) => {
    expect(querySchema.safeParse(value).success).toBe(false)
  })
})

describe('querySchema limits', () => {
  const leaves = (count: number) => ({
    v: 1,
    root: {
      kind: 'and',
      children: Array.from({ length: count }, (_, i) => ({
        kind: 'text',
        field: 'title',
        text: `w${i}`,
      })),
    },
  })

  it('accepts the largest allowed values and predicate count', () => {
    expect(querySchema.safeParse(leaves(MAX_PREDICATES)).success).toBe(true)
    const edge = { kind: 'cmp', field: 'time', op: '<', minutes: MAX_MINUTES }
    expect(querySchema.safeParse({ v: 1, root: edge }).success).toBe(true)
  })

  it('rejects a tree with more predicates than the limit', () => {
    expect(querySchema.safeParse(leaves(MAX_PREDICATES + 1)).success).toBe(false)
  })

  it('counts predicates across nested groups', () => {
    const half = leaves(MAX_PREDICATES / 2 + 1).root
    expect(
      querySchema.safeParse({ v: 1, root: { kind: 'or', children: [half, half] } }).success,
    ).toBe(false)
  })

  it('rejects a tree nested deeper than the depth bound', () => {
    let root: unknown = { kind: 'never-cooked' }
    for (let i = 0; i < MAX_DEPTH + 1; i += 1) root = { kind: 'not', child: root }
    expect(querySchema.safeParse({ v: 1, root }).success).toBe(false)
  })
})

describe('field registry', () => {
  it('registers the eight dimensions, tag, ing, is, time, cooked and title', () => {
    expect([...fieldNames].sort()).toEqual(
      [
        'carb',
        'cooked',
        'cuisine',
        'diet',
        'effort',
        'equipment',
        'ing',
        'is',
        'meal',
        'method',
        'protein',
        'tag',
        'time',
        'title',
      ].sort(),
    )
  })

  it('finds the owning field for every kind of leaf, for the compiler to dispatch on', () => {
    expect(fieldOf({ kind: 'in', field: 'cuisine', values: ['thai'] }).name).toBe('cuisine')
    expect(fieldOf({ kind: 'unknown', field: 'time' }).name).toBe('time')
    expect(fieldOf({ kind: 'unknown', field: 'diet' }).name).toBe('diet')
    expect(fieldOf({ kind: 'cmp', field: 'time', op: '<', minutes: 1 }).name).toBe('time')
    expect(fieldOf({ kind: 'cooked', op: '<', days: 1 }).name).toBe('cooked')
    expect(fieldOf({ kind: 'never-cooked' }).name).toBe('cooked')
    expect(fieldOf({ kind: 'text', field: 'title', text: 'x' }).name).toBe('title')
  })

  it('exposes dimension values and cardinality', () => {
    const cuisine = fields.cuisine
    expect(cuisine.kind === 'dimension' && cuisine.cardinality).toBe('single')
    expect(cuisine.kind === 'dimension' && cuisine.values.map((v) => v.slug)).toContain(
      'middle_eastern',
    )
    const protein = fields.protein
    expect(protein.kind === 'dimension' && protein.cardinality).toBe('multi')
  })

  it('orders the filter sheet rows as the search spec does', () => {
    const rows = Object.values(fields)
      .filter((field) => field.ui.row !== null)
      .sort((a, b) => (a.ui.row ?? 0) - (b.ui.row ?? 0))
      .map((field) => field.name)
    expect(rows.slice(0, 2).sort()).toEqual(['cooked', 'is'])
    expect(rows.slice(2)).toEqual([
      'meal',
      'time',
      'protein',
      'carb',
      'cuisine',
      'diet',
      'ing',
      'effort',
      'method',
      'equipment',
      'tag',
    ])
  })
})
