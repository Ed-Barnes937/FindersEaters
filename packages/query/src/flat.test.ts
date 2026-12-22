import { describe, expect, it } from 'vitest'
import { chipLabel, fromFlatForm, parse, print, toFlatForm } from './index.ts'
import type { FlatForm, Leaf, Query } from './index.ts'

const query = (text: string): Query => {
  const { tree, errors } = parse(text)
  expect(errors).toEqual([])
  if (!tree) throw new Error('no tree')
  return tree
}

describe('toFlatForm', () => {
  it('reads an and of possibly negated predicates', () => {
    expect(toFlatForm(query('cuisine:italian,thai -ing:dairy time:<30 lasagne'))).toEqual({
      terms: [
        { negated: false, leaf: { kind: 'in', field: 'cuisine', values: ['italian', 'thai'] } },
        { negated: true, leaf: { kind: 'in', field: 'ing', values: ['dairy'] } },
        { negated: false, leaf: { kind: 'cmp', field: 'time', op: '<', minutes: 30 } },
        { negated: false, leaf: { kind: 'text', field: 'title', text: 'lasagne' } },
      ],
    })
  })

  it('reads the empty query and a single predicate', () => {
    expect(toFlatForm(query(''))).toEqual({ terms: [] })
    expect(toFlatForm(query('is:favourite'))?.terms).toHaveLength(1)
    expect(toFlatForm(query('-is:favourite'))?.terms[0]?.negated).toBe(true)
  })

  it.each([
    'meal:lunch OR meal:dinner',
    '(meal:lunch OR meal:dinner) is:favourite',
    '-(meal:lunch is:favourite)',
  ])('is null for %s, which the sheet shows as read-only text', (text) => {
    expect(toFlatForm(query(text))).toBeNull()
  })
})

describe('fromFlatForm', () => {
  it('builds the tree the text form would, so URL text round-trips', () => {
    const flat: FlatForm = {
      terms: [
        { negated: true, leaf: { kind: 'in', field: 'protein', values: ['pork'] } },
        { negated: false, leaf: { kind: 'cmp', field: 'time', op: '<=', minutes: 30 } },
      ],
    }
    const tree = fromFlatForm(flat)
    expect(print(tree)).toBe('-protein:pork time:<=30')
    expect(parse(print(tree)).tree).toEqual(tree)
  })

  it('normalises: sorts and de-duplicates values, and yields a null root for no terms', () => {
    expect(
      fromFlatForm({
        terms: [
          {
            negated: false,
            leaf: { kind: 'in', field: 'meal', values: ['lunch', 'dinner', 'lunch'] },
          },
        ],
      }),
    ).toEqual({ v: 1, root: { kind: 'in', field: 'meal', values: ['dinner', 'lunch'] } })
    expect(fromFlatForm({ terms: [] })).toEqual({ v: 1, root: null })
  })

  it.each([
    'cuisine:italian,thai -ing:dairy time:<30 lasagne',
    'is:favourite -cooked:<2w',
    '-protein:pork,beef meal:dinner',
    'cuisine:unknown',
  ])('inverts toFlatForm for %s', (text) => {
    const tree = query(text)
    const flat = toFlatForm(tree)
    expect(flat && fromFlatForm(flat)).toEqual(tree)
  })
})

describe('chipLabel', () => {
  const label = (text: string) => {
    const flat = toFlatForm(query(text))
    return flat?.terms.map(chipLabel)
  }

  it('uses the wording of the search and library spec', () => {
    expect(label('cuisine:italian,thai')).toEqual(['Italian or Thai'])
    expect(label('-protein:pork')).toEqual(['Not pork'])
    expect(label('time:<30')).toEqual(['Under 30 min'])
    expect(label('ing:fennel')).toEqual(['With fennel'])
    expect(label('-ing:dairy')).toEqual(['Without dairy'])
    expect(label('is:favourite')).toEqual(['Favourites'])
    expect(label('-cooked:<2w')).toEqual(['Not cooked in 2 weeks'])
    expect(label('lasagne')).toEqual(['Title: lasagne'])
  })

  it('labels the rest in the same plain style', () => {
    expect(label('ing:sweet-potatoes')).toEqual(['With sweet potatoes'])
    expect(label('-cuisine:middle_eastern')).toEqual(['Not Middle Eastern'])
    expect(label('time:<=1h')).toEqual(['Up to 1 hour'])
    expect(label('cuisine:unknown')).toEqual(['Cuisine not set'])
    expect(label('-cuisine:unknown')).toEqual(['Cuisine set'])
    expect(label('time:unknown')).toEqual(['Time not set'])
    expect(label('tag:"from gran"')).toEqual(['Tagged from gran'])
  })
})

describe('fromFlatForm validation', () => {
  const term = (leaf: Leaf): FlatForm => ({ terms: [{ negated: false, leaf }] })

  it('rejects a dimension value that is not in the taxonomy', () => {
    expect(() => fromFlatForm(term({ kind: 'in', field: 'cuisine', values: ['foo'] }))).toThrow()
  })

  it('rejects an empty value list', () => {
    expect(() => fromFlatForm(term({ kind: 'in', field: 'tag', values: [] }))).toThrow()
  })

  it('still builds the tree the text form would from valid leaves', () => {
    const leaf: Leaf = { kind: 'in', field: 'cuisine', values: ['italian'] }
    expect(fromFlatForm(term(leaf))).toEqual(query('cuisine:italian'))
  })
})
