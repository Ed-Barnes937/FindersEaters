import type { EngineConfig, UnitKind } from '../config.ts'
import type { Token } from './extract-quantity.ts'

type ExtractRules = EngineConfig['rules']['extract']

export type Modifier = 'heaped' | 'level' | 'rounded'

/** A unit read from the lexicon at a token, and the index just past it. */
export interface UnitAt {
  id: string
  kind: UnitKind
  modifier: Modifier | null
  start: number
  end: number
}

/** The lexicon entry for a unit word or two-word phrase ("fl oz"), case ignored. */
export function unitOfWords(
  words: string,
  rules: ExtractRules,
): { id: string; kind: UnitKind } | null {
  const wanted = words.toLowerCase()
  for (const [id, entry] of Object.entries(rules.units)) {
    if (entry.words.includes(wanted)) return { id, kind: entry.kind }
  }
  return null
}

/**
 * Reads a unit starting at token `i`: an optional modifier ("heaped tbsp"),
 * then a unit word or two-word phrase from the lexicon. Words the lexicon does
 * not list are never units, however unit-like ("bay leaf", "garlic").
 */
export function unitAt(tokens: Token[], i: number, rules: ExtractRules): UnitAt | null {
  const first = tokens[i]?.text.toLowerCase()
  const modifier =
    first && (rules.unitModifiers as string[]).includes(first) ? (first as Modifier) : null
  const at = modifier ? i + 1 : i
  const one = tokens[at]
  if (!one) return null
  const two = tokens[at + 1]
  // A two-word unit only when its words are written apart by a single space.
  if (two && two.start === one.end + 1) {
    const unit = unitOfWords(`${one.text} ${two.text}`, rules)
    if (unit) return { ...unit, modifier, start: i, end: at + 2 }
  }
  const unit = unitOfWords(one.text, rules)
  return unit ? { ...unit, modifier, start: i, end: at + 1 } : null
}

/** Mass and volume units can measure a pack size or a conversion; counts and packs cannot. */
export const isMeasureUnit = (unit: { kind: UnitKind } | null): boolean =>
  unit?.kind === 'mass' || unit?.kind === 'volume'
