// Household-scoped recipe access (docs/spec/data-model.md sections 4.1 to 4.6).
// Reads exclude soft-deleted recipes. The child tables carry no household id,
// so every read of them joins the recipe and filters it with `ownedBy`.
import type { EngineOutput } from '@finders-eaters/recipe-documents/output'
import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm'
import type { Db } from '../client.ts'
import { recipe, recipeCapture, recipeLine, recipeTag } from '../schema/index.ts'
import { projectOutput } from './recipe-projection.ts'
import { ownedBy } from './scope.ts'

export type Recipe = typeof recipe.$inferSelect
/** Only the durable columns: the original text and provenance (section 4.1). */
export type NewRecipe = Pick<
  typeof recipe.$inferInsert,
  | 'id'
  | 'createdBy'
  | 'source'
  | 'provenanceKind'
  | 'url'
  | 'siteName'
  | 'bookTitle'
  | 'bookPage'
  | 'imageUrl'
>
export type InsertRecipeResult =
  | { status: 'created'; recipe: Recipe }
  /** The client-supplied id already exists in this household. */
  | { status: 'replay' }
  /** The client-supplied id belongs to another household. */
  | { status: 'id-taken' }
export type InsertCaptureResult =
  | { status: 'created'; capture: RecipeCapture }
  | { status: 'replay' }
  /** No such recipe in this household (missing or another household's). */
  | { status: 'not-found' }
  | { status: 'deleted' }
export type RecipeCapture = typeof recipeCapture.$inferSelect
export type RecipeLine = typeof recipeLine.$inferSelect
export type RecipeTag = typeof recipeTag.$inferSelect

const alive = (householdId: string) => and(ownedBy(recipe, householdId), isNull(recipe.deletedAt))

/**
 * Saves the original text and provenance first, before any engine run, so
 * nothing the user gave is lost if the engine fails (section 4.5). A replayed
 * client-supplied id is a no-op reported as `replay`.
 */
export async function insertRecipe(
  db: Db,
  householdId: string,
  values: NewRecipe,
): Promise<InsertRecipeResult> {
  const [row] = await db
    .insert(recipe)
    .values({ ...values, householdId })
    .onConflictDoNothing()
    .returning()
  if (row) return { status: 'created', recipe: row }
  const [mine] = await db
    .select({ id: recipe.id })
    .from(recipe)
    .where(and(eq(recipe.id, values.id!), ownedBy(recipe, householdId)))
  return mine ? { status: 'replay' } : { status: 'id-taken' }
}

export async function insertRecipeCapture(
  db: Db,
  householdId: string,
  values: typeof recipeCapture.$inferInsert,
): Promise<InsertCaptureResult> {
  // Insert only under a live recipe of this household.
  const [owned] = await db
    .select({ deletedAt: recipe.deletedAt })
    .from(recipe)
    .where(and(eq(recipe.id, values.recipeId), ownedBy(recipe, householdId)))
  if (!owned) return { status: 'not-found' }
  if (owned.deletedAt) return { status: 'deleted' }
  const [row] = await db.insert(recipeCapture).values(values).onConflictDoNothing().returning()
  return row ? { status: 'created', capture: row } : { status: 'replay' }
}

export async function getRecipe(
  db: Db,
  householdId: string,
  recipeId: string,
): Promise<Recipe | undefined> {
  const [row] = await db
    .select()
    .from(recipe)
    .where(and(eq(recipe.id, recipeId), alive(householdId)))
  return row
}

/** The household's live recipes, newest first. */
export function listRecipes(db: Db, householdId: string): Promise<Recipe[]> {
  return db
    .select()
    .from(recipe)
    .where(alive(householdId))
    .orderBy(sql`${recipe.createdAt} desc`, recipe.id)
}

export async function getRecipeCapture(
  db: Db,
  householdId: string,
  recipeId: string,
): Promise<RecipeCapture | undefined> {
  const [row] = await db
    .select(getTableColumns(recipeCapture))
    .from(recipeCapture)
    .innerJoin(recipe, eq(recipe.id, recipeCapture.recipeId))
    .where(and(eq(recipe.id, recipeId), alive(householdId)))
  return row
}

export function listRecipeLines(
  db: Db,
  householdId: string,
  recipeId: string,
): Promise<RecipeLine[]> {
  return db
    .select(getTableColumns(recipeLine))
    .from(recipeLine)
    .innerJoin(recipe, eq(recipe.id, recipeLine.recipeId))
    .where(and(eq(recipe.id, recipeId), alive(householdId)))
    .orderBy(recipeLine.lineIndex, recipeLine.partIndex)
}

export function listRecipeTags(
  db: Db,
  householdId: string,
  recipeId: string,
): Promise<RecipeTag[]> {
  return db
    .select(getTableColumns(recipeTag))
    .from(recipeTag)
    .innerJoin(recipe, eq(recipe.id, recipeTag.recipeId))
    .where(and(eq(recipe.id, recipeId), alive(householdId)))
    .orderBy(recipeTag.dimension, recipeTag.value)
}

/** Soft delete (section 4.6). False when there is no live recipe to delete. */
export async function softDeleteRecipe(
  db: Db,
  householdId: string,
  recipeId: string,
): Promise<boolean> {
  const rows = await db
    .update(recipe)
    .set({ deletedAt: sql`now()`, updatedAt: sql`now()`, revision: sql`${recipe.revision} + 1` })
    .where(and(eq(recipe.id, recipeId), alive(householdId)))
    .returning({ id: recipe.id })
  return rows.length > 0
}

/** Undo of a soft delete: clears `deleted_at`. */
export async function restoreRecipe(
  db: Db,
  householdId: string,
  recipeId: string,
): Promise<boolean> {
  const rows = await db
    .update(recipe)
    .set({ deletedAt: null, updatedAt: sql`now()`, revision: sql`${recipe.revision} + 1` })
    .where(and(eq(recipe.id, recipeId), ownedBy(recipe, householdId)))
    .returning({ id: recipe.id })
  return rows.length > 0
}

/** The facts copied out of the output onto the row (section 4.1). */
export type ProjectedFacts = Pick<
  typeof recipe.$inferInsert,
  'title' | 'titleSort' | 'totalMinutes' | 'yieldKind' | 'servings' | 'unitSystem'
>

/**
 * `facts` is a temporary caller input: spec 4.3 derives these from the output,
 * but the engine fields they come from are still `NotYetDecided`. Replace it
 * with a field of `Projection` once engine stages 6 to 8 land.
 */
export interface OutputWrite {
  output: EngineOutput
  facts: ProjectedFacts
  ranAt: Date
}

export type OutputWriteResult =
  { written: true; revision: number } | { written: false; reason: 'stale' | 'gone' }

/**
 * Writes the output, the projected facts, `needs_review` and both projections
 * in one transaction, guarded by compare-and-set on `revision` (section 4.5).
 * It loses cleanly, writing nothing, when the revision has moved on or the
 * recipe is gone; the caller retries from the new state.
 */
export function writeRecipeOutput(
  db: Db,
  householdId: string,
  recipeId: string,
  expectedRevision: number,
  write: OutputWrite,
): Promise<OutputWriteResult> {
  return db.transaction(async (tx): Promise<OutputWriteResult> => {
    const projection = projectOutput(write.output)
    const [row] = await tx
      .update(recipe)
      .set({
        output: write.output,
        engineVersion: write.output.engineVersion,
        kbVersion: write.output.kbVersion,
        runStatus: write.output.runStatus,
        ranAt: write.ranAt,
        ...write.facts,
        needsReview: projection.needsReview,
        revision: sql`${recipe.revision} + 1`,
        updatedAt: sql`now()`,
      })
      .where(
        and(eq(recipe.id, recipeId), alive(householdId), eq(recipe.revision, expectedRevision)),
      )
      .returning({ revision: recipe.revision })
    if (!row) {
      // Lost either to a newer revision or because the recipe is gone.
      const [live] = await tx
        .select({ id: recipe.id })
        .from(recipe)
        .where(and(eq(recipe.id, recipeId), alive(householdId)))
      return { written: false, reason: live ? 'stale' : 'gone' }
    }
    await replaceProjections(tx, recipeId, projection)
    return { written: true, revision: row.revision }
  })
}

/**
 * Rebuilds `recipe_tag`, `recipe_line` and `needs_review` from the stored
 * output, at any time (section 4.3). Does not bump `revision`: the output is
 * unchanged. Returns false when the recipe has no output yet or is not found.
 */
export function rebuildProjections(
  db: Db,
  householdId: string,
  recipeId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ output: recipe.output })
      .from(recipe)
      .where(and(eq(recipe.id, recipeId), alive(householdId)))
      .for('update')
    if (!row?.output) return false
    const projection = projectOutput(row.output)
    await tx
      .update(recipe)
      .set({ needsReview: projection.needsReview })
      .where(eq(recipe.id, recipeId))
    await replaceProjections(tx, recipeId, projection)
    return true
  })
}

async function replaceProjections(
  tx: Db,
  recipeId: string,
  projection: ReturnType<typeof projectOutput>,
): Promise<void> {
  await tx.delete(recipeTag).where(eq(recipeTag.recipeId, recipeId))
  await tx.delete(recipeLine).where(eq(recipeLine.recipeId, recipeId))
  if (projection.tags.length > 0) {
    await tx.insert(recipeTag).values(projection.tags.map((t) => ({ ...t, recipeId })))
  }
  if (projection.lines.length > 0) {
    await tx.insert(recipeLine).values(projection.lines.map((l) => ({ ...l, recipeId })))
  }
}
