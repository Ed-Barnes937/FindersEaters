// Fixtures for the shopping tests: a small fake knowledge base and recipes built
// from engine output lines, so tests read as the recipes they cover.
import type { Line } from '@finders-eaters/engine/output'
import { line, plain, type Spec } from '@finders-eaters/scale/testing'
import type { ListKb, ListRecipe, PlanItem } from './types.ts'

export interface FakeIngredient {
  name: string
  parent?: string
  aisle?: string
  dimension?: 'mass' | 'volume' | 'count'
  itemName?: string
  weights?: number[]
  density?: number
  packs?: { noun: string; amount: number; unit: 'g' | 'ml' | 'count' }[]
  wholeOnly?: boolean
  seasoning?: boolean
  replacedBy?: string
}

const rule = <T>(value: T) => ({ source: 'rule' as const, value })

export const ingredients: Record<string, FakeIngredient> = {
  onion: {
    name: 'Onion',
    aisle: 'fruit-and-veg',
    dimension: 'count',
    itemName: 'onion',
    weights: [150],
  },
  garlic: {
    name: 'Garlic',
    aisle: 'fruit-and-veg',
    dimension: 'count',
    itemName: 'clove',
    weights: [3],
  },
  egg: {
    name: 'Egg',
    aisle: 'dairy-and-eggs',
    dimension: 'count',
    itemName: 'egg',
    weights: [60],
    wholeOnly: true,
  },
  flour: { name: 'Plain flour', aisle: 'cupboard', density: 0.5 },
  tomatoes: {
    name: 'Chopped tomatoes',
    aisle: 'cupboard',
    packs: [{ noun: 'tin', amount: 400, unit: 'g' }],
  },
  coriander: {
    name: 'Coriander',
    aisle: 'fruit-and-veg',
    packs: [{ noun: 'pack', amount: 30, unit: 'g' }],
  },
  stock: { name: 'Stock', aisle: 'cupboard', dimension: 'volume' },
  tomato: { name: 'Tomato', dimension: 'count', itemName: 'tomato', weights: [100] },
  potato: { name: 'Potato', dimension: 'count', itemName: 'potato', weights: [200] },
  cherry: { name: 'Cherry', dimension: 'count', itemName: 'cherry', weights: [8] },
  'chopped-tomatoes': { name: 'Chopped tomatoes', dimension: 'count', weights: [100] },
  noodle: { name: 'Noodle', aisle: 'cupboard' },
  bread: { name: 'Bread', aisle: 'bakery' },
  rice: { name: 'Rice', aisle: 'cupboard' },
  basmati: { name: 'Basmati rice', parent: 'rice' },
  pasta: { name: 'Pasta', aisle: 'cupboard' },
  oil: { name: 'Oil', aisle: 'oils-sauces-and-condiments', dimension: 'volume' },
  'olive-oil': { name: 'Olive oil', parent: 'oil', dimension: 'volume' },
  evoo: { name: 'Extra virgin olive oil', parent: 'olive-oil', dimension: 'volume' },
  'sesame-oil': { name: 'Sesame oil', parent: 'oil', dimension: 'volume' },
  cheese: { name: 'Cheese', aisle: 'dairy-and-eggs' },
  cheddar: { name: 'Cheddar', parent: 'cheese' },
  butter: { name: 'Butter', aisle: 'dairy-and-eggs' },
  margarine: { name: 'Margarine', aisle: 'dairy-and-eggs' },
  'chilli-powder': { name: 'Chilli powder', aisle: 'spices-and-seasonings', seasoning: true },
  kashmiri: { name: 'Kashmiri chilli powder', parent: 'chilli-powder' },
  salt: { name: 'Salt', aisle: 'spices-and-seasonings', seasoning: true },
  mystery: { name: 'Mystery' },
  'old-onion': { name: 'Old onion', replacedBy: 'onion' },
}

const idOf = (id: string): string => ingredients[id]?.replacedBy ?? id

/** Walks a property up the "is a" chain, nearest first. */
function inherit<T>(id: string, pick: (i: FakeIngredient) => T | undefined): T | undefined {
  for (let at: string | undefined = id; at; at = ingredients[at]?.parent) {
    const entry = ingredients[at]
    const found = entry ? pick(entry) : undefined
    if (found !== undefined) return found
  }
  return undefined
}

const get = (id: string): FakeIngredient => {
  const found = ingredients[id]
  if (!found) throw new Error(`unknown ingredient ${id}`)
  return found
}

export const kb: ListKb = {
  ingredient: (id) => ({ displayName: get(id).name }),
  live: (id) => ({ id: idOf(id) }),
  bySlug: (slug) => (ingredients[slug] ? { id: slug } : undefined),
  isA: (id, ancestor) => {
    for (let at: string | undefined = id; at; at = ingredients[at]?.parent) {
      if (at === ancestor) return true
    }
    return false
  },
  aisle: (id) => inherit(id, (i) => i.aisle) ?? null,
  wholeOnly: (id) => inherit(id, (i) => i.wholeOnly) ?? false,
  seasoning: (id) => inherit(id, (i) => i.seasoning) ?? false,
  packs: (id) => (get(id).packs ?? []).map((p) => ({ ...p, quality: 'estimate' as const })),
  measures: (id) => {
    const i = get(id)
    return {
      dimension: i.dimension ?? 'mass',
      itemName: i.itemName ?? null,
      defaultSize: null,
      setBy: null,
      itemWeights: (i.weights ?? []).map((grams, n) => ({
        name: i.itemName ?? 'item',
        grams,
        isDefault: n === 0,
        quality: 'estimate' as const,
      })),
      density: i.density ? { gramsPerMl: i.density, quality: 'estimate' as const } : undefined,
    }
  },
}

/** One part of a test line. */
export interface P {
  /** The amount spec; absent for an unquantified part. */
  spec?: Spec
  /** The ingredient id the part resolved to; absent for unresolved. */
  id?: string
  /** The ingredient words as written. */
  text?: string
  note?: string
  optional?: boolean
}

export interface L {
  text: string
  parts: P[]
  alternatives?: boolean
  header?: boolean
}

const TEMPLATE = line(0, '1', [{ qty: '1', min: 1 }]).parts[0]!

export function recipe(
  id: string,
  title: string,
  servings: number | null,
  lines: L[],
  carbs: string[] = [],
): ListRecipe {
  const built: Line[] = lines.map((l, i) => {
    if (l.header) return plain(i, 'header')
    const specced = l.parts.filter((p) => p.spec)
    const base = line(
      i,
      l.text,
      specced.map((p) => p.spec!),
    )
    const parts = l.parts.map((p, n) => {
      const quantified = base.parts.find((_, k) => specced[k] === p)
      const part = quantified ?? {
        ...TEMPLATE,
        index: n,
        kind: rule('unquantified' as const),
        quantity: rule(null),
        unit: rule(null),
        canonical: { source: null, value: null } as const,
      }
      return {
        ...part,
        index: n,
        ingredient: p.text
          ? rule({ text: p.text, span: [0, p.text.length] as [number, number] })
          : part.ingredient,
        note: p.note
          ? rule({ text: p.note, span: [0, p.note.length] as [number, number] })
          : part.note,
        optional: rule(p.optional === true),
      }
    })
    return {
      ...base,
      split: rule(
        l.alternatives
          ? ('alternatives' as const)
          : l.parts.length > 1
            ? ('compound' as const)
            : ('single' as const),
      ),
      parts,
    }
  })
  return {
    id,
    title,
    servings,
    unitSystem: 'uk',
    text: lines.map((l) => l.text),
    lines: built,
    carbs,
    ingredient: (lineIndex, partIndex) => lines[lineIndex]?.parts[partIndex]?.id ?? null,
  }
}

export const item = (
  id: string,
  recipeId: string,
  servings: number | null = null,
  date: string | null = null,
): PlanItem => ({ id, recipeId, servings, date })

export const g = (qty: string, min: number): Spec => ({ qty, min, unit: { text: 'g', id: 'g' } })
export const count = (qty: string, min: number, max?: number): Spec => ({ qty, min, max })
export const unit = (qty: string, min: number, text: string, id = text): Spec => ({
  qty,
  min,
  unit: { text, id },
})
