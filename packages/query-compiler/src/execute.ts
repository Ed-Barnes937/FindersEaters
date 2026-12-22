// The server's two steps around `compile`: resolve what the tree names against the
// knowledge base, then run the compiled query (docs/spec/query-model.md, "Execution
// against Postgres").
import { inArray, ingredient, ingredientSlugAlias, recipe, sql } from '@finders-eaters/db'
import type { Db } from '@finders-eaters/db'
import { isLeaf } from '@finders-eaters/query'
import type { Node, Query } from '@finders-eaters/query'
import { compile } from './compile.ts'
import type { Resolved } from './rules.ts'

/** A name in the query the server could not resolve. An unknown name is never a silent empty result. */
export type ResolveError = { field: 'ing'; value: string; message: string }

export type ResolveResult = { ok: true; resolved: Resolved } | { ok: false; errors: ResolveError[] }

function ingredientSlugs(node: Node | null, into: Set<string>): Set<string> {
  if (node === null) return into
  if (isLeaf(node)) {
    if (node.kind === 'in' && node.field === 'ing') node.values.forEach((v) => into.add(v))
  } else if (node.kind === 'not') ingredientSlugs(node.child, into)
  else node.children.forEach((child) => ingredientSlugs(child, into))
  return into
}

/**
 * Slugs resolve by current slug or by an old slug alias (so a saved `ing:dairy` survives a
 * rename). Tag names are not resolved here: the `tag` field's table arrives later (see
 * PENDING_FIELDS in rules.ts).
 */
export async function resolveQuery(db: Db, query: Query): Promise<ResolveResult> {
  const slugs = [...ingredientSlugs(query.root, new Set())]
  const ingredients = new Map<string, string>()
  if (slugs.length > 0) {
    const current = await db
      .select({ slug: ingredient.slug, id: ingredient.id })
      .from(ingredient)
      .where(inArray(ingredient.slug, slugs))
    for (const row of current) ingredients.set(row.slug, row.id)
    const aliases = await db
      .select({ slug: ingredientSlugAlias.slug, id: ingredientSlugAlias.ingredientId })
      .from(ingredientSlugAlias)
      .where(inArray(ingredientSlugAlias.slug, slugs))
    for (const row of aliases) if (!ingredients.has(row.slug)) ingredients.set(row.slug, row.id)
  }
  const errors: ResolveError[] = slugs
    .filter((slug) => !ingredients.has(slug))
    .map((value) => ({ field: 'ing', value, message: `unknown ingredient '${value}'` }))
  return errors.length > 0 ? { ok: false, errors } : { ok: true, resolved: { ingredients } }
}

/** `added` (the default, Recently added): newest first; `title`: title then id. Always ends on id so pages are stable. */
export type Sort = 'title' | 'added'

export type ExecuteResult = { ok: true; ids: string[] } | { ok: false; errors: ResolveError[] }

export async function execute(
  db: Db,
  query: Query,
  householdId: string,
  sort: Sort = 'added',
): Promise<ExecuteResult> {
  const resolution = await resolveQuery(db, query)
  if (!resolution.ok) return resolution
  const order =
    sort === 'added'
      ? sql`${recipe.createdAt} desc, ${recipe.id}`
      : sql`${recipe.titleSort} asc nulls last, ${recipe.id}`
  const result = await db.execute<{ id: string }>(
    sql`${compile(query, householdId, resolution.resolved)} order by ${order}`,
  )
  return { ok: true, ids: result.rows.map((row) => row.id) }
}
