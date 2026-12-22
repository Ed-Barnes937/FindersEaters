// The in-memory reference matcher the conformance suite holds the SQL to. It reads the
// semantics straight from docs/spec/query-model.md ("two-valued, known facts only") and
// shares no code with the compiler. Test support only: the server never runs it
// (the spec's "no second, in-memory matcher" is about execution).
import type { Node, Query } from '@finders-eaters/query'

export type FixtureRecipe = {
  key: string
  title: string | null
  totalMinutes: number | null
  /** dimension to its effective values */
  tags: Record<string, string[]>
  /** the ingredient slug each line resolved to, or null for an unresolved line */
  lines: (string | null)[]
}

/** child slug to its direct "is a" parents */
export type Hierarchy = Record<string, string[]>

function ancestorsOf(slug: string, hierarchy: Hierarchy, seen = new Set<string>()): Set<string> {
  seen.add(slug)
  for (const parent of hierarchy[slug] ?? [])
    if (!seen.has(parent)) ancestorsOf(parent, hierarchy, seen)
  return seen
}

function test(node: Node, recipe: FixtureRecipe, hierarchy: Hierarchy): boolean {
  switch (node.kind) {
    case 'and':
      return node.children.every((child) => test(child, recipe, hierarchy))
    case 'or':
      return node.children.some((child) => test(child, recipe, hierarchy))
    case 'not':
      return !test(node.child, recipe, hierarchy)
    case 'unknown':
      if (node.field === 'time') return recipe.totalMinutes === null
      return (recipe.tags[node.field] ?? []).length === 0
    case 'cmp': {
      const t = recipe.totalMinutes
      if (t === null) return false
      return {
        '<': t < node.minutes,
        '<=': t <= node.minutes,
        '>': t > node.minutes,
        '>=': t >= node.minutes,
      }[node.op]
    }
    case 'text':
      return recipe.title !== null && recipe.title.toLowerCase().includes(node.text.toLowerCase())
    case 'in': {
      if (node.field === 'ing') {
        return recipe.lines.some(
          (line) =>
            line !== null && node.values.some((slug) => ancestorsOf(line, hierarchy).has(slug)),
        )
      }
      // `tag` and `is` have no data yet: no recipe has any user tag or favourite.
      if (node.field === 'tag' || node.field === 'is') return false
      return (recipe.tags[node.field] ?? []).some((value) => node.values.includes(value))
    }
    // No cookings exist yet: nothing was cooked, so `cooked:<` and `cooked:>` miss and `never` holds.
    case 'cooked':
      return false
    case 'never-cooked':
      return true
  }
}

export function matches(query: Query, recipe: FixtureRecipe, hierarchy: Hierarchy): boolean {
  return query.root === null || test(query.root, recipe, hierarchy)
}
