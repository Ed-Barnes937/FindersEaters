// The household-scope test (docs/spec/data-model.md section 2): every
// household-owned table is read only through the household-scoped data-access
// layer, and every read returns that household's rows and nobody else's.
//
// Adding a table: add a row to `householdOwned` (seed rows for one household,
// read them back through the data-access function), or to `notHouseholdOwned`
// with the reason. The classification test fails until one of them is done.
import { sql } from 'drizzle-orm'
import { describe, expect } from 'vitest'
import { getHousehold, listHouseholdUsers } from './access/household.ts'
import {
  getRecipeCapture,
  insertRecipeCapture,
  listRecipeLines,
  listRecipes,
  listRecipeTags,
} from './access/recipe.ts'
import type { Db } from './client.ts'
import { recipeLine, recipeTag } from './schema/index.ts'
import { dbTest } from './testing/db-test.ts'
import { addUser, createHousehold, createRecipe } from './testing/fixtures.ts'

interface ScopeCase {
  /** Creates this table's rows for one household and returns their ids. */
  seed: (db: Db, householdId: string) => Promise<string[]>
  /** Reads the table through the data-access layer as that household. */
  read: (db: Db, householdId: string) => Promise<string[]>
}

const householdOwned: Record<string, ScopeCase> = {
  household: {
    seed: (_db, householdId) => Promise.resolve([householdId]),
    read: async (db, householdId) => {
      const row = await getHousehold(db, householdId)
      return row ? [row.id] : []
    },
  },
  household_user: {
    seed: async (db, householdId) => [
      (await addUser(db, householdId)).id,
      (await addUser(db, householdId)).id,
    ],
    read: async (db, householdId) => (await listHouseholdUsers(db, householdId)).map((u) => u.id),
  },
  recipe: {
    seed: async (db, householdId) => [
      (await createRecipe(db, householdId)).id,
      (await createRecipe(db, householdId)).id,
    ],
    read: async (db, householdId) => (await listRecipes(db, householdId)).map((r) => r.id),
  },
}

/** Child tables have no household column: they are read through their recipe. */
const recipeChildren: Record<string, ScopeCase> = {
  recipe_capture: {
    seed: async (db, householdId) => {
      const r = await createRecipe(db, householdId)
      await insertRecipeCapture(db, householdId, {
        recipeId: r.id,
        route: 'paste',
        extractorVersion: 'x1',
        report: {},
      })
      return [r.id]
    },
    read: async (db, householdId) => {
      const ids: string[] = []
      for (const r of await listRecipes(db, householdId)) {
        if (await getRecipeCapture(db, householdId, r.id)) ids.push(r.id)
      }
      return ids
    },
  },
  recipe_tag: {
    seed: async (db, householdId) => {
      const r = await createRecipe(db, householdId)
      await db
        .insert(recipeTag)
        .values({ recipeId: r.id, dimension: 'diet', value: 'vegan', source: 'rule' })
      return [`${r.id}:diet:vegan`]
    },
    read: async (db, householdId) => {
      const rows = await Promise.all(
        (await listRecipes(db, householdId)).map((r) => listRecipeTags(db, householdId, r.id)),
      )
      return rows.flat().map((t) => `${t.recipeId}:${t.dimension}:${t.value}`)
    },
  },
  recipe_line: {
    seed: async (db, householdId) => {
      const r = await createRecipe(db, householdId)
      await db.insert(recipeLine).values({ recipeId: r.id, lineIndex: 0, partIndex: 0 })
      return [`${r.id}:0:0`]
    },
    read: async (db, householdId) => {
      const rows = await Promise.all(
        (await listRecipes(db, householdId)).map((r) => listRecipeLines(db, householdId, r.id)),
      )
      return rows.flat().map((l) => `${l.recipeId}:${l.lineIndex}:${l.partIndex}`)
    },
  },
}

/** Each child reader, called with a recipe id that may belong to another household. */
const childReadersById: Record<
  string,
  (db: Db, householdId: string, id: string) => Promise<unknown>
> = {
  recipe_capture: async (db, h, id) => (await getRecipeCapture(db, h, id)) ?? [],
  recipe_tag: (db, h, id) => listRecipeTags(db, h, id),
  recipe_line: (db, h, id) => listRecipeLines(db, h, id),
}

const notHouseholdOwned: Record<string, string> = {
  'public.user': 'Identity across households; reached only through household_user.',
  'public.session': "Better Auth's; a user's signed-in devices, reached only through user.",
  'public.account': "Better Auth's; a user's credentials, reached only through user.",
  'public.verification': "Better Auth's; short-lived values keyed by identifier, not by owner.",
  'kb.aisle': 'The shared food knowledge base; no household owner.',
  'kb.ancestor': 'The shared food knowledge base; no household owner.',
  'kb.density': 'The shared food knowledge base; no household owner.',
  'kb.ingredient': 'The shared food knowledge base; no household owner.',
  'kb.ingredient_edge': 'The shared food knowledge base; no household owner.',
  'kb.ingredient_name': 'The shared food knowledge base; no household owner.',
  'kb.ingredient_property': 'The shared food knowledge base; no household owner.',
  'kb.ingredient_slug_alias': 'The shared food knowledge base; no household owner.',
  'kb.item_weight': 'The shared food knowledge base; no household owner.',
  'kb.pack': 'The shared food knowledge base; no household owner.',
  'kb.protein_branch': 'The shared food knowledge base; no household owner.',
  'ops.meta': 'Deployment state, such as the loaded KB version.',
}

describe('household scope', () => {
  dbTest('every table is classified as household-owned or not', async ({ db }) => {
    const result = await db.execute<{ name: string }>(sql`
      select table_schema || '.' || table_name as name
      from information_schema.tables
      where table_type = 'BASE TABLE'
        and table_schema not in ('pg_catalog', 'information_schema', 'drizzle')
      order by 1`)
    const classified = [
      ...Object.keys(householdOwned).map((t) => `public.${t}`),
      ...Object.keys(recipeChildren).map((t) => `public.${t}`),
      ...Object.keys(notHouseholdOwned),
    ].sort()

    expect(result.rows.map((r) => r.name)).toEqual(classified)
  })

  dbTest.for(Object.entries({ ...householdOwned, ...recipeChildren }))(
    '%s returns only the reading household rows',
    async ([, { seed, read }], { db }) => {
      const mine = (await createHousehold(db)).id
      const theirs = (await createHousehold(db)).id
      const mineIds = await seed(db, mine)
      const theirIds = await seed(db, theirs)

      expect(mineIds.length).toBeGreaterThan(0)
      expect((await read(db, mine)).sort()).toEqual([...mineIds].sort())
      expect((await read(db, theirs)).sort()).toEqual([...theirIds].sort())
    },
  )

  dbTest.for(Object.keys(recipeChildren))(
    '%s is not readable by another household, given the recipe id',
    async (table, { db }) => {
      const mine = (await createHousehold(db)).id
      const theirs = (await createHousehold(db)).id
      const [seeded] = await recipeChildren[table]!.seed(db, theirs)
      const theirRecipeId = seeded!.split(':')[0]!
      const read = childReadersById[table]!

      expect(await read(db, theirs, theirRecipeId)).not.toEqual([])
      expect(await read(db, mine, theirRecipeId)).toEqual([])
    },
  )
})
