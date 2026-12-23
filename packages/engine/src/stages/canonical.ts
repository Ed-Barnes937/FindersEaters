import {
  unitFact,
  type KbSnapshot as Kb,
  type Measures,
  type Unit as KbUnit,
  type UnitSystem,
} from '@finders-eaters/kb/snapshot'
import type { Canonical, Quantity, Size, Unit } from '../output.ts'
import { dependsOnSystem, isKbUnit } from './unit-system.ts'

/** What stage 7 reads from the knowledge base snapshot: an ingredient's measures and typical packs. */
export type CanonicalKb = Pick<Kb, 'measures' | 'packs'>

/**
 * Stage 7's KB when there is no KB artifact (tooling only): only a pinned
 * ingredient reaches stage 7 then, and it is mass with no conversions or packs.
 */
const noKb: CanonicalKb = {
  measures: () => ({
    dimension: 'mass',
    itemName: null,
    defaultSize: null,
    setBy: null,
    itemWeights: [],
    density: undefined,
  }),
  packs: () => [],
}

/**
 * Stage 7's answer for one part: its canonical amount, no conversion path (the
 * amount is kept as written and flagged), or unknown (a unit the systems
 * disagree on meets an unknown unit system, or there is no amount to convert).
 */
export type CanonicalResult =
  { kind: 'converted'; value: Canonical } | { kind: 'no_conversion' } | { kind: 'unknown' }

/** An amount in grams, millilitres or items. */
interface Based {
  base: 'g' | 'ml' | 'count'
  min: number
  max: number
}

const UNIT_OF = { mass: 'g', volume: 'ml', count: 'count' } as const

/**
 * Stage 7, Canonicalise measure (docs/spec/engine-pipeline.md section 3,
 * docs/spec/food-knowledge-base.md section 6): the line's amount in the
 * resolved ingredient's canonical measure (g, ml or a count). The amount goes
 * to grams, millilitres or items first: a mass or volume unit by the unit
 * facts of the recipe's unit system, a pack unit by the pack size the line
 * states ("2 x 400g cans" is 800 g), a bare count or the ingredient's item
 * noun as items, a unit that names an item weight ("clove") by that weight,
 * then a pack unit by the ingredient's typical pack. It then reaches the
 * canonical measure by the density and the item weights (a size word picks
 * its own weight, otherwise the default size). A two-measure expression
 * converts when both measures do (docs/spec/scaling.md section 5). With no KB
 * the ingredient is mass with no conversions.
 */
export function canonicalOf(
  quantity: Quantity | null,
  unit: Unit | null,
  size: Size | null,
  system: UnitSystem | null,
  ingredient: string,
  knowledge: CanonicalKb | null,
): CanonicalResult {
  const kb = knowledge ?? noKb
  // A unit with no amount is one of it ("handful of basil"); no amount and no unit is nothing to convert.
  const amount = quantity ?? (unit ? { min: 1, max: 1 } : null)
  if (!amount) return { kind: 'unknown' }
  const measures = kb.measures(ingredient)
  const target = measures.dimension
  const sizeWord = size && !size.pack ? size.text.toLowerCase() : null

  const byFacts = (value: { min: number; max: number }, id: KbUnit): Based | 'unknown' => {
    if (dependsOnSystem(id) && system === null) return 'unknown'
    const fact = unitFact(id, system ?? 'uk')
    const base = fact.dimension === 'mass' ? 'g' : 'ml'
    return { base, min: value.min * fact.base, max: value.max * fact.base }
  }
  /** One measure in grams, millilitres or items; null when nothing converts it. */
  const based = (
    value: { min: number; max: number },
    id: string | null,
    statedPack: Size['pack'],
  ): Based | 'unknown' | null => {
    if (id === null) return { base: 'count', ...value }
    if (isKbUnit(id)) return byFacts(value, id)
    if (statedPack?.unit && isKbUnit(statedPack.unit)) {
      const pack = byFacts(statedPack, statedPack.unit)
      if (pack === 'unknown') return pack
      return { ...pack, min: value.min * pack.min, max: value.max * pack.max }
    }
    // The ingredient's own item counts as items for a count ingredient; otherwise a weight the unit names wins.
    const isItem = id === measures.itemName?.trim().toLowerCase()
    if (isItem && target === 'count') return { base: 'count', ...value }
    const weight = measures.itemWeights.find((w) => w.name.toLowerCase() === id)
    if (weight) return { base: 'g', min: value.min * weight.grams, max: value.max * weight.grams }
    if (isItem) return { base: 'count', ...value }
    const typical = kb.packs(ingredient).find((p) => p.noun === id)
    if (!typical) return null
    return { base: typical.unit, min: value.min * typical.amount, max: value.max * typical.amount }
  }
  const toTarget = (from: Based | 'unknown' | null) =>
    from === null || from === 'unknown' ? from : inCanonical(from, target, measures, sizeWord)

  const first = toTarget(based(amount, unit?.id ?? null, size?.pack ?? null))
  const arithmetic = quantity?.arithmetic
  const second = arithmetic
    ? toTarget(based(arithmetic.second, arithmetic.second.unit, null))
    : null
  if (first === 'unknown' || second === 'unknown') return { kind: 'unknown' }
  if (!first || (arithmetic && !second)) return { kind: 'no_conversion' }

  // A minus pairs the ends crosswise: the least is the least first less the most taken away.
  const [min, max] = !second
    ? [first.min, first.max]
    : arithmetic?.operator === 'plus'
      ? [first.min + second.min, first.max + second.max]
      : [first.min - second.max, first.max - second.min]
  const value = {
    dimension: target,
    unit: UNIT_OF[target],
    min: Math.max(0, min),
    max: Math.max(0, max),
  }
  return { kind: 'converted', value }
}

/** Grams, millilitres or items to the canonical dimension by density and item weights; null when no path. */
function inCanonical(
  from: Based,
  target: Measures['dimension'],
  measures: Measures,
  sizeWord: string | null,
): { min: number; max: number } | null {
  const density = measures.density?.gramsPerMl
  const sized = sizeWord && measures.itemWeights.find((w) => w.name.toLowerCase() === sizeWord)
  const itemGrams = (sized || measures.itemWeights[0])?.grams
  const defaultGrams = measures.itemWeights[0]?.grams
  const convert = (value: number): number | null => {
    if (from.base === UNIT_OF[target]) return value
    const perUnit = from.base === 'g' ? 1 : from.base === 'ml' ? density : itemGrams
    if (perUnit === undefined) return null
    const grams = value * perUnit
    if (target === 'mass') return grams
    if (target === 'volume') return density ? grams / density : null
    return defaultGrams ? grams / defaultGrams : null
  }
  const min = convert(from.min)
  const max = convert(from.max)
  return min === null || max === null ? null : { min, max }
}
