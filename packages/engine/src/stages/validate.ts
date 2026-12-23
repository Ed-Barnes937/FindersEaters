import type { Flag, Line } from '../output.ts'

/**
 * Stage 9, Validate and flag (docs/spec/engine-pipeline.md section 3): rule
 * only, over the decided lines; each finding is a flag. The plausibility check
 * runs with stage 7, which has the canonical amount in hand, and orphaned
 * corrections come from the pin index.
 */
export function validate(lines: Line[]): Flag[] {
  const flags: Flag[] = []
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
 * the first that names it is flagged. A header starts a new section; a line
 * whose role is still unknown does not. Unknown and unresolved resolutions
 * name nothing.
 */
function duplicates(lines: Line[]): Flag[] {
  const flags: Flag[] = []
  let seen = new Set<string>()
  for (const line of lines) {
    if (line.role.value === 'header') seen = new Set()
    for (const part of line.parts) {
      const resolution = part.resolution.value
      if (part.kind.value !== 'quantified' || !resolution?.ingredientId) continue
      if (!seen.has(resolution.ingredientId)) {
        seen.add(resolution.ingredientId)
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
      })
    }
  }
  return flags
}
