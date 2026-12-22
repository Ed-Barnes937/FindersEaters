// The compile rule for every field in the query registry: one boolean SQL expression
// per leaf, over the recipe query surface (docs/spec/query-model.md, "Execution against
// Postgres"). A rule returns the raw expression; `compile` wraps it in COALESCE(..., false)
// so a NULL is a miss and negation includes it. Every value is a bound parameter.
import { ancestor, inArray, recipe, recipeLine, recipeTag, sql } from '@finders-eaters/db'
import type { SQL } from 'drizzle-orm'
import { DIMENSIONS, fieldOf } from '@finders-eaters/query'
import type { FieldName, Leaf } from '@finders-eaters/query'

/** What the server resolved before compiling: knowledge base slug to ingredient id. */
export type Resolved = { ingredients: ReadonlyMap<string, string> }

export type CompileRule = (leaf: Leaf, resolved: Resolved) => SQL

/** SQL for an any-of list; the parser never builds an empty list, so empty is a miss. */
const anyOf = (column: Parameters<typeof inArray>[0], values: string[]): SQL =>
  values.length === 0 ? sql`false` : inArray(column, values)

const dimension: CompileRule = (leaf) => {
  const field = fieldOf(leaf).name
  if (leaf.kind === 'unknown') {
    // "no effective tag row for that dimension", whatever the reason
    return sql`not exists (select 1 from ${recipeTag} where ${recipeTag.recipeId} = ${recipe.id} and ${recipeTag.dimension} = ${field})`
  }
  if (leaf.kind !== 'in') throw new Error(`${field} cannot compile a ${leaf.kind} node`)
  return sql`exists (select 1 from ${recipeTag} where ${recipeTag.recipeId} = ${recipe.id} and ${recipeTag.dimension} = ${field} and ${anyOf(recipeTag.value, leaf.values)})`
}

/** Allowlisted, so the operator text is never caller input. */
const COMPARISON = {
  '<': sql.raw('<'),
  '<=': sql.raw('<='),
  '>': sql.raw('>'),
  '>=': sql.raw('>='),
}

const time: CompileRule = (leaf) => {
  if (leaf.kind === 'unknown') return sql`${recipe.totalMinutes} is null`
  if (leaf.kind !== 'cmp') throw new Error(`time cannot compile a ${leaf.kind} node`)
  return sql`${recipe.totalMinutes} ${COMPARISON[leaf.op]} ${leaf.minutes}`
}

const escapeLike = (text: string): string => text.replaceAll(/[\\%_]/g, (char) => `\\${char}`)

const title: CompileRule = (leaf) => {
  if (leaf.kind !== 'text') throw new Error(`title cannot compile a ${leaf.kind} node`)
  return sql`${recipe.title} ilike ${`%${escapeLike(leaf.text)}%`} escape '\\'`
}

const ing: CompileRule = (leaf, resolved) => {
  if (leaf.kind !== 'in') throw new Error(`ing cannot compile a ${leaf.kind} node`)
  const ids = leaf.values.map((slug) => {
    const id = resolved.ingredients.get(slug)
    if (id === undefined) throw new Error(`ingredient '${slug}' was not resolved before compiling`)
    return id
  })
  // Any line (quantified or not, optional included) that resolved to the node or a
  // descendant: the closure is (node, ancestor) including self.
  return sql`exists (select 1 from ${recipeLine} join ${ancestor} on ${ancestor.nodeId} = ${recipeLine.ingredientId} where ${recipeLine.recipeId} = ${recipe.id} and ${anyOf(ancestor.ancestorId, ids)})`
}

// Fields whose data arrives with a later ticket: `tag` needs the household's user tags,
// `is` (favourite) needs `recipe_personal`, `cooked` needs the plan-item cookings view
// (docs/spec/data-model.md sections 4.4 and 6.3). Until those tables exist the fact is
// absent for every recipe, so a positive predicate is a miss and a negation includes all.
// The ticket that adds the table replaces the rule here and drops the field from PENDING_FIELDS.
const noData: CompileRule = () => sql`false`
// `cooked:never` is "no cooking on record", which holds while no cookings exist.
const noCookings: CompileRule = (leaf) => (leaf.kind === 'never-cooked' ? sql`true` : sql`false`)

export const PENDING_FIELDS: readonly FieldName[] = ['tag', 'is', 'cooked']

export const compileRules: Record<FieldName, CompileRule> = {
  ...(Object.fromEntries(DIMENSIONS.map((name) => [name, dimension])) as Record<
    (typeof DIMENSIONS)[number],
    CompileRule
  >),
  ing,
  time,
  title,
  tag: noData,
  is: noData,
  cooked: noCookings,
}
