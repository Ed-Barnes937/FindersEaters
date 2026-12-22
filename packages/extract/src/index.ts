import { parse, type HTMLElement } from 'node-html-parser'
import { findBlock, findPluginBlock, entriesToLines, mergeBlock } from './block.ts'
import {
  findJsonLd,
  findMicrodata,
  ingredientsOf,
  type Found,
  type RecipeNode,
} from './candidates.ts'
import { cleanString, collapse, visibleText, type Line } from './text.ts'
import { normalizeUrl, sameUrl, sourceDomain } from './url.ts'

export type { Line } from './text.ts'

/**
 * Bump when a change to this module can change what a page extracts to. Stored on the
 * capture row so a later re-extraction can tell which captures predate a fix.
 */
export const extractorVersion = 1

export type ReportWarning = 'multiple_recipes' | 'html_block_unaligned' | 'html_only'
export type UnreadableReason = 'no_recipe' | 'recipe_list' | 'too_large'

export interface ExtractedSource {
  title: string
  ingredientLines: Line[]
  method: Line[]
  yield: string | null
  times: { prepTime?: string; cookTime?: string; totalTime?: string }
}

export interface ExtractedProvenance {
  kind: 'url'
  /** The duplicate key: canonical (same registrable domain) or page URL, tidied. */
  url: string
  siteName: string
  imageUrl?: string
  sourceDomain: string
}

export type ExtractResult =
  | {
      source: ExtractedSource
      provenance: ExtractedProvenance
      report: { extractorVersion: number; warnings: ReportWarning[] }
    }
  | { unreadable: UnreadableReason }

const MAX_LINES = 200
const MAX_LINE_LENGTH = 2000

function str(v: unknown): string | undefined {
  if (typeof v === 'string') {
    const s = cleanString(v)
    return s === '' ? undefined : s
  }
  return undefined
}

function methodLines(raw: unknown): Line[] {
  const out: Line[] = []
  const add = (text: string | undefined, heading?: true) => {
    if (text) out.push(heading ? { text, heading } : { text })
  }
  const visit = (v: unknown) => {
    if (typeof v === 'string') {
      for (const part of v.replace(/<br\s*\/?>|<\/(?:p|li)>/gi, '\n').split(/\r?\n/)) add(str(part))
    } else if (Array.isArray(v)) {
      v.forEach(visit)
    } else if (typeof v === 'object' && v !== null) {
      const node = v as Record<string, unknown>
      const rawType = node['@type']
      const type = Array.isArray(rawType)
        ? rawType.join(' ')
        : typeof rawType === 'string'
          ? rawType
          : ''
      if (type.includes('HowToSection')) {
        add(str(node['name']), true)
        visit(node['itemListElement'])
      } else if (type.includes('HowToStep') || 'text' in node) {
        add(str(node['text']) ?? str(node['name']))
      } else {
        visit(node['itemListElement'])
      }
    }
  }
  visit(raw)
  return out
}

function yieldOf(raw: unknown): string | null {
  if (typeof raw === 'number') return String(raw)
  if (typeof raw === 'string') return str(raw) ?? null
  if (Array.isArray(raw)) {
    const items = raw
      .map((x) => (typeof x === 'number' ? String(x) : str(x)))
      .filter((x): x is string => !!x)
    return items.find((x) => /\p{L}/u.test(x)) ?? items[0] ?? null
  }
  return null
}

function imageOf(raw: unknown): string | undefined {
  if (typeof raw === 'string') return raw === '' ? undefined : raw
  if (Array.isArray(raw)) return raw.length > 0 ? imageOf(raw[0]) : undefined
  if (typeof raw === 'object' && raw !== null)
    return imageOf((raw as Record<string, unknown>)['url'])
  return undefined
}

function publisherName(raw: unknown): string | undefined {
  if (typeof raw === 'string') return str(raw)
  if (Array.isArray(raw)) return raw.length > 0 ? publisherName(raw[0]) : undefined
  if (typeof raw === 'object' && raw !== null) return str((raw as Record<string, unknown>)['name'])
  return undefined
}

function meta(root: HTMLElement, property: string): string | undefined {
  const v = root.querySelector(`meta[property="${property}"]`)?.getAttribute('content')
  return v === undefined ? undefined : str(v)
}

function pickCandidate(
  found: Found,
  pageUrl: string,
  warnings: ReportWarning[],
): RecipeNode | undefined {
  const [first, ...rest] = found.candidates
  if (!first) return undefined
  if (rest.length === 0) return first
  warnings.push('multiple_recipes')
  const page = normalizeUrl(pageUrl, pageUrl)
  const matches = (c: RecipeNode) =>
    [c['url'], c['@id']].some((u) => {
      if (typeof u !== 'string') return false
      try {
        return sameUrl(normalizeUrl(u, pageUrl), page)
      } catch {
        return false
      }
    })
  return found.candidates.find(matches) ?? first
}

function provenanceUrl(root: HTMLElement, pageUrl: string): string {
  const page = normalizeUrl(pageUrl, pageUrl)
  const href = root.querySelector('link[rel="canonical"]')?.getAttribute('href')
  if (href) {
    try {
      const canonical = normalizeUrl(href, pageUrl)
      if (sourceDomain(canonical) === sourceDomain(page)) return canonical
    } catch {
      // An unusable canonical link falls back to the page URL.
    }
  }
  return page
}

function tooLarge(source: ExtractedSource): boolean {
  const lines = [...source.ingredientLines, ...source.method]
  return (
    source.ingredientLines.length > MAX_LINES ||
    source.method.length > MAX_LINES ||
    lines.some((l) => l.text.length > MAX_LINE_LENGTH)
  )
}

/**
 * Pull the original recipe text and provenance out of a page's HTML. Pure: no I/O, no clock.
 * `pageUrl` must be an absolute URL (the final URL after redirects for a server fetch).
 */
export function extract(html: string, pageUrl: string): ExtractResult {
  const root = parse(html, { comment: false })
  const warnings: ReportWarning[] = []

  let found = findJsonLd(root)
  let listSeen = found.hasRecipeList
  if (found.candidates.length === 0) {
    const micro = findMicrodata(root)
    found = micro
    listSeen ||= micro.hasRecipeList
  }
  const recipe = pickCandidate(found, pageUrl, warnings)

  const url = provenanceUrl(root, pageUrl)
  const domain = sourceDomain(url)

  let source: ExtractedSource
  let image: string | undefined
  let publisher: string | undefined

  if (recipe) {
    const jsonLdLines = ingredientsOf(recipe)
    const entries = findBlock(root, jsonLdLines)
    let ingredientLines: Line[] = jsonLdLines.map((text) => ({ text }))
    if (entries) {
      const merged = mergeBlock(jsonLdLines, entries)
      if (merged) ingredientLines = merged
      else warnings.push('html_block_unaligned')
    }
    const times: ExtractedSource['times'] = {}
    for (const key of ['prepTime', 'cookTime', 'totalTime'] as const) {
      const v = str(recipe[key])
      if (v) times[key] = v
    }
    source = {
      title: str(recipe['name']) ?? fallbackTitle(root),
      ingredientLines,
      method: methodLines(recipe['recipeInstructions']),
      yield: yieldOf(recipe['recipeYield']),
      times,
    }
    image = imageOf(recipe['image'])
    publisher = publisherName(recipe['publisher'])
  } else {
    if (listSeen) return { unreadable: 'recipe_list' }
    const entries = findPluginBlock(root)
    if (!entries) return { unreadable: 'no_recipe' }
    warnings.push('html_only')
    source = {
      title: fallbackTitle(root),
      ingredientLines: entriesToLines(entries),
      method: [],
      yield: null,
      times: {},
    }
  }

  if (tooLarge(source)) return { unreadable: 'too_large' }

  const imageHref = image ?? meta(root, 'og:image')
  const provenance: ExtractedProvenance = {
    kind: 'url',
    url,
    siteName: meta(root, 'og:site_name') ?? publisher ?? domain,
    sourceDomain: domain,
  }
  const imageUrl = absoluteHttps(imageHref, pageUrl)
  if (imageUrl) provenance.imageUrl = imageUrl

  return { source, provenance, report: { extractorVersion, warnings } }
}

function fallbackTitle(root: HTMLElement): string {
  const h1 = root.querySelector('h1')
  return meta(root, 'og:title') ?? (h1 ? collapse(visibleText(h1)) : '')
}

function absoluteHttps(href: string | undefined, base: string): string | undefined {
  if (!href) return undefined
  try {
    const u = new URL(href, base)
    return u.protocol === 'https:' ? u.href : undefined
  } catch {
    return undefined
  }
}
