// Recipe storage (docs/spec/data-model.md sections 4.1 to 4.6).
import type { EngineOutput } from '@finders-eaters/recipe-documents/output'
import { eq } from 'drizzle-orm'
import { describe, expect, inject, test } from 'vitest'
import { connect } from '../client.ts'
import { household, recipe, recipeLine, recipeTag } from '../schema/index.ts'
import { dbTest } from '../testing/db-test.ts'
import { createHousehold, createRecipe } from '../testing/fixtures.ts'
import '../testing/provided-context.ts'
import {
  getRecipe,
  getRecipeCapture,
  insertRecipe,
  insertRecipeCapture,
  listRecipeLines,
  listRecipes,
  rebuildProjections,
  restoreRecipe,
  softDeleteRecipe,
  writeRecipeOutput,
} from './recipe.ts'

function createSource() {
  return { title: 'T', ingredientLines: [], method: [], yield: null, times: {}, sourceDomain: null }
}

const undecided = { source: null, value: null } as const
const decided = <T>(value: T) => ({ source: 'rule' as const, value })

function outputWith(lines: number, flags: EngineOutput['flags'] = []): EngineOutput {
  return {
    engineVersion: 'e1',
    kbVersion: 'k1',
    runStatus: 'complete',
    lines: Array.from({ length: lines }, (_, index) => ({
      index,
      normalised: `line ${index}`,
      offsets: [],
      role: decided('ingredient'),
      split: decided('single'),
      parts: [
        {
          index: 0,
          kind: decided('quantified'),
          quantity: undecided,
          unit: undecided,
          size: undecided,
          ingredient: undecided,
          prep: undecided,
          note: undecided,
          optional: undecided,
          resolution: undecided,
          canonical: undecided,
        },
      ],
    })),
    recipe: {
      title: undecided,
      servings: undecided,
      totalTime: undecided,
      unitSystem: undecided,
      tags: {
        diet: { source: 'derived', value: [] },
        meal: {},
        cuisine: undecided,
        protein: {},
        carb: {},
        method: undecided,
        effort: undecided,
        equipment: {},
      },
    },
    flags,
  }
}

const facts = { title: 'Dal', titleSort: 'dal', totalMinutes: 40, servings: 4 } as const
const ranAt = new Date('2026-01-01T00:00:00Z')

const checkFlag: EngineOutput['flags'][number] = {
  target: { scope: 'recipe', field: 'servings' },
  code: 'servings_unknown',
  severity: 'check',
  answer: null,
  alternatives: [],
  span: null,
  related: null,
}

describe('the original text', () => {
  dbTest('a trigger rejects any update to source', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    const attempt = db.transaction((tx) =>
      tx
        .update(recipe)
        .set({ source: { ...r.source, title: 'Edited' } })
        .where(eq(recipe.id, r.id)),
    )

    // Drizzle wraps the driver error; the trigger's message is the cause.
    await expect(attempt).rejects.toMatchObject({
      cause: { message: 'recipe.source is immutable', code: '23001' },
    })
  })

  dbTest('other columns still update', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    await db.update(recipe).set({ title: 'Fine' }).where(eq(recipe.id, r.id))

    expect((await getRecipe(db, h.id, r.id))?.title).toBe('Fine')
  })
})

describe('insertRecipe', () => {
  dbTest('saves source and provenance first, with no output', async ({ db }) => {
    const h = await createHousehold(db)
    const row = await insertRecipe(db, h.id, {
      source: {
        title: 'T',
        ingredientLines: [],
        method: [],
        yield: null,
        times: {},
        sourceDomain: null,
      },
      provenanceKind: 'url',
      url: 'https://example.test/r',
    })

    expect(row).toMatchObject({
      status: 'created',
      recipe: { revision: 1, output: null, needsReview: false, deletedAt: null },
    })
  })

  dbTest('accepts only the durable columns', async ({ db }) => {
    const h = await createHousehold(db)
    const base = { source: createSource(), provenanceKind: 'own' } as const

    // @ts-expect-error title is derived, never supplied at insert
    await insertRecipe(db, h.id, { ...base, title: 'x' })
    // @ts-expect-error engineVersion is a run column
    await insertRecipe(db, h.id, { ...base, engineVersion: 'e1' })
    // @ts-expect-error output is derived
    await insertRecipe(db, h.id, { ...base, output: null })
  })

  dbTest('replaying a client-supplied id is a no-op', async ({ db }) => {
    const h = await createHousehold(db)
    const first = await createRecipe(db, h.id)

    const again = await insertRecipe(db, h.id, {
      id: first.id,
      source: first.source,
      provenanceKind: 'own',
    })

    expect(again).toEqual({ status: 'replay' })
    expect(await listRecipes(db, h.id)).toHaveLength(1)
  })

  dbTest('an id that belongs to another household is not a replay', async ({ db }) => {
    const mine = await createHousehold(db)
    const theirs = await createHousehold(db)
    const r = await createRecipe(db, theirs.id)

    const result = await insertRecipe(db, mine.id, {
      id: r.id,
      source: r.source,
      provenanceKind: 'own',
    })

    expect(result).toEqual({ status: 'id-taken' })
    expect(await listRecipes(db, mine.id)).toEqual([])
  })
})

describe('soft delete', () => {
  dbTest(
    'hides the recipe, its capture and its projections; restore brings it back',
    async ({ db }) => {
      const h = await createHousehold(db)
      const r = await createRecipe(db, h.id)
      await insertRecipeCapture(db, h.id, {
        recipeId: r.id,
        route: 'manual',
        extractorVersion: 'x1',
        report: { path: 'manual' },
      })
      await writeRecipeOutput(db, h.id, r.id, r.revision, { output: outputWith(1), facts, ranAt })

      const before = (await getRecipe(db, h.id, r.id))!.revision
      expect(await softDeleteRecipe(db, h.id, r.id)).toBe(true)
      expect(
        (await restoreRecipe(db, h.id, r.id)) && (await getRecipe(db, h.id, r.id)),
      ).toMatchObject({
        revision: before + 2,
      })
      await softDeleteRecipe(db, h.id, r.id)

      expect(await getRecipe(db, h.id, r.id)).toBeUndefined()
      expect(await listRecipes(db, h.id)).toEqual([])
      expect(await getRecipeCapture(db, h.id, r.id)).toBeUndefined()
      expect(await listRecipeLines(db, h.id, r.id)).toEqual([])
      expect(await softDeleteRecipe(db, h.id, r.id)).toBe(false)

      expect(await restoreRecipe(db, h.id, r.id)).toBe(true)
      expect(await getRecipe(db, h.id, r.id)).toBeDefined()
      expect(await getRecipeCapture(db, h.id, r.id)).toBeDefined()
    },
  )

  dbTest("one household cannot read or delete another's recipe", async ({ db }) => {
    const mine = await createHousehold(db)
    const theirs = await createHousehold(db)
    const r = await createRecipe(db, theirs.id)

    expect(await getRecipe(db, mine.id, r.id)).toBeUndefined()
    expect(await softDeleteRecipe(db, mine.id, r.id)).toBe(false)
    expect(
      await insertRecipeCapture(db, mine.id, {
        recipeId: r.id,
        route: 'manual',
        extractorVersion: 'x1',
        report: {},
      }),
    ).toEqual({ status: 'not-found' })
  })
})

describe('insertRecipeCapture', () => {
  const capture = (recipeId: string) =>
    ({ recipeId, route: 'manual', extractorVersion: 'x1', report: {} }) as const

  dbTest('creates once, then reports a replay', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    expect(await insertRecipeCapture(db, h.id, capture(r.id))).toMatchObject({ status: 'created' })
    expect(await insertRecipeCapture(db, h.id, capture(r.id))).toEqual({ status: 'replay' })
  })

  dbTest('stamps created_at on the capture', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    await insertRecipeCapture(db, h.id, capture(r.id))

    const stored = await getRecipeCapture(db, h.id, r.id)
    expect(stored?.createdAt).toBeInstanceOf(Date)
    expect(Math.abs(Date.now() - stored!.createdAt.getTime())).toBeLessThan(60_000)
  })

  dbTest('refuses a soft-deleted recipe', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)
    await softDeleteRecipe(db, h.id, r.id)

    expect(await insertRecipeCapture(db, h.id, capture(r.id))).toEqual({ status: 'deleted' })
    await restoreRecipe(db, h.id, r.id)
    expect(await getRecipeCapture(db, h.id, r.id)).toBeUndefined()
  })
})

describe('writeRecipeOutput', () => {
  dbTest('writes output, facts, run fields, needs_review and lines together', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    const result = await writeRecipeOutput(db, h.id, r.id, 1, {
      output: outputWith(2, [checkFlag]),
      facts,
      ranAt,
    })

    expect(result).toEqual({ written: true, revision: 2 })
    expect(await getRecipe(db, h.id, r.id)).toMatchObject({
      revision: 2,
      engineVersion: 'e1',
      kbVersion: 'k1',
      runStatus: 'complete',
      ranAt,
      title: 'Dal',
      titleSort: 'dal',
      totalMinutes: 40,
      servings: 4,
      needsReview: true,
    })
    expect(
      (await listRecipeLines(db, h.id, r.id)).map((l) => [l.lineIndex, l.partIndex, l.kind]),
    ).toEqual([
      [0, 0, 'quantified'],
      [1, 0, 'quantified'],
    ])
  })

  dbTest('round-trips decimal servings and minutes as numbers', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    await writeRecipeOutput(db, h.id, r.id, 1, {
      output: outputWith(1),
      facts: { ...facts, servings: 4.5, totalMinutes: 90.5 },
      ranAt,
    })

    const row = await getRecipe(db, h.id, r.id)
    expect(row?.servings).toBe(4.5)
    expect(row?.totalMinutes).toBe(90.5)
    expect((await listRecipes(db, h.id))[0]).toMatchObject({ servings: 4.5, totalMinutes: 90.5 })
  })

  dbTest('a stale revision loses and writes nothing', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)
    await writeRecipeOutput(db, h.id, r.id, 1, { output: outputWith(2), facts, ranAt })

    const stale = await writeRecipeOutput(db, h.id, r.id, 1, {
      output: outputWith(5),
      facts: { ...facts, title: 'Stale' },
      ranAt,
    })

    expect(stale).toEqual({ written: false, reason: 'stale' })
    expect((await getRecipe(db, h.id, r.id))?.title).toBe('Dal')
    expect(await listRecipeLines(db, h.id, r.id)).toHaveLength(2)
  })

  dbTest('a failure while writing projections rolls the output back', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)
    const output = outputWith(1)
    // A part index outside the integer range makes the projection insert fail.
    output.lines[0]!.parts[0]!.index = 2 ** 40

    await expect(writeRecipeOutput(db, h.id, r.id, 1, { output, facts, ranAt })).rejects.toThrow()

    expect(await getRecipe(db, h.id, r.id)).toMatchObject({ revision: 1, output: null })
  })

  dbTest('refuses a soft-deleted recipe', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)
    await softDeleteRecipe(db, h.id, r.id)

    expect(
      await writeRecipeOutput(db, h.id, r.id, 1, { output: outputWith(1), facts, ranAt }),
    ).toEqual({ written: false, reason: 'gone' })
  })

  dbTest('a missing recipe is gone, not stale', async ({ db }) => {
    const h = await createHousehold(db)

    expect(
      await writeRecipeOutput(db, h.id, '00000000-0000-4000-8000-000000000000', 1, {
        output: outputWith(1),
        facts,
        ranAt,
      }),
    ).toEqual({ written: false, reason: 'gone' })
  })
})

describe('compare-and-set race', () => {
  // Two real connections write at the same revision; exactly one wins. The rows
  // are committed (a rolled-back test transaction cannot race), so this test
  // removes its household afterwards.
  test('two concurrent writers at one revision: one wins, one loses cleanly', async () => {
    const a = connect(inject('databaseUrl'), { max: 1 })
    const b = connect(inject('databaseUrl'), { max: 1 })
    const h = await createHousehold(a.db)
    try {
      const r = await createRecipe(a.db, h.id)
      const results = await Promise.all([
        writeRecipeOutput(a.db, h.id, r.id, 1, { output: outputWith(2), facts, ranAt }),
        writeRecipeOutput(b.db, h.id, r.id, 1, {
          output: outputWith(3),
          facts: { ...facts, title: 'Other' },
          ranAt,
        }),
      ])

      expect(results.filter((x) => x.written)).toHaveLength(1)
      expect(results.filter((x) => !x.written)).toEqual([{ written: false, reason: 'stale' }])
      const row = await getRecipe(a.db, h.id, r.id)
      expect(row?.revision).toBe(2)
      const winnerLines = row?.title === 'Dal' ? 2 : 3
      expect(await listRecipeLines(a.db, h.id, r.id)).toHaveLength(winnerLines)
    } finally {
      await a.db.delete(household).where(eq(household.id, h.id))
      await a.close()
      await b.close()
    }
  })
})

describe('recipe_line', () => {
  dbTest('ingredient_id is a real foreign key into kb.ingredient', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    const attempt = db.transaction((tx) =>
      tx.insert(recipeLine).values({
        recipeId: r.id,
        lineIndex: 0,
        partIndex: 0,
        ingredientId: '0197a0a0-0000-7000-8000-000000000000',
      }),
    )

    await expect(attempt).rejects.toMatchObject({ cause: { code: '23503' } })
  })
})

describe('rebuildProjections', () => {
  dbTest('rebuilds lines and needs_review from the stored output', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)
    await writeRecipeOutput(db, h.id, r.id, 1, {
      output: outputWith(2, [checkFlag]),
      facts,
      ranAt,
    })
    // Damage the derived rows, as a projection change in a later release would.
    await db.delete(recipeLine).where(eq(recipeLine.recipeId, r.id))
    await db.delete(recipeTag).where(eq(recipeTag.recipeId, r.id))
    await db.update(recipe).set({ needsReview: false }).where(eq(recipe.id, r.id))

    expect(await rebuildProjections(db, h.id, r.id)).toBe(true)

    const row = await getRecipe(db, h.id, r.id)
    expect(row).toMatchObject({ needsReview: true, revision: 2 })
    expect(await listRecipeLines(db, h.id, r.id)).toHaveLength(2)
  })

  dbTest('is false for a recipe with no output yet', async ({ db }) => {
    const h = await createHousehold(db)
    const r = await createRecipe(db, h.id)

    expect(await rebuildProjections(db, h.id, r.id)).toBe(false)
  })
})
