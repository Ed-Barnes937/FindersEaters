// Display rounding for scaled amounts (docs/spec/scaling.md section 4 and
// docs/spec/v0.1.md section 17.1). Nearest, not round-up: a cook is measuring.

const EPS = 1e-9
const FRACTIONS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1] as const
const GLYPH: Record<number, string> = { 0.25: '¼', 0.5: '½', 0.75: '¾' }

/** Nearest whole, a tie rounding up. */
export const roundHalfUp = (n: number): number => Math.floor(n + 0.5 + EPS)

/** Nearest kitchen fraction (¼, ⅓, ½, ⅔, ¾ or whole), a tie rounding up, never below ¼. */
export function roundKitchen(value: number): number {
  const whole = Math.floor(value + EPS)
  const rest = value - whole
  let best: number = FRACTIONS[0]
  for (const f of FRACTIONS) {
    if (Math.abs(rest - f) <= Math.abs(rest - best) + EPS) best = f
  }
  return Math.max(0.25, whole + best)
}

/** A kitchen-rounded number as text: "1½", "⅔", "3". */
export function formatKitchen(value: number): string {
  const whole = Math.floor(value + EPS)
  const rest = value - whole
  const glyph = rest < EPS ? '' : rest > 1 - EPS ? '' : glyphOf(rest)
  const carried = rest > 1 - EPS ? whole + 1 : whole
  if (glyph === '') return String(carried)
  return carried === 0 ? glyph : `${carried}${glyph}`
}

function glyphOf(rest: number): string {
  if (Math.abs(rest - 1 / 3) < 1e-6) return '⅓'
  if (Math.abs(rest - 2 / 3) < 1e-6) return '⅔'
  return GLYPH[Math.round(rest * 100) / 100] ?? String(rest)
}

/** A decimal with at most `places`, trailing zeros dropped ("1.2", "1"). */
export function formatDecimal(value: number, places = 1): string {
  const m = 10 ** places
  const rounded = Math.floor(value * m + 0.5 + EPS) / m
  return String(rounded)
}

const METRIC: Record<string, { base: 'g' | 'ml'; big: 'kg' | 'l'; perBig: number }> = {
  g: { base: 'g', big: 'kg', perBig: 1000 },
  kg: { base: 'g', big: 'kg', perBig: 1000 },
  ml: { base: 'ml', big: 'l', perBig: 1000 },
  l: { base: 'ml', big: 'l', perBig: 1000 },
}

/** Whether a unit id is one of the metric units that step up at 1000. */
export const isMetric = (unit: string): boolean => unit in METRIC

function roundSmall(grams: number, fine = false): number {
  if (grams < 10) return Math.max(0.5, Math.floor(grams * 2 + 0.5 + EPS) / 2)
  if (grams < 100 || fine) return 5 * roundHalfUp(grams / 5)
  return 10 * roundHalfUp(grams / 10)
}

/**
 * Shows amounts (given in the line's own unit; for kg and l, in kg and l) as
 * text. g and ml round by size and step up to kg and l at 1000 (kg and l below
 * 1000 g step back down); everything else rounds to kitchen fractions. All
 * the amounts of one measure (a range's two ends) share one unit, chosen by
 * the largest.
 */
export function displayMeasure(
  amounts: readonly number[],
  unit: string,
  /** Nearest 5 up to 1000 instead of nearest 10 from 100: for an unscaled conversion such as "(125 g)". */
  fine = false,
): { unit: string; texts: string[] } {
  const metric = METRIC[unit]
  if (!metric) return { unit, texts: amounts.map((a) => formatKitchen(roundKitchen(a))) }
  const inBase = amounts.map((a) => (unit === metric.big ? a * metric.perBig : a))
  const largest = Math.max(...inBase)
  if (largest >= metric.perBig || roundSmall(largest, fine) >= metric.perBig) {
    return {
      unit: metric.big,
      texts: inBase.map((a) => formatDecimal(a / metric.perBig, 1)),
    }
  }
  return { unit: metric.base, texts: inBase.map((a) => formatDecimal(roundSmall(a, fine), 1)) }
}

/** The stepper badge and times line wording: "×2", "×½", "×1.5". */
export function factorLabel(factor: number): string {
  if (factor < 1) {
    for (const f of [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4]) {
      if (Math.abs(factor - f) < 1e-6) return `×${formatKitchen(f)}`
    }
  }
  return `×${formatDecimal(factor, 2)}`
}
