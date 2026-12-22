import { HTMLElement } from 'node-html-parser'
import { isIngredientProp } from './candidates.ts'
import { matchKey, visibleText, type Line } from './text.ts'

export type BlockEntry = { kind: 'item' | 'heading'; text: string }

const HEADING_TAGS = new Set(['h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'p'])
const HEADING_CLASS = /group-name|list-heading|ingredients?-heading/i
const BLOCK_TITLE = /^ingredients?:?$/i

function isHeadingEl(el: HTMLElement): boolean {
  const tag = el.tagName.toLowerCase()
  if (!HEADING_TAGS.has(tag) && !HEADING_CLASS.test(el.getAttribute('class') ?? '')) return false
  return el.querySelector('li') === null
}

/** The container's items (`li` or microdata ingredient elements) and headings between them, in order. */
export function linearize(container: HTMLElement): BlockEntry[] {
  const out: BlockEntry[] = []
  const walk = (el: HTMLElement) => {
    for (const child of el.childNodes) {
      if (!(child instanceof HTMLElement)) continue
      const tag = child.tagName.toLowerCase()
      if (tag === 'script' || tag === 'style') continue
      if (tag === 'li' || (isIngredientProp(child) && child.querySelector('li') === null)) {
        const text = visibleText(child)
        if (text !== '') out.push({ kind: 'item', text })
      } else if (isHeadingEl(child)) {
        const text = visibleText(child)
        if (text !== '' && text.length <= 80 && !/\d/.test(text) && !BLOCK_TITLE.test(text)) {
          out.push({ kind: 'heading', text })
        }
      } else {
        walk(child)
      }
    }
  }
  walk(container)
  return out
}

function lowestCommonAncestor(els: HTMLElement[]): HTMLElement | null {
  const first = els[0]
  if (!first) return null
  const within = (el: HTMLElement, ancestor: HTMLElement): boolean => {
    for (let cur: HTMLElement | null = el; cur; cur = cur.parentNode)
      if (cur === ancestor) return true
    return false
  }
  let cur: HTMLElement | null = first.parentNode
  while (cur) {
    const candidate: HTMLElement = cur
    if (els.every((e) => within(e, candidate))) return candidate
    cur = cur.parentNode
  }
  return null
}

/** Known recipe-plugin markup, recognised by structure. */
function pluginBlock(root: HTMLElement): HTMLElement | null {
  for (const sel of [
    '.wprm-recipe-ingredients-container',
    '.tasty-recipes-ingredients',
    '.mv-create-ingredients',
  ]) {
    const el = root.querySelector(sel)
    if (el) return el
  }
  const group = root.querySelector('.wprm-recipe-ingredient-group')
  if (group?.parentNode) return group.parentNode
  const props = root.querySelectorAll('[itemprop]').filter(isIngredientProp)
  return lowestCommonAncestor(props)
}

/** Greedy in-order count of `keys` found as a subsequence of `haystack`. */
function matchedInOrder(keys: string[], haystack: string[]): number {
  let at = 0
  let matched = 0
  for (const key of keys) {
    let i = at
    while (i < haystack.length && haystack[i] !== key) i++
    if (i === haystack.length) continue
    matched++
    at = i + 1
  }
  return matched
}

function genericBlock(root: HTMLElement, keys: string[]): HTMLElement | null {
  const need = Math.ceil(keys.length * 0.8)
  const byAncestor = new Map<HTMLElement, HTMLElement[]>()
  for (const li of root.querySelectorAll('li')) {
    let cur: HTMLElement | null = li.parentNode
    while (cur && cur.tagName) {
      const list = byAncestor.get(cur)
      if (list) list.push(li)
      else byAncestor.set(cur, [li])
      cur = cur.parentNode
    }
  }
  let best: HTMLElement | null = null
  let bestSize = Infinity
  for (const [el, lis] of byAncestor) {
    if (lis.length < need) continue
    if (
      matchedInOrder(
        keys,
        lis.map((li) => matchKey(visibleText(li))),
      ) < need
    )
      continue
    const size = el.querySelectorAll('*').length
    if (size < bestSize) {
      best = el
      bestSize = size
    }
  }
  return best
}

export function findBlock(root: HTMLElement, lines: string[]): BlockEntry[] | null {
  const container = pluginBlock(root) ?? genericBlock(root, lines.map(matchKey))
  if (!container) return null
  const entries = linearize(container)
  return entries.some((e) => e.kind === 'item') ? entries : null
}

export function findPluginBlock(root: HTMLElement): BlockEntry[] | null {
  const container = pluginBlock(root)
  if (!container) return null
  const entries = linearize(container)
  return entries.some((e) => e.kind === 'item') ? entries : null
}

export function entriesToLines(entries: BlockEntry[]): Line[] {
  const out: Line[] = []
  let heading: string | null = null
  for (const e of entries) {
    if (e.kind === 'heading') heading = e.text
    else {
      if (heading !== null) out.push({ text: heading, heading: true })
      heading = null
      out.push({ text: e.text })
    }
  }
  return out
}

/**
 * All-or-nothing merge. Returns the HTML texts (with headings) when every JSON-LD line
 * matches an HTML item in order, else null so the caller keeps the JSON-LD lines.
 */
export function mergeBlock(lines: string[], entries: BlockEntry[]): Line[] | null {
  const items = entries.filter((e) => e.kind === 'item')
  const itemKeys = items.map((e) => matchKey(e.text))
  const chosen = new Set<BlockEntry>()
  let at = 0
  for (const line of lines) {
    const key = matchKey(line)
    let i = at
    while (i < items.length && itemKeys[i] !== key) i++
    const item = items[i]
    if (!item) return null
    chosen.add(item)
    at = i + 1
  }
  return entriesToLines(entries.filter((e) => e.kind === 'heading' || chosen.has(e)))
}
