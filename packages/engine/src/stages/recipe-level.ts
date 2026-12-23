import { unknownDecision, type Decided } from '../ladder.ts'
import type { Question } from '../flags.ts'
import type { Servings } from '../output.ts'
import type { RecipePins } from '../pins.ts'
import type { SourceDocument } from '../source.ts'

/** Stage 8's rule-decided facts, and the flags they raise. */
export interface RecipeLevel {
  title: Decided<string>
  servings: Decided<Servings>
  totalTime: Decided<number>
  flags: Question[]
}

const servingsUnknown: Question = {
  target: { scope: 'recipe', field: 'servings' },
  code: 'servings_unknown',
  severity: 'check',
  answer: null,
  alternatives: [],
}

/**
 * Stage 8 by rule (docs/spec/engine-pipeline.md sections 3 and 6): title,
 * servings and total time, each from its pin when a correction set one,
 * else from the source document's title, yield text and times.
 */
export function recipeLevel(input: SourceDocument, pins: RecipePins): RecipeLevel {
  const read = servingsByRule(input.yield)
  const servings: Decided<Servings> =
    pins.servings !== undefined
      ? // A servings correction is a count in the kind the rule read ("How many does this serve?", or "make").
        { source: 'correction', value: { kind: read?.kind ?? 'serves', count: pins.servings } }
      : read
        ? { source: 'rule', value: read }
        : unknownDecision
  const totalTime = totalMinutesByRule(input.times)
  return {
    title:
      pins.title !== undefined
        ? { source: 'correction', value: pins.title }
        : { source: 'rule', value: input.title },
    servings,
    totalTime:
      pins.totalTime !== undefined
        ? { source: 'correction', value: pins.totalTime }
        : totalTime === null
          ? unknownDecision
          : { source: 'rule', value: totalTime },
    // Scaling needs servings, so unknown is a check; a rule needs no Clef, so a partial run raises it too.
    flags: servings.source === null ? [servingsUnknown] : [],
  }
}

/**
 * Stage 8's total time rule: `totalTime`, else `prepTime + cookTime` (both
 * needed: one alone would understate it), else null. Never read from the
 * method text. A total of zero is a placeholder some sites publish, not a
 * time, so it counts as missing.
 */
export function totalMinutesByRule(times: SourceDocument['times']): number | null {
  const total = minutesOf(times.totalTime)
  if (total !== null && total > 0) return total
  const prep = minutesOf(times.prepTime)
  const cook = minutesOf(times.cookTime)
  if (prep === null || cook === null) return null
  return prep + cook > 0 ? prep + cook : null
}

/** An ISO 8601 number: a point or a comma as the decimal sign. */
const N = String.raw`(\d+(?:[.,]\d+)?)`
/**
 * An ISO 8601 duration with weeks, days, hours, minutes and seconds
 * ("PT1H30M", "PT1,5H", "P1W"). Years and months have no fixed length, so a
 * duration with them is not read.
 */
const DURATION = new RegExp(
  String.raw`^P(?:${N}W)?(?:${N}D)?(?:T(?:${N}H)?(?:${N}M)?(?:${N}S)?)?$`,
  'i',
)
/** Seconds in each of the duration's units, in its order. */
const UNIT_SECONDS = [604800, 86400, 3600, 60, 1]

/** The duration in minutes; null if it is not one. */
function minutesOf(duration: string | undefined): number | null {
  const match = duration === undefined ? null : DURATION.exec(duration.trim())
  if (!match || !match.slice(1).some((part) => part !== undefined)) return null
  const seconds = match
    .slice(1)
    .reduce((sum, part, i) => sum + Number((part ?? '0').replace(',', '.')) * UNIT_SECONDS[i]!, 0)
  return seconds / 60
}

/** A hyphen, an en dash or an em dash, by code point so the source holds no long dashes. */
const DASHES = '-' + String.fromCharCode(0x2013, 0x2014)
/** A number, or a range ("4-6", "4 to 6") whose lower bound is kept. */
const AMOUNT = String.raw`(\d+(?:\.\d+)?)(?:\s*(?:[${DASHES}]|to)\s*\d+(?:\.\d+)?)?`

/** What may follow the count in "Serves N ..." and "Makes N ...": a space, or a comma or semicolon and a space. */
const TAIL = String.raw`(?:\s.*|[,;]\s.*)?`

/** The yield forms stage 8 reads, each with the yield kind it records. */
const YIELD_FORMS: [RegExp, Servings['kind']][] = [
  [new RegExp(String.raw`^serves:?\s*${AMOUNT}${TAIL}$`, 'i'), 'serves'],
  [new RegExp(String.raw`^${AMOUNT}\s+servings?$`, 'i'), 'serves'],
  [new RegExp(String.raw`^${AMOUNT}$`), 'serves'],
  [new RegExp(String.raw`^makes:?\s*${AMOUNT}${TAIL}$`, 'i'), 'makes'],
]

/** Trailing punctuation that ends a yield string ("Serves 4.", "serves 4:"), and the space around it. */
const TRAILING_PUNCTUATION = /[\s.,;:!]+$/

/**
 * Stage 8's servings rule (docs/spec/engine-pipeline.md section 3): "Serves
 * N", "N servings" or a bare number is servings; "Makes N ..." is a count of
 * things made. A range keeps its lower bound (docs/spec/scaling.md section 2).
 * Surrounding space and trailing punctuation are not part of the form.
 * Anything else, or a count of zero, is null: servings unknown.
 */
export function servingsByRule(text: string | null): Servings | null {
  const yieldText = (text ?? '').trim().replace(TRAILING_PUNCTUATION, '')
  for (const [form, kind] of YIELD_FORMS) {
    const match = form.exec(yieldText)
    if (!match) continue
    const count = Number(match[1])
    return count > 0 ? { kind, count } : null
  }
  return null
}
