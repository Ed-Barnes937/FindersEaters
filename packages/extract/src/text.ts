import { HTMLElement, TextNode, parse, type Node } from 'node-html-parser'

export type Line = { text: string; heading?: true }

export function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

const BLOCK_END = /<br\s*\/?>|<\/(?:p|li|div|h[1-6]|ul|ol|tr)>/gi

/** Plain text of a string that may carry markup or entities: tags stripped, entities decoded, whitespace collapsed. */
export function cleanString(s: string): string {
  if (!/[<&]/.test(s)) return collapse(s)
  return collapse(parse(s.replace(BLOCK_END, ' '), { comment: false }).text)
}

/** Visible text of an element, with a space at element boundaries and none left before `,` `.` `)`. */
export function visibleText(node: Node): string {
  return collapse(rawVisible(node)).replace(/\s+([,.)])/g, '$1')
}

function rawVisible(node: Node): string {
  if (node instanceof TextNode) return node.text
  if (node instanceof HTMLElement) {
    const tag = node.tagName?.toLowerCase()
    if (tag === 'script' || tag === 'style') return ''
    return ` ${node.childNodes.map(rawVisible).join('')} `
  }
  return ''
}

/** Lowercase, NFKC, letters and digits only. */
export function matchKey(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
}
