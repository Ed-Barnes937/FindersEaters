import type { ClefQuestion } from '../clef.ts'
import type { ChoiceTemplate, EngineConfig } from '../config.ts'
import type { Quantity, Size, TextField, Unit } from '../output.ts'
import { normalise } from './normalise.ts'
import { amountAt, isNumber, parseAmount, tokenise } from './extract-quantity.ts'
import { isMeasureUnit, unitAt } from './extract-unit.ts'

type ExtractRules = EngineConfig['rules']['extract']

/**
 * Extract's Clef side: one Choice per word token of the line over the v2
 * token labels, and the fields put together from the labels in code. Clef
 * never does arithmetic: code checks that what it labelled quantity parses as
 * a number and what it labelled unit is in the unit lexicon.
 */

export const TokenLabel = [
  'quantity',
  'unit',
  'size',
  'ingredient',
  'prep',
  'note',
  'filler',
] as const
export type TokenLabel = (typeof TokenLabel)[number]

/** A token of the line as captured, as the spike tokenised it, with its range there. */
export interface LineToken {
  text: string
  start: number
  end: number
}

// TOKEN_RE in run_spike.py: numbers, a vulgar fraction, words, any other character.
const SPIKE_TOKEN =
  /\d+(?:[.,]\d+)?(?:\/\d+)?|[½¼¾⅓⅔⅛⅜⅝⅞]|[\p{L}\p{M}]+(?:[-'’][\p{L}\p{M}]+)*|\S/gu

/** The line's word tokens, keyed by their question id (`tok_<index among all tokens>`). */
export function wordTokens(line: string): Map<string, LineToken> {
  const words = new Map<string, LineToken>()
  ;[...line.matchAll(SPIKE_TOKEN)].forEach((m, i) => {
    if (/[\p{L}\p{N}]/u.test(m[0])) {
      words.set(`tok_${i}`, { text: m[0], start: m.index, end: m.index + m[0].length })
    }
  })
  return words
}

/** The v2 question for one token: the token marked inside the line. */
export function tokenQuestion(
  template: ChoiceTemplate,
  line: string,
  token: LineToken,
): ClefQuestion {
  const marked = `${line.slice(0, token.start)}«${token.text}»${line.slice(token.end)}`
  return {
    type: 'choice',
    instructions: template.instructions.replace('{marked}', marked).replace('{token}', token.text),
    criteria: { ...template.criteria },
  }
}

/**
 * The v2 span pick: every contiguous run of word tokens as a verbatim slice of
 * the line (at most 254, as the spike sent), then the template's criteria.
 */
export function spanQuestion(
  template: ChoiceTemplate,
  line: string,
  tokens: LineToken[],
): { question: ClefQuestion; options: string[] } {
  const spans: string[] = []
  tokens.forEach((first, a) => {
    for (const last of tokens.slice(a)) {
      const span = line.slice(first.start, last.end)
      if (!spans.includes(span)) spans.push(span)
    }
  })
  const criteria: Record<string, string | null> = Object.fromEntries(
    spans.slice(0, 254).map((span) => [span, null]),
  )
  Object.assign(criteria, template.criteria)
  return {
    question: { type: 'choice', instructions: template.instructions, criteria },
    options: Object.keys(criteria),
  }
}

/** A field read from Clef's labels: its value, or the text that failed the label check. */
export type FromLabels<T> = { value: T | null } | { failed: string }

/**
 * The first run of tokens with `label` (only non-word characters between
 * them), as its text and range in the line, or null when no token has it.
 */
function firstRun(
  line: string,
  tokens: LineToken[],
  labels: TokenLabel[],
  label: TokenLabel,
): { text: string; start: number; end: number } | null {
  const first = labels.indexOf(label)
  if (first < 0) return null
  let last = first
  while (labels[last + 1] === label) last += 1
  const start = tokens[first]!.start
  const end = tokens[last]!.end
  return { text: line.slice(start, end), start, end }
}

export function quantityFromLabels(
  line: string,
  tokens: LineToken[],
  labels: TokenLabel[],
  rules: ExtractRules,
): FromLabels<Quantity> {
  const run = firstRun(line, tokens, labels, 'quantity')
  if (!run) return { value: null }
  const amount = parseAmount(normalise(run.text).text, rules)
  if (!amount) return { failed: run.text }
  return {
    value: {
      text: run.text,
      span: [run.start, run.end],
      ...amount,
      alternative: null,
      arithmetic: null,
    },
  }
}

export function unitFromLabels(
  line: string,
  tokens: LineToken[],
  labels: TokenLabel[],
  rules: ExtractRules,
): FromLabels<Unit> {
  const run = firstRun(line, tokens, labels, 'unit')
  if (!run) return { value: null }
  const words = tokenise(normalise(run.text).text)
  const unit = unitAt(words, 0, rules)
  if (!unit || unit.end !== words.length) return { failed: run.text }
  return {
    value: {
      id: unit.id,
      text: run.text,
      span: [run.start, run.end],
      modifier: unit.modifier,
    },
  }
}

/** Words Clef labelled ingredient, prep or note: the first run, as written. */
export function textFromLabels(
  line: string,
  tokens: LineToken[],
  labels: TokenLabel[],
  label: 'ingredient' | 'prep' | 'note',
): TextField | null {
  const run = firstRun(line, tokens, labels, label)
  return run && { text: run.text, span: [run.start, run.end] }
}

/** Words Clef labelled size: a size word, or a pack size whose measure code reads ("400g"). */
export function sizeFromLabels(
  line: string,
  tokens: LineToken[],
  labels: TokenLabel[],
  rules: ExtractRules,
): Size | null {
  const run = firstRun(line, tokens, labels, 'size')
  if (!run) return null
  const normalised = normalise(run.text)
  const words = tokenise(normalised.text)
  const amount = isNumber(words[0]) ? amountAt(words, 0, rules) : null
  const unit = amount && amount !== 'vague' ? unitAt(words, amount.end, rules) : null
  /** The unit's span in the original line, through the run's own normalise offsets. */
  const unitSpan = (from: number, to: number): [number, number] => [
    run.start + normalised.offsets[words[from]!.start]![0],
    run.start + normalised.offsets[words[to - 1]!.end - 1]![1],
  ]
  const pack =
    amount && amount !== 'vague' && unit && isMeasureUnit(unit) && unit.end === words.length
      ? {
          text: run.text,
          span: [run.start, run.end] as [number, number],
          min: amount.min,
          max: amount.max,
          unit: unit.id,
          unitSpan: unitSpan(unit.start, unit.end),
        }
      : null
  return { text: run.text, span: [run.start, run.end], pack }
}
