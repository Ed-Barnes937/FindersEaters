import type { EngineConfig } from '../config.ts'

type ExtractRules = EngineConfig['rules']['extract']

/** A number or a range as written: `min` equals `max` for a single number. */
export interface Amount {
  min: number
  max: number
}

/** A token of the normalised line: its text and its [start, end) range there. */
export interface Token {
  text: string
  start: number
  end: number
}

// Numbers (integers, decimals, `n/d` fractions), words (hyphens and
// apostrophes inside), or any other single character. Normalise has already
// written vulgar fractions as `n/d`, after a space when a digit came before.
const TOKEN = /\d+(?:[.,]\d+)?(?:\/\d+)?|\p{L}[\p{L}\p{M}]*(?:['-][\p{L}\p{M}]+)*|\S/gu

export function tokenise(text: string): Token[] {
  return [...text.matchAll(TOKEN)].map((m) => ({
    text: m[0],
    start: m.index,
    end: m.index + m[0].length,
  }))
}

export const isNumber = (token: Token | undefined): boolean => !!token && /^\d/.test(token.text)

/** An integer, decimal (point or comma) or `n/d` fraction; null when it is not one. */
export function numberValue(text: string): number | null {
  const fraction = /^(\d+)\/(\d+)$/.exec(text)
  if (fraction) {
    const denominator = Number(fraction[2])
    return denominator === 0 ? null : Number(fraction[1]) / denominator
  }
  if (!/^\d+(?:[.,]\d+)?$/.test(text)) return null
  return Number(text.replace(',', '.'))
}

/** The amount read at token `i`, and the index just past it. */
export interface AmountAt extends Amount {
  start: number
  end: number
}

/**
 * Reads the amount starting at token `i`: a number, a mixed number ("1 1/2"),
 * a quantity word ("a", "two") or a range of numbers ("2-3", "1 to 2").
 * Returns `vague` for an amount no rule can turn into a number ("a few",
 * "a couple of"), and null when there is no amount at `i`.
 */
export function amountAt(
  tokens: Token[],
  i: number,
  rules: ExtractRules,
): AmountAt | 'vague' | null {
  const token = tokens[i]
  if (!token) return null
  const word = token.text.toLowerCase()
  if (!isNumber(token)) {
    const value = rules.quantityWords[word]
    if (value === undefined) return null
    const next = tokens[i + 1]?.text.toLowerCase()
    if (next !== undefined && rules.vagueAmountWords.includes(next)) return 'vague'
    return { min: value, max: value, start: i, end: i + 1 }
  }
  const first = numberAt(tokens, i)
  if (!first) return null
  const joiner = tokens[first.end]
  if (joiner && (joiner.text === '-' || rules.rangeWords.includes(joiner.text.toLowerCase()))) {
    const second = numberAt(tokens, first.end + 1)
    if (second && second.value > first.value) {
      return { min: first.value, max: second.value, start: i, end: second.end }
    }
  }
  return { min: first.value, max: first.value, start: i, end: first.end }
}

/** A number token, with a following fraction token joined as a mixed number. */
function numberAt(tokens: Token[], i: number): { value: number; end: number } | null {
  const token = tokens[i]
  if (!isNumber(token)) return null
  const value = numberValue(token!.text)
  if (value === null) return null
  const next = tokens[i + 1]
  if (
    Number.isInteger(value) &&
    !token!.text.includes('/') &&
    next &&
    /^\d+\/\d+$/.test(next.text)
  ) {
    const fraction = numberValue(next.text)
    if (fraction !== null && fraction < 1) return { value: value + fraction, end: i + 2 }
  }
  return { value, end: i + 1 }
}

/**
 * Reads a whole piece of text as one amount ("1 1/2", "2-3", "a"), as when
 * checking that the tokens Clef labelled quantity parse as a number.
 */
export function parseAmount(text: string, rules: ExtractRules): Amount | null {
  const tokens = tokenise(text)
  const read = amountAt(tokens, 0, rules)
  if (!read || read === 'vague' || read.end !== tokens.length) return null
  return { min: read.min, max: read.max }
}
