import type { Measures } from '@finders-eaters/kb/snapshot'
import type { Question } from '../flags.ts'
import type { Line, Unit } from '../output.ts'
import { isKbUnit } from './unit-system.ts'

/**
 * Stage 9, Validate and flag (docs/spec/engine-pipeline.md section 3): rule
 * only, over the decided lines; each finding is a flag. The plausibility check
 * runs with stage 7, which has the canonical amount in hand, and orphaned
 * corrections come from the pin index.
 */
export function validate(lines: Line[]): Question[] {
  const flags: Question[] = []
  // An unknown role may yet be an ingredient line.
  if (lines.every((l) => l.role.value !== null && l.role.value !== 'ingredient')) {
    flags.push({
      target: { scope: 'recipe', field: 'lines' },
      code: 'no_ingredient_lines',
      severity: 'check',
      answer: null,
      alternatives: [],
    })
  }
  flags.push(...duplicates(lines))
  return flags
}

/**
 * The same ingredient on two quantified lines in one section: every line after
 * the first that names it is flagged, pointing back at the first. A header
 * starts a new section; a line whose role is still unknown does not. Only an
 * exact resolution names the ingredient: two lines approximated to one parent
 * ("salted butter", "unsalted butter") may be different ingredients.
 */
function duplicates(lines: Line[]): Question[] {
  const flags: Question[] = []
  // Each ingredient's first line in the section, which a later line repeats.
  let seen = new Map<string, { lineIndex: number; partIndex: number }>()
  for (const line of lines) {
    if (line.role.value === 'header') seen = new Map()
    for (const part of line.parts) {
      const resolution = part.resolution.value
      if (part.kind.value !== 'quantified' || resolution?.kind !== 'exact') continue
      const first = seen.get(resolution.ingredientId)
      if (!first) {
        seen.set(resolution.ingredientId, { lineIndex: line.index, partIndex: part.index })
        continue
      }
      flags.push({
        target: {
          scope: 'line',
          lineIndex: line.index,
          partIndex: part.index,
          field: 'ingredient',
        },
        code: 'duplicate_ingredient',
        severity: 'check',
        answer: resolution,
        alternatives: [],
        related: first,
      })
    }
  }
  return flags
}

/**
 * A unit that cannot measure its ingredient ("500ml eggs"): a mass or volume
 * unit on a counted ingredient that stage 7 found no conversion for. Stage 7
 * flags any other line with no conversion path `no_conversion` (info): a
 * volume of a mass ingredient with no density is a knowledge base gap, not a
 * wrong unit.
 */
export function unitCannotMeasure(unit: Unit | null, dimension: Measures['dimension']): boolean {
  return unit !== null && isKbUnit(unit.id) && dimension === 'count'
}
