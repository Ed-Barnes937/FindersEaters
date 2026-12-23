import type { EngineConfig } from '../config.ts'
import type { Measure, Quantity, Size, TextSpan, Unit } from '../output.ts'
import type { Normalised } from './normalise.ts'
import { amountAt, isNumber, tokenise, type AmountAt, type Token } from './extract-quantity.ts'
import { isMeasureUnit, unitAt, unitOfWords, type UnitAt } from './extract-unit.ts'

type ExtractRules = EngineConfig['rules']['extract']

/**
 * Stage 4, Extract (docs/spec/engine-pipeline.md section 3): the fields read
 * from one ingredient line. Each field group has its own file beside this one
 * (extract-quantity.ts, extract-unit.ts); this file puts them together.
 */
export interface Extracted {
  quantity: Quantity | null
  unit: Unit | null
  /** A stated pack size ("400g" in "1 x 400g tin") or a size word ("large"). */
  size: Size | null
}

/**
 * The rules' reading of the measure, with where it sits among the line's head
 * tokens: `lead` is the first token of the amount (words before it, as in
 * "Juice of 1 lemon", belong to the words of the line) and `end` the token
 * just past the measure.
 */
export interface Reading extends Extracted {
  lead: number
  end: number
  /** A bracketed aside read as the pack size ("(400g)"), as a range of the normalised line. */
  aside: [number, number] | null
}

/**
 * The rule rung for quantity and unit, with a size proposal for Clef's labels
 * to confirm. Reads the line's main measure from the
 * text before its first comma, bracketed asides left out, when it has a shape
 * the rules know. Returns null to leave both fields to Clef when it does not:
 * a vague amount ("a few"), a number the rules did not account for, or a
 * multiplier with no pack.
 */
export function measureByRule(
  original: string,
  normalised: Normalised,
  rules: ExtractRules,
): Reading | null {
  const tokens = headTokens(normalised.text)
  const spanOf = (first: Token, last: Token): { text: string; span: TextSpan } => {
    const start = normalised.offsets[first.start]![0]
    const end = normalised.offsets[last.end - 1]![1]
    return { text: original.slice(start, end), span: [start, end] }
  }
  const span = (from: number, to: number) => spanOf(tokens[from]!, tokens[to - 1]!)
  const measureOf = (amount: AmountAt, unit: UnitAt | null): Measure => ({
    ...span(amount.start, unit?.end ?? amount.end),
    min: amount.min,
    max: amount.max,
    unit: unit?.id ?? null,
    unitSpan: unit ? span(unit.start, unit.end).span : null,
  })
  const unitOf = (unit: UnitAt): Unit => ({
    id: unit.id,
    ...span(unit.start, unit.end),
    modifier: unit.modifier,
  })
  const sizeOf = (pack: Measure): Size => ({ text: pack.text, span: pack.span, pack })
  const quantityOf = (amount: AmountAt): Quantity => ({
    ...span(amount.start, amount.end),
    min: amount.min,
    max: amount.max,
    alternative: null,
    arithmetic: null,
  })
  /** A mass or volume measure at `i` ("400g"), as a pack size or a second measure. */
  const measureAt = (i: number) => {
    const amount = amountAt(tokens, i, rules)
    if (!amount || amount === 'vague' || !isNumber(tokens[i])) return null
    const unit = unitAt(tokens, amount.end, rules)
    return unit && isMeasureUnit(unit) ? { amount, unit } : null
  }
  /** A pack unit at `i` after a pack size measure ("400g tin"). */
  const packAt = (i: number) => {
    const measure = measureAt(i)
    if (!measure) return null
    const unit = unitAt(tokens, measure.unit.end, rules)
    return unit?.kind === 'pack' ? { measure: measureOf(measure.amount, measure.unit), unit } : null
  }
  const settled = (
    result: Extracted,
    end: number,
    aside: Reading['aside'] = null,
  ): Reading | null =>
    // A number the reading did not use means a shape the rules do not know.
    tokens.slice(end).some((t) => isNumber(t)) ? null : { ...result, lead: start, end, aside }

  const start = tokens.findIndex(
    (t, i) =>
      isNumber(t) ||
      (rules.quantityWords[t.text.toLowerCase()] !== undefined &&
        (i === 0 || tokens[i - 1]!.text.toLowerCase() === 'of')),
  )
  if (start < 0) {
    const none = noAmount(tokens, normalised.text, rules, span)
    return none && { ...none.extracted, lead: 0, end: none.end, aside: null }
  }

  // A pack size with no count: "400g can".
  const bare = packAt(start)
  if (bare) {
    return settled(
      { quantity: null, unit: unitOf(bare.unit), size: sizeOf(bare.measure) },
      bare.unit.end,
    )
  }

  const amount = amountAt(tokens, start, rules)
  if (!amount || amount === 'vague') return null
  let next = amount.end

  // A count of packs: "1 x 400g tin", "2 400g cans".
  const multiplied = rules.multiplySigns.includes(tokens[next]?.text.toLowerCase() ?? '')
  const pack = packAt(multiplied ? next + 1 : next)
  if (pack) {
    return settled(
      { quantity: quantityOf(amount), unit: unitOf(pack.unit), size: sizeOf(pack.measure) },
      pack.unit.end,
    )
  }
  if (multiplied) return null

  // An optional size word, then the unit: "1 large handful", "1 large onion".
  const sized = rules.sizeWords.includes(tokens[next]?.text.toLowerCase() ?? '')
  const size: Size | null = sized ? { ...span(next, next + 1), pack: null } : null
  if (sized) next += 1
  const unit = unitAt(tokens, next, rules)
  if (!unit) return settled({ quantity: quantityOf(amount), unit: null, size }, next)
  next = unit.end
  const quantity = quantityOf(amount)

  // A pack size in brackets right after a pack unit: "1 tin (400g)".
  const bracketed = !size && unit.kind === 'pack' ? bracketedPackAfter(tokens[next - 1]!) : null
  if (bracketed) {
    return settled({ quantity, unit: unitOf(unit), size: bracketed.size }, next, bracketed.aside)
  }

  // A slashed conversion: "250g/9oz".
  if (tokens[next]?.text === '/') {
    const alternative = measureAt(next + 1)
    if (alternative) {
      quantity.alternative = measureOf(alternative.amount, alternative.unit)
      next = alternative.unit.end
    }
  }
  // Two measures and an operator: "1 cup plus 2 tbsp".
  const operator = rules.arithmeticOperators[tokens[next]?.text.toLowerCase() ?? '']
  if (operator) {
    const second = measureAt(next + 1) ?? countMeasureAt(next + 1)
    if (second) {
      quantity.arithmetic = { operator, second: measureOf(second.amount, second.unit) }
      next = second.unit.end
    }
  }
  return settled({ quantity, unit: unitOf(unit), size }, next)

  /** A bracketed aside holding only a mass or volume measure, right after `last`. */
  function bracketedPackAfter(last: Token): { size: Size; aside: [number, number] } | null {
    const all = tokenise(normalised.text)
    const open = all.find((t) => t.start >= last.end)
    if (open?.text !== '(' && open?.text !== '[') return null
    const inner = all.slice(all.indexOf(open) + 1)
    const amount = amountAt(inner, 0, rules)
    if (!amount || amount === 'vague' || !isNumber(inner[0])) return null
    const unit = unitAt(inner, amount.end, rules)
    const close = inner[unit?.end ?? -1]
    if (!unit || !isMeasureUnit(unit) || (close?.text !== ')' && close?.text !== ']')) return null
    const pack: Measure = {
      ...spanOf(inner[0]!, inner[unit.end - 1]!),
      min: amount.min,
      max: amount.max,
      unit: unit.id,
      unitSpan: spanOf(inner[unit.start]!, inner[unit.end - 1]!).span,
    }
    return { size: sizeOf(pack), aside: [open.start, close.end] }
  }

  function countMeasureAt(i: number) {
    const amount = amountAt(tokens, i, rules)
    if (!amount || amount === 'vague' || !isNumber(tokens[i])) return null
    const unit = unitAt(tokens, amount.end, rules)
    return unit ? { amount, unit } : null
  }
}

/**
 * A line with no amount. A unit word starting the line before "of" is an
 * implicit amount ("handful of basil", "small handful of mint"): no quantity,
 * code supplies 1 later. A line with no number, no quantity word and no unit
 * word has neither. Anything else is Clef's.
 */
function noAmount(
  tokens: Token[],
  text: string,
  rules: ExtractRules,
  span: (from: number, to: number) => { text: string; span: TextSpan },
): { extracted: Extracted; end: number } | null {
  const at = rules.sizeWords.includes(tokens[0]?.text.toLowerCase() ?? '') ? 1 : 0
  const unit = unitAt(tokens, at, rules)
  if (unit && tokens[unit.end]?.text.toLowerCase() === 'of') {
    const size = at === 1 ? { ...span(0, 1), pack: null } : null
    return {
      extracted: {
        quantity: null,
        unit: { id: unit.id, ...span(unit.start, unit.end), modifier: unit.modifier },
        size,
      },
      end: unit.end,
    }
  }
  const words = tokenise(text).map((t) => t.text.toLowerCase())
  const mayHaveAmount = words.some(
    (w) =>
      /^\d/.test(w) ||
      rules.quantityWords[w] !== undefined ||
      rules.vagueAmountWords.includes(w) ||
      unitOfWords(w, rules) !== null,
  )
  return mayHaveAmount ? null : { extracted: { quantity: null, unit: null, size: null }, end: 0 }
}

/** The tokens before the line's first comma or semicolon, bracketed asides left out. */
export function headTokens(text: string): Token[] {
  const head: Token[] = []
  let depth = 0
  for (const token of tokenise(text)) {
    if (token.text === '(' || token.text === '[') depth += 1
    else if (token.text === ')' || token.text === ']') depth = Math.max(0, depth - 1)
    else if (depth === 0 && (token.text === ',' || token.text === ';')) break
    else if (depth === 0) head.push(token)
  }
  return head
}
