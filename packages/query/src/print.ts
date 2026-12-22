import { fieldOf, isLeaf } from './registry.ts'
import { normalise } from './normalise.ts'
import type { Node, Query } from './types.ts'

type Context = 'top' | 'and' | 'or' | 'not'

function printNode(node: Node, context: Context): string {
  if (isLeaf(node)) return fieldOf(node).print(node)
  if (node.kind === 'not') return `-${printNode(node.child, 'not')}`
  if (node.kind === 'and') {
    const text = node.children.map((child) => printNode(child, 'and')).join(' ')
    return context === 'not' ? `(${text})` : text
  }
  const text = node.children.map((child) => printNode(child, 'or')).join(' OR ')
  return context === 'and' || context === 'not' ? `(${text})` : text
}

/** The canonical text of a query. `parse(print(q))` is `normalise(q)`. */
export function print(query: Query): string {
  const { root } = normalise(query)
  return root === null ? '' : printNode(root, 'top')
}
