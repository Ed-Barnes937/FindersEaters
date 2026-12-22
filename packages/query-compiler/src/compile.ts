// compile: a parsed query to one parameterised, household-scoped SQL query over the recipe
// projections (docs/spec/query-model.md, "Execution against Postgres").
import { recipe, sql } from '@finders-eaters/db'
import type { SQL } from 'drizzle-orm'
import { fieldOf, isLeaf } from '@finders-eaters/query'
import type { Node, Query } from '@finders-eaters/query'
import { compileRules } from './rules.ts'
import type { Resolved } from './rules.ts'

/** Two-valued: NULL (an unknown fact) is a miss, so negation includes it. */
const known = (expression: SQL): SQL => sql`coalesce(${expression}, false)`

function compileNode(node: Node, resolved: Resolved): SQL {
  if (isLeaf(node)) return known(compileRules[fieldOf(node).name](node, resolved))
  if (node.kind === 'not') return sql`not ${compileNode(node.child, resolved)}`
  const joiner = node.kind === 'and' ? sql` and ` : sql` or `
  return sql`(${sql.join(
    node.children.map((child) => compileNode(child, resolved)),
    joiner,
  )})`
}

/**
 * The recipe ids matching `query` in one household. The household and soft-delete filters
 * sit in the outer WHERE, ANDed outside the tree, whatever the tree says.
 */
export function compile(query: Query, householdId: string, resolved: Resolved): SQL {
  const scope = sql`${recipe.householdId} = ${householdId} and ${recipe.deletedAt} is null`
  const where = query.root === null ? scope : sql`${scope} and ${compileNode(query.root, resolved)}`
  return sql`select ${recipe.id} from ${recipe} where ${where}`
}
