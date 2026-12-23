import type { Line, Measure, Part } from '@finders-eaters/engine/output'
import type { KbSnapshot, UnitSystem } from '@finders-eaters/kb/snapshot'
import {
  displayMeasure,
  factorLabel,
  formatDecimal,
  formatKitchen,
  roundHalfUp,
  roundKitchen,
} from './rounding.ts'

/** What `scale` needs of the knowledge base: the whole-only and seasoning flags and pack sizes. */
export type ScaleKb = Pick<KbSnapshot, 'wholeOnly' | 'seasoning' | 'packs'>

/**
 * A recipe as `scale` reads it: the engine output's lines, the source text each
 * line index points at, and the ingredient each part resolved to. Resolution is
 * not in the engine output document yet, so the caller supplies it.
 */
export interface ScaleRecipe {
  /** The recipe's servings in its yield kind; null when unknown (always scales at factor 1). */
  servings: number | null
  unitSystem: UnitSystem
  /** The original line text, indexed by `Line.index`. */
  text: readonly string[]
  lines: readonly Line[]
  /** The ingredient id a part resolved to; null or missing when unresolved. */
  ingredient?: (lineIndex: number, partIndex: number) => string | null
}

export interface ScaledMeasure {
  min: number
  max: number
  unit: string | null
}

export interface ScaledAmount extends ScaledMeasure {
  alternative: (ScaledMeasure & { unit: string }) | null
  arithmetic: { operator: 'plus' | 'minus'; second: ScaledMeasure } | null
}

/** A scaling note as data: its kind and the words to show (scaling.md section 6). */
export interface ScalingNote {
  kind: 'whole_only' | 'part_pack' | 'seasoning' | 'times_and_sizes'
  text: string
}

export interface ScaledPart {
  index: number
  /** Null when the part has no quantity. */
  amount: ScaledAmount | null
  /** The one number shopping consumes; null for no quantity and for an arithmetic quantity. */
  use: { amount: number; unit: string | null } | null
  /** A muted metric equivalent such as "(125 g)", for a line in cups, oz, lb, fl oz, pints or an Australian tbsp. */
  hint: string | null
  notes: ScalingNote[]
}

export interface ScaledLine {
  index: number
  /** The line to show: the original at factor 1, else with its quantities replaced. */
  text: string
  parts: ScaledPart[]
}

export interface ScaledRecipe {
  factor: number
  /** True when the factor is not 1. */
  scaled: boolean
  /** "×2", "×½", "×1.5"; null at factor 1. */
  factorLabel: string | null
  /** The recipe-level times-and-sizes note; null at factor 1. */
  note: ScalingNote | null
  lines: ScaledLine[]
}

const EPS = 1e-9

/** The factor: target over servings; 1 for an as-written target or unknown servings. */
export function scaleFactor(servings: number | null, target: number | null): number {
  if (target !== null && !(Number.isFinite(target) && target > 0)) {
    throw new RangeError(`target servings must be a positive number, got ${target}`)
  }
  if (target === null || servings === null || !(servings > 0)) return 1
  return target / servings
}

/** Mass and volume unit ids: a line in any other unit (or none) is a count. */
const MEASURING_UNITS = new Set([
  'g',
  'kg',
  'oz',
  'lb',
  'ml',
  'l',
  'tsp',
  'tbsp',
  'cup',
  'fl_oz',
  'pint',
])

/** Count-like units whose written word takes a plural: "1 tin", "2 tins". */
const PLURAL_UNITS = new Set([
  'clove',
  'tin',
  'can',
  'jar',
  'pack',
  'packet',
  'carton',
  'bag',
  'block',
  'sachet',
  'bunch',
  'handful',
  'knob',
  'pinch',
  'stick',
  'pod',
  'slice',
  'piece',
  'sprig',
  'head',
  'stalk',
  'cup',
  'pint',
  'tbsp',
  'tsp',
])
/**
 * The singular word to pluralise per unit id, where it is not the id itself. The
 * abbreviations "tbsp" and "tsp" never match, so only the long forms pluralise.
 */
const PLURAL_WORD: Record<string, string> = { tbsp: 'tablespoon', tsp: 'teaspoon' }
const pluralOf = (word: string) => (/(ch|sh|s|x)$/.test(word) ? `${word}es` : `${word}s`)

/** `word` with the first letter's case taken from `like`. */
const matchCase = (word: string, like: string) =>
  like[0] !== like[0]?.toLowerCase() ? word.charAt(0).toUpperCase() + word.slice(1) : word

/** Pack units (scaling.md section 6): a count of these that is not whole is a part pack. */
const PACK_UNITS = new Set([
  'tin',
  'can',
  'jar',
  'pack',
  'carton',
  'packet',
  'bag',
  'block',
  'sachet',
])

/** "Part tin - keep the rest": tins, cans and jars by name, every other pack as "pack". */
const partPackText = (unitId: string) =>
  `Part ${['tin', 'can', 'jar'].includes(unitId) ? unitId : 'pack'} - keep the rest`

const SEASONING_ABOVE = 1.5
const SEASONING_TEXT = 'Strong flavour - start with less and add to taste'

/** A pack's weight or volume per pack in g or ml, or null when not in those. */
function packAmount(m: {
  amount: number
  unit: string
}): { amount: number; unit: 'g' | 'ml' } | null {
  if (m.unit === 'g' || m.unit === 'ml') return { amount: m.amount, unit: m.unit }
  if (m.unit === 'kg') return { amount: m.amount * 1000, unit: 'g' }
  if (m.unit === 'l') return { amount: m.amount * 1000, unit: 'ml' }
  return null
}

const HINT_UNITS = new Set(['cup', 'oz', 'lb', 'fl_oz', 'pint'])

interface Edit {
  span: readonly [number, number]
  text: string
}

const isWhole = (n: number) => Math.abs(n - Math.round(n)) < EPS

/** A measure's amounts as text in its own unit (no step up or down), for alternatives and arithmetic terms. */
function ownUnitTexts(amounts: number[], unit: string | null): string[] {
  if (unit === null) return amounts.map((a) => formatKitchen(roundKitchen(a)))
  const shown = displayMeasure(amounts, unit)
  if (shown.unit === unit) return shown.texts
  if (unit === 'kg' || unit === 'l') return amounts.map((a) => formatDecimal(a, 1))
  return amounts.map((a) => String(10 * roundHalfUp(a / 10)))
}

const joinRange = (texts: string[]) =>
  texts[0] === texts[texts.length - 1] ? texts[0]! : texts.join('-')

function scaleMeasure(m: Pick<Measure, 'min' | 'max' | 'unit'>, factor: number): ScaledMeasure {
  return { min: m.min * factor, max: m.max * factor, unit: m.unit }
}

function scalePart(
  part: Part,
  factor: number,
  ingredient: string | null,
  recipe: ScaleRecipe,
  kb: ScaleKb,
  edits: Edit[],
  original: string,
): ScaledPart {
  const quantity = part.quantity.value
  const unit = part.unit.value
  const none: ScaledPart = { index: part.index, amount: null, use: null, hint: null, notes: [] }
  if (!quantity) return none

  const unitId = unit?.id ?? null
  let min = quantity.min * factor
  let max = quantity.max * factor
  const notes: ScalingNote[] = []

  // Whole-only: round a counted line, never one given by weight or volume.
  const counted = unitId === null || !MEASURING_UNITS.has(unitId)
  if (
    factor !== 1 &&
    counted &&
    !quantity.arithmetic &&
    ingredient !== null &&
    kb.wholeOnly(ingredient) &&
    !(isWhole(min) && isWhole(max))
  ) {
    const from = joinRange([...new Set([min, max])].map((v) => formatKitchen(roundKitchen(v))))
    min = Math.max(1, roundHalfUp(min))
    max = Math.max(1, roundHalfUp(max))
    notes.push({ kind: 'whole_only', text: `Rounded from ${from}` })
  }

  let packSuffix: string | null = null
  if (
    factor !== 1 &&
    notes.length === 0 &&
    unitId !== null &&
    PACK_UNITS.has(unitId) &&
    !(isWhole(min) && isWhole(max))
  ) {
    notes.push({ kind: 'part_pack', text: partPackText(unitId) })
    // The stated pack size in the line, else the KB's size for this ingredient's pack noun.
    const stated = part.size.value?.pack
    const each = stated
      ? packAmount({ amount: stated.min, unit: stated.unit ?? '' })
      : ingredient !== null
        ? kb
            .packs(ingredient)
            .filter((p) => p.noun === unitId)
            .map((p) => packAmount(p))
            .find((p) => p !== null)
        : undefined
    if (each) {
      const ends = min === max ? [min] : [min, max]
      const shown = displayMeasure(
        ends.map((v) => v * each.amount),
        each.unit,
      )
      packSuffix = ` (${joinRange(shown.texts)} ${shown.unit})`
    }
  }
  if (
    factor !== 1 &&
    notes.length === 0 &&
    factor > SEASONING_ABOVE &&
    ingredient !== null &&
    kb.seasoning(ingredient)
  ) {
    notes.push({ kind: 'seasoning', text: SEASONING_TEXT })
  }

  const amount: ScaledAmount = {
    min,
    max,
    unit: unitId,
    alternative: quantity.alternative && {
      ...scaleMeasure(quantity.alternative, factor),
      unit: quantity.alternative.unit ?? '',
    },
    arithmetic: quantity.arithmetic && {
      operator: quantity.arithmetic.operator,
      second: scaleMeasure(quantity.arithmetic.second, factor),
    },
  }

  if (factor !== 1) {
    const ends = min === max ? [min] : [min, max]
    const shown = unitId !== null ? displayMeasure(ends, unitId) : null
    const texts = shown ? shown.texts : ends.map((v) => formatKitchen(roundKitchen(v)))
    edits.push({ span: quantity.span, text: joinRange(texts) })
    if (unit && shown && shown.unit !== unitId) edits.push({ span: unit.span, text: shown.unit })
    if (unit && PLURAL_UNITS.has(unit.id)) {
      const word = unit.text.toLowerCase()
      const base = PLURAL_WORD[unit.id] ?? unit.id
      if (word === base || word === pluralOf(base)) {
        const next = roundKitchen(max) > 1 ? pluralOf(base) : base
        if (next !== word) {
          edits.push({ span: unit.span, text: matchCase(next, unit.text) })
        }
      }
    }
    if (unit && packSuffix) {
      // A stated size written in parentheses is rewritten in place, not repeated after the unit.
      const stated = part.size.value?.pack
      const inParens =
        stated && original[stated.span[0] - 1] === '(' && original[stated.span[1]] === ')'
      if (stated && inParens) edits.push({ span: stated.span, text: packSuffix.slice(2, -1) })
      else edits.push({ span: [unit.span[1], unit.span[1]], text: packSuffix })
    }
    const alt = quantity.alternative
    if (alt && amount.alternative) {
      const aEnds =
        alt.min === alt.max
          ? [amount.alternative.min]
          : [amount.alternative.min, amount.alternative.max]
      edits.push({ span: alt.span, text: joinRange(ownUnitTexts(aEnds, alt.unit)) })
    }
    const second = quantity.arithmetic?.second
    if (second && amount.arithmetic) {
      const sEnds =
        second.min === second.max
          ? [amount.arithmetic.second.min]
          : [amount.arithmetic.second.min, amount.arithmetic.second.max]
      edits.push({ span: second.span, text: joinRange(ownUnitTexts(sEnds, second.unit)) })
    }
  }

  return {
    index: part.index,
    amount,
    use: quantity.arithmetic ? null : { amount: max, unit: unitId },
    hint: hintFor(part, unitId, factor, recipe.unitSystem),
    notes,
  }
}

function hintFor(
  part: Part,
  unitId: string | null,
  factor: number,
  system: UnitSystem,
): string | null {
  const canonical = part.canonical.value
  // The hint is metric: a canonical count ("1 onion") is not one.
  if (!canonical || canonical.unit === 'count' || unitId === null) return null
  if (!HINT_UNITS.has(unitId) && !(unitId === 'tbsp' && system === 'au')) return null
  const ends = canonical.min === canonical.max ? [canonical.min] : [canonical.min, canonical.max]
  const shown = displayMeasure(
    ends.map((v) => v * factor),
    canonical.unit,
    factor === 1,
  )
  return `(${joinRange(shown.texts)} ${shown.unit})`
}

function applyEdits(text: string, edits: Edit[]): string {
  const ordered = [...edits].sort((a, b) => b.span[0] - a.span[0])
  let out = text
  let lastStart = Infinity
  for (const e of ordered) {
    if (e.span[1] > lastStart) throw new Error('scaling edits overlap')
    out = out.slice(0, e.span[0]) + e.text + out.slice(e.span[1])
    lastStart = e.span[0]
  }
  return out
}

/**
 * Scales a recipe to `target` servings (null: as written). Pure; see the header
 * comment in index.ts and docs/spec/scaling.md.
 */
export function scale(recipe: ScaleRecipe, target: number | null, kb: ScaleKb): ScaledRecipe {
  const factor = scaleFactor(recipe.servings, target)
  const lines = recipe.lines.map((line): ScaledLine => {
    const edits: Edit[] = []
    const original = recipe.text[line.index] ?? ''
    const parts = line.parts.map((part) =>
      scalePart(
        part,
        factor,
        recipe.ingredient?.(line.index, part.index) ?? null,
        recipe,
        kb,
        edits,
        original,
      ),
    )
    return { index: line.index, text: factor === 1 ? original : applyEdits(original, edits), parts }
  })
  return {
    factor,
    scaled: factor !== 1,
    factorLabel: factor === 1 ? null : factorLabel(factor),
    note:
      factor === 1
        ? null
        : {
            kind: 'times_and_sizes',
            text: `Scaled ${factorLabel(factor)}. Cooking times and tin or pan sizes are as written - check the method.`,
          },
    lines,
  }
}
