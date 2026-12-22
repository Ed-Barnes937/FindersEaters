// The flat form the filter sheet edits: an and of possibly negated predicates
// (docs/spec/query-model.md, "How the plain filter UI compiles to it").
import { fieldOf, isLeaf } from './registry.ts'
import { normalise } from './normalise.ts'
import { querySchema } from './schema.ts'
import type { Leaf, Node, Query } from './types.ts'

export type FlatTerm = { negated: boolean; leaf: Leaf }
export type FlatForm = { terms: FlatTerm[] }

function toTerm(node: Node): FlatTerm | null {
  if (isLeaf(node)) return { negated: false, leaf: node }
  if (node.kind === 'not' && isLeaf(node.child)) return { negated: true, leaf: node.child }
  return null
}

/** The flat form of a query, or null when it has `OR` or brackets (shown as read-only text). */
export function toFlatForm(query: Query): FlatForm | null {
  const { root } = normalise(query)
  if (root === null) return { terms: [] }
  const nodes = root.kind === 'and' ? root.children : [root]
  const terms: FlatTerm[] = []
  for (const node of nodes) {
    const term = toTerm(node)
    if (term === null) return null
    terms.push(term)
  }
  return { terms }
}

/** Builds the query, throwing when a leaf is not one the text form could have produced. */
export function fromFlatForm(flat: FlatForm): Query {
  const children: Node[] = flat.terms.map(({ negated, leaf }) =>
    negated ? { kind: 'not', child: leaf } : leaf,
  )
  const [only] = children
  const root: Node | null =
    children.length === 0 ? null : children.length === 1 && only ? only : { kind: 'and', children }
  return querySchema.parse(normalise({ v: 1, root }))
}

/** The plain-English chip label for one flat-form term. */
export function chipLabel(term: FlatTerm): string {
  return fieldOf(term.leaf).chip(term.leaf, term.negated)
}
