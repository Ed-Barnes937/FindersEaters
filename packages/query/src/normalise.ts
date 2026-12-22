import { fieldOf, isLeaf } from './registry.ts'
import type { Node, Query } from './types.ts'

/**
 * The canonical form: leaf values normalised by their field, nested ands and ors
 * flattened, one-child groups collapsed, double negation removed. Two queries that
 * mean the same thing normalise to the same tree.
 */
export function normaliseNode(node: Node): Node {
  if (isLeaf(node)) return fieldOf(node).normalise(node)
  if (node.kind === 'not') {
    const child = normaliseNode(node.child)
    return child.kind === 'not' ? child.child : { kind: 'not', child }
  }
  if (node.children.length === 0) throw new RangeError(`a ${node.kind} node needs children`)
  const children = node.children.flatMap((child) => {
    const normalised = normaliseNode(child)
    return normalised.kind === node.kind ? normalised.children : [normalised]
  })
  const [only] = children
  return children.length === 1 && only ? only : { kind: node.kind, children }
}

export function normalise(query: Query): Query {
  return { v: 1, root: query.root === null ? null : normaliseNode(query.root) }
}

/** The number of predicates (leaves) in a tree. */
export function countPredicates(node: Node | null): number {
  if (node === null) return 0
  if (isLeaf(node)) return 1
  if (node.kind === 'not') return countPredicates(node.child)
  return node.children.reduce((total, child) => total + countPredicates(child), 0)
}
