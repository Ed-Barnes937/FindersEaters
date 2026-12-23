// Amount groups: what an item needs, summed exactly per group, and how a group
// set is shown (docs/spec/shopping-list.md section 4, display units in
// docs/spec/v0.1.md section 17.1). Pure.
import { unitFact, type Unit, type UnitSystem } from '@finders-eaters/kb/snapshot'
import type { ListKb } from './types.ts'

/** One as-written group: amounts with no conversion path, summed in their own unit ('' is no unit). */
export interface WrittenGroup {
  unit: string
  amount: number
}

/** What an item needs: the canonical group, one group per as-written unit, and the some flag. */
export interface AmountGroups {
  /** In the ingredient's canonical measure (g, ml or count); null when no amount converted. */
  canonical: number | null
  written: WrittenGroup[]
  some: boolean
}

export const emptyGroups = (): AmountGroups => ({ canonical: null, written: [], some: false })

/** One amount a line adds: to the canonical group or to an as-written unit's group. */
export type Piece = { canonical: number } | { unit: string; amount: number }

export function addPiece(groups: AmountGroups, piece: Piece): void {
  if ('canonical' in piece) {
    groups.canonical = (groups.canonical ?? 0) + piece.canonical
    return
  }
  const existing = groups.written.find((w) => w.unit === piece.unit)
  if (existing) existing.amount += piece.amount
  else groups.written.push({ unit: piece.unit, amount: piece.amount })
}

export function mergeGroups(into: AmountGroups, from: AmountGroups): void {
  if (from.canonical !== null) addPiece(into, { canonical: from.canonical })
  for (const w of from.written) addPiece(into, w)
  if (from.some) into.some = true
}

export const cloneGroups = (g: AmountGroups): AmountGroups => ({
  canonical: g.canonical,
  written: g.written.map((w) => ({ ...w })),
  some: g.some,
})

const EPS = 1e-9

/** True when `now` needs more than `was` (shopping-list.md section 8, "Exceeds"). */
export function exceeds(now: AmountGroups, was: AmountGroups): boolean {
  if (now.canonical !== null && now.canonical > (was.canonical ?? 0) + EPS) return true
  for (const w of now.written) {
    const before = was.written.find((x) => x.unit === w.unit)
    if (!before || w.amount > before.amount + EPS) return true
  }
  const wasOnlySome = was.canonical === null && was.written.length === 0 && was.some
  const nowQuantified = now.canonical !== null || now.written.length > 0
  return wasOnlySome && nowQuantified
}

// ---------------------------------------------------------------------------
// Conversion to the canonical measure

const MASS_UNITS = new Set(['g', 'kg', 'oz', 'lb'])
const VOLUME_UNITS = new Set(['ml', 'l', 'tsp', 'tbsp', 'cup', 'fl_oz', 'pint'])
const isMeasuring = (unit: string) => MASS_UNITS.has(unit) || VOLUME_UNITS.has(unit)

export interface Measure {
  amount: number
  /** A unit id; null for a bare count ("3 onions"). */
  unit: string | null
}

export interface ConvertContext {
  kb: ListKb
  system: UnitSystem
  /** The resolved ingredient; null for an unresolved line, which never converts. */
  ingredient: string | null
  /** A pack size the line itself states ("1 x 400g tin"): per pack, in a measuring unit. */
  statedPack: Measure | null
}

type Base = 'g' | 'ml' | 'count'
export type Target = 'mass' | 'volume' | 'count'

/** The value in grams, millilitres or a count, to the target dimension; null when no path. */
function fromBase(
  value: number,
  base: Base,
  id: string,
  target: Target,
  kb: ListKb,
): number | null {
  const m = kb.measures(id)
  const grams = (): number | null => {
    if (base === 'g') return value
    if (base === 'ml') return m.density ? value * m.density.gramsPerMl : null
    const w = m.itemWeights[0]
    return w ? value * w.grams : null
  }
  if (target === 'mass') return grams()
  if (target === 'volume') {
    if (base === 'ml') return value
    const g = grams()
    return g !== null && m.density ? g / m.density.gramsPerMl : null
  }
  if (base === 'count') return value
  const g = grams()
  const w = m.itemWeights[0]
  return g !== null && w ? g / w.grams : null
}

/** The measure in the ingredient's canonical measure, or null when it has no conversion path. */
export function toCanonical(measure: Measure, ctx: ConvertContext): number | null {
  const { ingredient: id, kb } = ctx
  if (id === null) return null
  const m = kb.measures(id)
  const target: Target = m.dimension
  const unit = measure.unit
  if (unit !== null && isMeasuring(unit)) {
    const fact = unitFact(unit as Unit, ctx.system)
    return fromBase(
      measure.amount * fact.base,
      fact.dimension === 'mass' ? 'g' : 'ml',
      id,
      target,
      kb,
    )
  }
  if (unit === null || unit === normaliseNoun(m.itemName)) {
    return fromBase(measure.amount, 'count', id, target, kb)
  }
  // A pack or other counted noun: the line's stated pack size, else the typical pack.
  if (ctx.statedPack?.unit && isMeasuring(ctx.statedPack.unit)) {
    const fact = unitFact(ctx.statedPack.unit as Unit, ctx.system)
    const base = measure.amount * ctx.statedPack.amount * fact.base
    return fromBase(base, fact.dimension === 'mass' ? 'g' : 'ml', id, target, kb)
  }
  const pack = kb.packs(id).find((p) => p.noun === unit)
  if (pack) return fromBase(measure.amount * pack.amount, pack.unit, id, target, kb)
  return null
}

const normaliseNoun = (noun: string | null) => (noun ? noun.trim().toLowerCase() : null)

/** The unit dimension of a measuring unit, for arithmetic quantities; null for a count-like unit. */
export function dimensionOf(unit: string | null): 'mass' | 'volume' | null {
  if (unit === null) return null
  if (MASS_UNITS.has(unit)) return 'mass'
  if (VOLUME_UNITS.has(unit)) return 'volume'
  return null
}

// ---------------------------------------------------------------------------
// Display

const ceilTo = (value: number, step: number) => Math.ceil(value / step - EPS) * step

const trim = (n: number, places: number) => n.toFixed(places).replace(/\.0+$/, '')

/** A g or ml amount rounded up per the table, shown with the kg or l step-up. */
function metric(value: number, small: 'g' | 'ml'): string {
  const rounded = value < 10 ? ceilTo(value, 1) : value < 100 ? ceilTo(value, 5) : ceilTo(value, 10)
  if (rounded >= 1000 || value >= 1000) {
    const big = small === 'g' ? 'kg' : 'l'
    return `${trim(ceilTo(value / 1000, 0.1), 1)} ${big}`
  }
  return `${rounded} ${small}`
}

const INVARIANT = new Set(['g', 'kg', 'ml', 'l', 'oz', 'lb', 'tsp', 'tbsp', 'fl_oz', '', 'cup'])
const UNIT_WORD: Record<string, string> = { fl_oz: 'fl oz' }

/** The plural of a count noun; a noun already ending in "s" ("chopped tomatoes") stays as it is. */
function pluralOf(word: string): string {
  if (/(ch|sh|x|z)$/.test(word)) return `${word}es`
  if (word.endsWith('s')) return word
  if (/[^aeiou]o$/.test(word)) return `${word}es`
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`
  return `${word}s`
}

/** The count noun for an amount: "onion" for 1, "onions" otherwise. */
const countNoun = (noun: string, amount: number) => (amount === 1 ? noun : pluralOf(noun))

function writtenText(w: WrittenGroup): string {
  if (w.unit === 'g' || w.unit === 'ml') return metric(w.amount, w.unit)
  if (w.unit === 'kg' || w.unit === 'l')
    return metric(w.amount * 1000, w.unit === 'kg' ? 'g' : 'ml')
  const rounded = w.amount < 3 ? ceilTo(w.amount, 0.5) : ceilTo(w.amount, 1)
  if (w.unit === '') return trim(rounded, 1)
  const word = UNIT_WORD[w.unit] ?? w.unit
  // Cups take a plural ("1.5 cups"), spoons do not ("4 tbsp").
  const shown =
    w.unit === 'cup'
      ? countNoun(word, rounded)
      : INVARIANT.has(w.unit)
        ? word
        : countNoun(word, rounded)
  return `${trim(rounded, 1)} ${shown}`
}

export interface DisplayContext {
  dimension: Target | null
  /** The singular count noun ("onion"); used when the canonical group is a count. */
  noun: string
}

function canonicalText(amount: number, ctx: DisplayContext): string {
  if (ctx.dimension === 'mass') return metric(amount, 'g')
  if (ctx.dimension === 'volume') return metric(amount, 'ml')
  const n = ceilTo(amount, 1)
  return `${n} ${countNoun(ctx.noun, n)}`
}

/**
 * The amount text: the canonical group, then as-written groups in first-seen
 * order, then "some", joined with " + ". "Some" alone is no amount (null),
 * unless `someAlone` asks for it (the "was" badge).
 */
export function amountText(
  groups: AmountGroups,
  ctx: DisplayContext,
  someAlone = false,
): string | null {
  const parts: string[] = []
  if (groups.canonical !== null) parts.push(canonicalText(groups.canonical, ctx))
  for (const w of groups.written) parts.push(writtenText(w))
  if (parts.length === 0) return groups.some && someAlone ? 'some' : null
  if (groups.some) parts.push('some')
  return parts.join(' + ')
}

/** The pack hint ("2 tins"): packs needed, rounded up; null without a pack in the canonical measure. */
export function packHint(
  groups: AmountGroups,
  ingredient: string | null,
  kb: ListKb,
): string | null {
  if (ingredient === null || groups.canonical === null) return null
  const dimension = kb.measures(ingredient).dimension
  const unit = dimension === 'mass' ? 'g' : dimension === 'volume' ? 'ml' : 'count'
  const pack = kb.packs(ingredient).find((p) => p.unit === unit)
  if (!pack || !(pack.amount > 0)) return null
  const needed = Math.max(1, ceilTo(groups.canonical / pack.amount, 1))
  return `${needed} ${countNoun(pack.noun, needed)}`
}
