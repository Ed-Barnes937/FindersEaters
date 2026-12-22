import { HTMLElement } from 'node-html-parser'
import { cleanString, visibleText } from './text.ts'

/** A schema.org Recipe as a plain object (JSON-LD shape), whichever markup it came from. */
export type RecipeNode = Record<string, unknown>

export interface Found {
  candidates: RecipeNode[]
  hasRecipeList: boolean
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function hasType(node: Record<string, unknown>, name: string): boolean {
  const raw = node['@type']
  const types = Array.isArray(raw) ? raw : [raw]
  return types.some(
    (t) =>
      typeof t === 'string' && (t === name || t.endsWith(`/${name}`) || t.endsWith(`:${name}`)),
  )
}

export function ingredientsOf(node: RecipeNode): string[] {
  const raw = node['recipeIngredient'] ?? node['ingredients']
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : []
  return list
    .filter((x): x is string => typeof x === 'string')
    .map(cleanString)
    .filter((x) => x !== '')
}

function walkJsonLd(value: unknown, recipes: RecipeNode[], counters: { lists: number }): void {
  if (Array.isArray(value)) {
    for (const v of value) walkJsonLd(v, recipes, counters)
    return
  }
  if (!isObject(value)) return
  if (hasType(value, 'Recipe')) recipes.push(value)
  // Judgement call: any ItemList of 2+ elements counts as a recipe list; no seed-site evidence either way.
  if (hasType(value, 'ItemList')) {
    const els = value['itemListElement']
    if (Array.isArray(els) && els.length >= 2) counters.lists++
  }
  walkJsonLd(value['@graph'], recipes, counters)
  walkJsonLd(value['mainEntity'], recipes, counters)
}

export function findJsonLd(root: HTMLElement): Found {
  const recipes: RecipeNode[] = []
  const counters = { lists: 0 }
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      walkJsonLd(JSON.parse(script.rawText), recipes, counters)
    } catch {
      // A malformed block is skipped on its own.
    }
  }
  return {
    candidates: recipes.filter((r) => ingredientsOf(r).length > 0),
    hasRecipeList: counters.lists > 0,
  }
}

const INGREDIENT_PROPS = ['recipeIngredient', 'ingredients']

export function isIngredientProp(el: HTMLElement): boolean {
  const p = el.getAttribute('itemprop')
  return p !== undefined && INGREDIENT_PROPS.includes(p)
}

function itemtypeMatches(el: HTMLElement, name: string): boolean {
  return new RegExp(`schema\\.org/${name}\\b`).test(el.getAttribute('itemtype') ?? '')
}

function owner(el: HTMLElement): HTMLElement | null {
  let cur: HTMLElement | null = el.parentNode
  while (cur && cur.getAttribute && cur.getAttribute('itemscope') === undefined) {
    cur = cur.parentNode
  }
  return cur
}

function propValue(el: HTMLElement): string {
  const tag = el.tagName.toLowerCase()
  if (tag === 'meta') return el.getAttribute('content') ?? ''
  if (tag === 'time') return el.getAttribute('datetime') ?? visibleText(el)
  if (tag === 'img' || tag === 'source') return el.getAttribute('src') ?? ''
  if (tag === 'a' || tag === 'link') return el.getAttribute('href') ?? visibleText(el)
  return visibleText(el)
}

function microdataRecipe(scope: HTMLElement): RecipeNode {
  const props = scope.querySelectorAll('[itemprop]').filter((p) => owner(p) === scope)
  const values = (name: string) => props.filter((p) => p.getAttribute('itemprop') === name)
  const first = (name: string) => {
    const el = values(name)[0]
    return el ? propValue(el) : undefined
  }
  const instructions: string[] = []
  for (const el of values('recipeInstructions')) {
    const items = el.querySelectorAll('li')
    if (items.length > 0) instructions.push(...items.map(visibleText))
    else instructions.push(...el.rawText.split(/\r?\n/))
  }
  const node: RecipeNode = {
    '@type': 'Recipe',
    name: first('name'),
    url: first('url'),
    recipeIngredient: props.filter(isIngredientProp).map(propValue),
    recipeInstructions: instructions,
    recipeYield: first('recipeYield'),
    prepTime: first('prepTime'),
    cookTime: first('cookTime'),
    totalTime: first('totalTime'),
    image: first('image'),
  }
  const publisher = props.find((p) => p.getAttribute('itemprop') === 'publisher')
  if (publisher) {
    const name = publisher.querySelector('[itemprop="name"]')
    node['publisher'] = { name: name ? propValue(name) : propValue(publisher) }
  }
  return node
}

export function findMicrodata(root: HTMLElement): Found {
  const scopes = root.querySelectorAll('[itemtype]')
  const recipes = scopes.filter((s) => itemtypeMatches(s, 'Recipe')).map(microdataRecipe)
  const lists = scopes.filter(
    (s) =>
      itemtypeMatches(s, 'ItemList') &&
      s.querySelectorAll('[itemprop="itemListElement"]').length >= 2,
  )
  return {
    candidates: recipes.filter((r) => ingredientsOf(r).length > 0),
    hasRecipeList: lists.length > 0,
  }
}
