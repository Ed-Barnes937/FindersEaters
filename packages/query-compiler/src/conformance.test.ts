// The conformance suite: each case runs through the in-memory reference and through the
// compiled SQL on Postgres, and both must equal the expected set written here by hand
// from docs/spec/query-model.md. Cases cover unknown, negation, hierarchy and NULL for
// every registered field.
import {
  and,
  ancestor,
  eq,
  ingredient,
  ingredientEdge,
  ingredientSlugAlias,
  newId,
  recipe,
  recipeLine,
  recipeTag,
} from '@finders-eaters/db'
import type { Db } from '@finders-eaters/db'
import { addUser, createHousehold, createRecipe, dbTest } from '@finders-eaters/db/testing'
import { fieldNames, fieldOf, isLeaf, parse } from '@finders-eaters/query'
import type { Node, Query } from '@finders-eaters/query'
import { describe, expect, test } from 'vitest'
import { execute } from './execute.ts'
import { matches } from './reference.ts'
import type { FixtureRecipe, Hierarchy } from './reference.ts'

const kbIds = new Map<string, string>()
const kbId = (slug: string): string => {
  let id = kbIds.get(slug)
  if (id === undefined) kbIds.set(slug, (id = newId()))
  return id
}

// food > dairy > cheese > cheddar; food > meat > beef, chicken; food > veg > tomato; food > oats
const HIERARCHY: Hierarchy = {
  dairy: ['food'],
  cheese: ['dairy'],
  cheddar: ['cheese'],
  meat: ['food'],
  beef: ['meat'],
  chicken: ['meat'],
  veg: ['food'],
  tomato: ['veg'],
  oats: ['food'],
  food: [],
}

/** A fixture plus what only the Postgres side stores: sort keys and how a line was parsed. */
type SeedRecipe = FixtureRecipe & {
  titleSort?: string | null
  createdAt?: Date
  /** by line index; the default line is quantified, not optional, part 0 */
  shapes?: Record<number, { kind?: string; optional?: boolean; partIndex?: number }>
}

const RECIPES: SeedRecipe[] = [
  {
    key: 'lasagne',
    title: 'Lasagne',
    totalMinutes: 90,
    tags: {
      cuisine: ['italian'],
      meal: ['dinner'],
      protein: ['beef'],
      carb: ['pasta'],
      method: ['bake'],
      effort: ['medium'],
    },
    lines: ['beef', 'cheddar', 'tomato'],
    titleSort: 'lasagne',
    createdAt: new Date('2026-01-03T00:00:00Z'),
    // `ing:` matches any line: unquantified and optional ones count too
    shapes: { 1: { kind: 'unquantified' }, 0: { optional: true } },
  },
  {
    key: 'padthai',
    title: 'Pad Thai',
    totalMinutes: 25,
    tags: {
      cuisine: ['thai'],
      meal: ['dinner'],
      protein: ['chicken'],
      carb: ['noodles'],
      effort: ['easy'],
    },
    lines: ['chicken', 'tomato', null],
    titleSort: 'pad thai',
    createdAt: new Date('2026-01-05T00:00:00Z'),
    shapes: { 1: { optional: true, kind: 'unquantified' } },
  },
  {
    key: 'porridge',
    title: 'Porridge',
    totalMinutes: null,
    tags: {},
    lines: ['oats'],
    titleSort: 'porridge',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    // a later part of a line still counts
    shapes: { 0: { partIndex: 1 } },
  },
  {
    key: 'toastie',
    title: 'Cheese toastie',
    totalMinutes: 10,
    tags: {
      cuisine: ['none'],
      meal: ['lunch', 'snack'],
      protein: ['cheese'],
      carb: ['bread'],
      effort: ['easy'],
    },
    // resolved to the parent node only (resolution: parent)
    lines: ['cheese'],
    titleSort: 'cheese toastie',
    createdAt: new Date('2026-01-04T00:00:00Z'),
  },
  {
    key: 'rice',
    title: null,
    totalMinutes: 30,
    tags: {},
    lines: [],
    titleSort: null,
    createdAt: new Date('2026-01-02T00:00:00Z'),
  },
]

/** Rows that would match nearly everything but must never come back. */
const DECOY_TAGS = { cuisine: ['italian'], meal: ['dinner'] }

const ALL = ['lasagne', 'padthai', 'porridge', 'toastie', 'rice']

type Case = { text: string; expected: string[] }
const c = (text: string, expected: string[]): Case => ({ text, expected })

const CASES: Case[] = [
  c('', ALL),
  // dimensions: positive, negated, unknown, and unknown negated (cuisine, a single-valued one)
  c('cuisine:italian', ['lasagne']),
  c('cuisine:italian,thai', ['lasagne', 'padthai']),
  c('-cuisine:italian', ['padthai', 'porridge', 'toastie', 'rice']),
  c('cuisine:unknown', ['porridge', 'rice']),
  c('-cuisine:unknown', ['lasagne', 'padthai', 'toastie']),
  c('cuisine:none', ['toastie']),
  c('meal:lunch,dinner', ['lasagne', 'padthai', 'toastie']),
  c('meal:snack', ['toastie']),
  c('-meal:dinner', ['porridge', 'toastie', 'rice']),
  c('meal:unknown', ['porridge', 'rice']),
  c('protein:cheese', ['toastie']),
  c('protein:beef protein:chicken', []),
  c('protein:unknown', ['porridge', 'rice']),
  c('-protein:beef', ['padthai', 'porridge', 'toastie', 'rice']),
  c('carb:pasta,noodles', ['lasagne', 'padthai']),
  c('carb:unknown', ['porridge', 'rice']),
  c('-carb:bread', ['lasagne', 'padthai', 'porridge', 'rice']),
  c('method:bake', ['lasagne']),
  c('method:unknown', ['padthai', 'porridge', 'toastie', 'rice']),
  c('-method:bake', ['padthai', 'porridge', 'toastie', 'rice']),
  c('effort:easy,medium', ['lasagne', 'padthai', 'toastie']),
  c('effort:unknown', ['porridge', 'rice']),
  c('-effort:easy', ['lasagne', 'porridge', 'rice']),
  c('equipment:oven', []),
  c('equipment:unknown', ALL),
  c('-equipment:oven', ALL),
  c('diet:vegetarian', []),
  c('-diet:vegetarian', ALL),
  c('diet:unknown', ALL),
  c('-diet:unknown', []),
  // time: comparison operators, NULL time, bare value, negation includes unknown
  c('time:<30', ['padthai', 'toastie']),
  c('time:<=30', ['padthai', 'toastie', 'rice']),
  c('time:30', ['padthai', 'toastie', 'rice']),
  c('time:>30', ['lasagne']),
  c('time:>=30', ['lasagne', 'rice']),
  c('time:1h30', ['padthai', 'toastie', 'rice', 'lasagne']),
  c('time:unknown', ['porridge']),
  c('-time:unknown', ['lasagne', 'padthai', 'toastie', 'rice']),
  c('-time:<30', ['lasagne', 'porridge', 'rice']),
  c('-time:>30', ['padthai', 'porridge', 'toastie', 'rice']),
  // ingredients: the is-a closure, a line resolved to a parent, unresolved lines, no lines
  c('ing:dairy', ['lasagne', 'toastie']),
  c('ing:cheese', ['lasagne', 'toastie']),
  c('ing:cheddar', ['lasagne']),
  c('ing:food', ['lasagne', 'padthai', 'porridge', 'toastie']),
  c('ing:meat', ['lasagne', 'padthai']),
  c('ing:beef,oats', ['lasagne', 'porridge']),
  c('ing:tomato', ['lasagne', 'padthai']),
  c('-ing:dairy', ['padthai', 'porridge', 'rice']),
  c('-ing:food', ['rice']),
  c('-ing:cheddar', ['padthai', 'porridge', 'toastie', 'rice']),
  // title: case-insensitive substring, NULL title, negation includes it
  c('lasagne', ['lasagne']),
  c('LASAGNE', ['lasagne']),
  c('toast', ['toastie']),
  c('pad thai', ['padthai']),
  c('"pad thai"', ['padthai']),
  c('title:cheese', ['toastie']),
  c('-lasagne', ['padthai', 'porridge', 'toastie', 'rice']),
  c('100%', []),
  c('_a_', []),
  // fields whose data arrives later: no recipe has a tag, favourite or cooking yet
  c('tag:gran', []),
  c('-tag:gran', ALL),
  c('is:favourite', []),
  c('-is:favourite', ALL),
  c('cooked:<14d', []),
  c('cooked:>2w', []),
  c('-cooked:<14d', ALL),
  c('cooked:never', ALL),
  c('-cooked:never', []),
  // combinations
  c('cuisine:italian,thai -ing:dairy time:<30', ['padthai']),
  c('(carb:pasta OR carb:noodles) -protein:beef', ['padthai']),
  c('cuisine:unknown OR time:<30', ['padthai', 'porridge', 'toastie', 'rice']),
  c('-(cuisine:italian OR time:unknown)', ['padthai', 'toastie', 'rice']),
  c('is:favourite -cooked:<3w', []),
]

function parsed(text: string): Query {
  const result = parse(text)
  if (result.tree === null)
    throw new Error(`"${text}" did not parse: ${JSON.stringify(result.errors)}`)
  return result.tree
}

async function seed(db: Db) {
  const home = await createHousehold(db)
  const other = await createHousehold(db)
  await addUser(db, home.id)

  const slugs = Object.keys(HIERARCHY)
  await db
    .insert(ingredient)
    .values(
      slugs.map((slug) => ({ id: kbId(slug), slug, displayName: slug, source: 'own' as const })),
    )
  const edges = slugs.flatMap((child) =>
    (HIERARCHY[child] ?? []).map((parent) => ({
      childId: kbId(child),
      parentId: kbId(parent),
      kind: 'is_a' as const,
      source: 'own' as const,
    })),
  )
  await db.insert(ingredientEdge).values(edges)
  const closure = new Map<string, Set<string>>()
  const close = (slug: string): Set<string> => {
    const cached = closure.get(slug)
    if (cached) return cached
    const all = new Set([slug])
    closure.set(slug, all)
    for (const parent of HIERARCHY[slug] ?? []) close(parent).forEach((a) => all.add(a))
    return all
  }
  await db
    .insert(ancestor)
    .values(
      slugs.flatMap((slug) =>
        [...close(slug)].map((a) => ({ nodeId: kbId(slug), ancestorId: kbId(a) })),
      ),
    )
  await db.insert(ingredientSlugAlias).values({ slug: 'old-dairy', ingredientId: kbId('dairy') })

  const ids = new Map<string, string>()
  const insert = async (
    householdId: string,
    fixture: SeedRecipe,
    deletedAt: Date | null = null,
  ) => {
    const row = await createRecipe(db, householdId, {
      title: fixture.title,
      totalMinutes: fixture.totalMinutes,
      titleSort: fixture.titleSort ?? null,
      ...(fixture.createdAt ? { createdAt: fixture.createdAt } : {}),
      deletedAt,
    })
    const tags = Object.entries(fixture.tags).flatMap(([dimension, values]) =>
      values.map((value) => ({ recipeId: row.id, dimension, value, source: 'rule' })),
    )
    if (tags.length > 0) await db.insert(recipeTag).values(tags)
    if (fixture.lines.length > 0) {
      await db.insert(recipeLine).values(
        fixture.lines.map((slug, lineIndex) => ({
          recipeId: row.id,
          lineIndex,
          partIndex: fixture.shapes?.[lineIndex]?.partIndex ?? 0,
          kind: fixture.shapes?.[lineIndex]?.kind ?? 'quantified',
          optional: fixture.shapes?.[lineIndex]?.optional ?? false,
          ingredientId: slug === null ? null : kbId(slug),
          resolution: slug === null ? ('unresolved' as const) : ('exact' as const),
        })),
      )
    }
    return row.id
  }
  for (const fixture of RECIPES) ids.set(fixture.key, await insert(home.id, fixture))

  // Decoys that match almost any query but belong outside the result: a soft-deleted recipe
  // in the household and a live one in another household.
  const decoy = (key: string): SeedRecipe => ({
    key,
    title: 'Lasagne decoy',
    totalMinutes: 20,
    tags: DECOY_TAGS,
    lines: ['cheddar'],
  })
  await insert(home.id, decoy('deleted'), new Date())
  await insert(other.id, decoy('other-household'))
  return { householdId: home.id, otherId: other.id, ids }
}

describe('reference matcher agrees with the hand-written expectations', () => {
  test.each(CASES)('$text', ({ text, expected }) => {
    const query = parsed(text)
    const got = RECIPES.filter((r) => matches(query, r, HIERARCHY)).map((r) => r.key)
    expect(got.sort()).toEqual([...expected].sort())
  })
})

describe('compiled SQL on Postgres', () => {
  dbTest.for(CASES)('$text', async ({ text, expected }, { db }) => {
    const { householdId, ids } = await seed(db)
    const result = await execute(db, parsed(text), householdId)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const byId = new Map([...ids].map(([key, id]) => [id, key]))
    expect(result.ids.map((id) => byId.get(id)).sort()).toEqual([...expected].sort())
  })

  dbTest('the household filter is what keeps another household out', async ({ db }) => {
    const { householdId, otherId } = await seed(db)
    const mine = await execute(db, parsed('cuisine:italian'), householdId)
    const theirs = await execute(db, parsed('cuisine:italian'), otherId)
    if (!mine.ok || !theirs.ok) throw new Error('expected both to run')
    expect(mine.ids).toHaveLength(1)
    expect(theirs.ids).toHaveLength(1)
    expect(theirs.ids).not.toEqual(mine.ids)
    const all = await db.select({ id: recipe.id }).from(recipe)
    expect(all.length).toBe(RECIPES.length + 2)
  })

  dbTest('a soft-deleted recipe never matches, and an undeleted one does', async ({ db }) => {
    const { householdId } = await seed(db)
    const before = await execute(db, parsed('lasagne'), householdId)
    if (!before.ok) throw new Error('expected to run')
    expect(before.ids).toHaveLength(1)
    // the decoy is titled "Lasagne decoy" and soft-deleted; clearing deleted_at is undo (data-model 4.1)
    await db
      .update(recipe)
      .set({ deletedAt: null })
      .where(and(eq(recipe.title, 'Lasagne decoy'), eq(recipe.householdId, householdId)))
    const after = await execute(db, parsed('lasagne'), householdId)
    if (!after.ok) throw new Error('expected to run')
    expect(after.ids).toHaveLength(2)
  })

  dbTest('an old slug alias resolves to the same ingredient', async ({ db }) => {
    const { householdId, ids } = await seed(db)
    const result = await execute(db, parsed('ing:old-dairy'), householdId)
    if (!result.ok) throw new Error('expected to run')
    expect(result.ids.sort()).toEqual([ids.get('lasagne')!, ids.get('toastie')!].sort())
  })

  dbTest('an unknown ingredient slug is an error, never an empty result', async ({ db }) => {
    const { householdId } = await seed(db)
    const result = await execute(db, parsed('ing:dairy ing:nope'), householdId)
    expect(result).toEqual({
      ok: false,
      errors: [{ field: 'ing', value: 'nope', message: "unknown ingredient 'nope'" }],
    })
  })

  dbTest('results sort by title_sort with NULL last, or newest first', async ({ db }) => {
    const { householdId, ids } = await seed(db)
    const keyOf = new Map([...ids].map(([key, id]) => [id, key]))
    const order = async (sort?: 'title' | 'added') => {
      const result = await execute(db, parsed(''), householdId, sort)
      if (!result.ok) throw new Error('expected to run')
      return result.ids.map((id) => keyOf.get(id))
    }
    expect(await order('title')).toEqual(['toastie', 'lasagne', 'padthai', 'porridge', 'rice'])
    expect(await order('added')).toEqual(['padthai', 'toastie', 'lasagne', 'rice', 'porridge'])
    // Recently added is the default (search-and-library.md)
    expect(await order()).toEqual(['padthai', 'toastie', 'lasagne', 'rice', 'porridge'])
  })

  dbTest('a node with two parents is found through each parent', async ({ db }) => {
    const { householdId } = await seed(db)
    // cheesy-sausage is a cheese and a meat: food > dairy > cheese and food > meat
    const node = newId()
    await db
      .insert(ingredient)
      .values({ id: node, slug: 'cheesy-sausage', displayName: 'cheesy sausage', source: 'own' })
    await db.insert(ingredientEdge).values(
      ['cheese', 'meat'].map((parent) => ({
        childId: node,
        parentId: kbId(parent),
        kind: 'is_a' as const,
        source: 'own' as const,
      })),
    )
    await db
      .insert(ancestor)
      .values(
        ['cheesy-sausage', 'cheese', 'dairy', 'meat', 'food'].map((slug) => ({
          nodeId: node,
          ancestorId: slug === 'cheesy-sausage' ? node : kbId(slug),
        })),
      )
    const sausage = await createRecipe(db, householdId, { title: 'Sausage melt' })
    await db.insert(recipeLine).values({
      recipeId: sausage.id,
      lineIndex: 0,
      partIndex: 0,
      kind: 'quantified',
      ingredientId: node,
      resolution: 'exact',
    })
    const hierarchy: Hierarchy = { ...HIERARCHY, 'cheesy-sausage': ['cheese', 'meat'] }
    const fixture: FixtureRecipe = {
      key: 'sausage',
      title: 'Sausage melt',
      totalMinutes: null,
      tags: {},
      lines: ['cheesy-sausage'],
    }
    for (const [text, expected] of [
      ['ing:cheese', true],
      ['ing:dairy', true],
      ['ing:meat', true],
      ['ing:food', true],
      ['ing:cheesy-sausage', true],
      ['ing:veg', false],
    ] as const) {
      const result = await execute(db, parsed(text), householdId)
      if (!result.ok) throw new Error('expected to run')
      expect(result.ids.includes(sausage.id), text).toBe(expected)
      expect(matches(parsed(text), fixture, hierarchy), `reference ${text}`).toBe(expected)
    }
  })

  dbTest('hostile text matches nothing and damages nothing', async ({ db }) => {
    const { householdId } = await seed(db)
    for (const hostile of [`x'); DROP TABLE recipe; --`, `' OR '1'='1`, '%', '\\']) {
      const query: Query = { v: 1, root: { kind: 'text', field: 'title', text: hostile } }
      const result = await execute(db, query, householdId)
      expect(result).toEqual({ ok: true, ids: [] })
    }
    const tag: Query = {
      v: 1,
      root: { kind: 'in', field: 'cuisine', values: [`'; DROP TABLE recipe`] },
    }
    expect(await execute(db, tag, householdId)).toEqual({ ok: true, ids: [] })
    const remaining = await execute(db, parsed(''), householdId)
    expect(remaining.ok && remaining.ids.length).toBe(ALL.length)
  })
})

describe('coverage', () => {
  test('every registered field appears in the conformance cases, positive and negated', () => {
    const positive = new Set<string>()
    const negated = new Set<string>()
    for (const { text } of CASES) {
      const query = parsed(text)
      const walk = (node: Node | null, neg: boolean): void => {
        if (node === null) return
        if (isLeaf(node)) (neg ? negated : positive).add(fieldOf(node).name)
        else if (node.kind === 'not') walk(node.child, !neg)
        else node.children.forEach((child) => walk(child, neg))
      }
      walk(query.root, false)
    }
    expect([...positive].sort()).toEqual([...fieldNames].sort())
    expect([...negated].sort()).toEqual([...fieldNames].sort())
  })

  test('every dimension has an unknown case', () => {
    for (const dimension of fieldNames.filter((n) =>
      ['meal', 'cuisine', 'protein', 'carb', 'method', 'effort', 'equipment', 'diet'].includes(n),
    )) {
      expect(CASES.some((k) => k.text === `${dimension}:unknown`)).toBe(true)
    }
  })
})
