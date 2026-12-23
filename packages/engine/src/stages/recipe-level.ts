import { unknownDecision, type Decided } from '../ladder.ts'
import type { Flag, Servings } from '../output.ts'
import type { SourceDocument } from '../source.ts'

/** Stage 8's rule-decided facts, and the flags they raise. */
export interface RecipeLevel {
  title: Decided<string>
  servings: Decided<Servings>
  flags: Flag[]
}

const servingsUnknown: Flag = {
  target: { scope: 'recipe', field: 'servings' },
  code: 'servings_unknown',
  severity: 'check',
  answer: null,
  alternatives: [],
}

/**
 * Stage 8 by rule (docs/spec/engine-pipeline.md section 3): the title from
 * the input, servings from its yield text.
 */
export function recipeLevel(input: SourceDocument): RecipeLevel {
  const flags: Flag[] = []
  const servings = servingsByRule(input.yield)
  // Scaling needs servings, so unknown is a check; a rule needs no Clef, so a partial run raises it too.
  if (!servings) flags.push(servingsUnknown)
  return {
    title: { source: 'rule', value: input.title },
    servings: servings ? { source: 'rule', value: servings } : unknownDecision,
    flags,
  }
}

/** A number, or a range ("4-6", "4 to 6") whose lower bound is kept. */
const AMOUNT = String.raw`(\d+(?:\.\d+)?)(?:\s*(?:-|–|—|to)\s*\d+(?:\.\d+)?)?`

/** The yield forms stage 8 reads, each with the yield kind it records. */
const YIELD_FORMS: [RegExp, Servings['kind']][] = [
  [new RegExp(String.raw`^serves:?\s*${AMOUNT}(?:\s.*)?$`, 'i'), 'serves'],
  [new RegExp(String.raw`^${AMOUNT}\s+servings?$`, 'i'), 'serves'],
  [new RegExp(String.raw`^${AMOUNT}$`), 'serves'],
  [new RegExp(String.raw`^makes:?\s*${AMOUNT}(?:\s.*)?$`, 'i'), 'makes'],
]

/**
 * Stage 8's servings rule (docs/spec/engine-pipeline.md section 3): "Serves
 * N", "N servings" or a bare number is servings; "Makes N ..." is a count of
 * things made. A range keeps its lower bound (docs/spec/scaling.md section 2).
 * Anything else, or a count of zero, is null: servings unknown.
 */
export function servingsByRule(text: string | null): Servings | null {
  const yieldText = text?.trim() ?? ''
  for (const [form, kind] of YIELD_FORMS) {
    const match = form.exec(yieldText)
    if (!match) continue
    const count = Number(match[1])
    return count > 0 ? { kind, count } : null
  }
  return null
}
