import { PgDialect } from 'drizzle-orm/pg-core'
import type { SQL } from 'drizzle-orm'
import { describe, expect, test } from 'vitest'
import { parse } from '@finders-eaters/query'
import type { Query } from '@finders-eaters/query'
import { compile } from './compile.ts'
import { PENDING_FIELDS } from './rules.ts'

const HOUSEHOLD = '11111111-1111-4111-8111-111111111111'
const dialect = new PgDialect()
const render = (query: SQL): { text: string; params: unknown[] } => {
  const { sql, params } = dialect.sqlToQuery(query)
  return { text: sql, params }
}

function tree(text: string): Query {
  const result = parse(text)
  if (result.tree === null) throw new Error(`parse failed: ${JSON.stringify(result.errors)}`)
  return result.tree
}

const resolved = { ingredients: new Map([['dairy', '22222222-2222-4222-8222-222222222222']]) }
const compileText = (text: string) => render(compile(tree(text), HOUSEHOLD, resolved))

describe('compile scope', () => {
  test.each([
    '',
    'cuisine:italian',
    '-cuisine:italian',
    'cuisine:italian OR time:<30',
    'is:favourite',
  ])('filters by household and excludes soft-deleted recipes: %j', (text) => {
    const { text: sqlText, params } = compileText(text)
    expect(sqlText).toContain('"recipe"."household_id" = $1')
    expect(params[0]).toBe(HOUSEHOLD)
    expect(sqlText).toContain('"recipe"."deleted_at" is null')
  })

  test('scope is ANDed outside an OR so the tree cannot widen it', () => {
    const { text } = compileText('cuisine:italian OR cuisine:thai')
    const where = text.slice(text.indexOf('where'))
    expect(
      where.startsWith(
        'where "recipe"."household_id" = $1 and "recipe"."deleted_at" is null and (',
      ),
    ).toBe(true)
  })
})

describe('compile parameters', () => {
  test('every value is a bound parameter, never part of the SQL text', () => {
    const { text, params } = compileText('cuisine:italian,thai time:<30 ing:dairy lasagne')
    for (const value of ['italian', 'thai', '30', 'lasagne', '22222222']) {
      expect(text).not.toContain(value)
    }
    expect(params).toEqual(
      expect.arrayContaining([
        HOUSEHOLD,
        'italian',
        'thai',
        30,
        '22222222-2222-4222-8222-222222222222',
      ]),
    )
    expect(params.some((p) => typeof p === 'string' && p.includes('lasagne'))).toBe(true)
  })

  test('hostile values stay parameters and never reach the SQL text', () => {
    const hostile = `x'); DROP TABLE recipe; --`
    const id = '22222222-2222-4222-8222-222222222222'
    const bound: [Query, unknown][] = [
      [{ v: 1, root: { kind: 'text', field: 'title', text: hostile } }, `%${hostile}%`],
      [{ v: 1, root: { kind: 'in', field: 'cuisine', values: [hostile] } }, hostile],
      [{ v: 1, root: { kind: 'in', field: 'ing', values: [hostile] } }, id],
    ]
    for (const [query, param] of bound) {
      const { text, params } = render(
        compile(query, HOUSEHOLD, { ingredients: new Map([[hostile, id]]) }),
      )
      expect(text).not.toContain('DROP')
      expect(text).not.toContain('--')
      expect(params).toContain(param)
    }
    // tag: its data arrives later, so the value is not read at all, and still not interpolated
    const tag = render(
      compile({ v: 1, root: { kind: 'in', field: 'tag', values: [hostile] } }, HOUSEHOLD, resolved),
    )
    expect(tag.text).not.toContain('DROP')
  })

  test('LIKE wildcards in a title are escaped', () => {
    const { params } = render(
      compile(
        { v: 1, root: { kind: 'text', field: 'title', text: '100%_x\\' } },
        HOUSEHOLD,
        resolved,
      ),
    )
    expect(params).toContain('%100\\%\\_x\\\\%')
  })

  test('an ingredient slug that was not resolved is a programming error', () => {
    expect(() => compile(tree('ing:nope'), HOUSEHOLD, resolved)).toThrow(/nope/)
  })
})

describe('compile semantics', () => {
  test('every predicate is wrapped so NULL reads as false before negation', () => {
    const { text } = compileText('-time:<30')
    expect(text).toContain('not coalesce(')
  })

  test('fields whose data arrives later are registered and documented as pending', () => {
    expect([...PENDING_FIELDS].sort()).toEqual(['cooked', 'is', 'tag'])
  })
})
