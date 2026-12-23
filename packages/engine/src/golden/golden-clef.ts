// A test helper for the golden harness: a fake Clef that knows the labels.
import type { ClefClient } from '../clef.ts'
import { LineKind, Role, Split } from '../output.ts'
import { unitSystemOptions } from '../stages/unit-system.ts'
import { choiceAnswer, extractAnswers } from '../testing.ts'
import type { GoldenLine } from './golden-set.ts'

/**
 * The resolution option matching the line's resolve label: the offered entry
 * named as the labelled candidate is described, else `none`. A line with no
 * resolve label takes the first option (the longest index hit).
 */
function resolvePick(item: GoldenLine, criteria: Record<string, string>): string {
  const options = Object.keys(criteria)
  if (!item.resolve) return options[0]!
  const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const names = [item.resolve.expected]
    .flat()
    .map((key) => norm(item.resolve!.candidates[key] ?? key))
  return options.find((o) => o !== 'none' && names.includes(norm(criteria[o]!))) ?? 'none'
}

/**
 * A fake Clef answering every question about a golden line as its labels say,
 * sure of each answer. Run over a set with it, the harness shows what the
 * engine makes of right Clef answers: a field still wrong is the rules' doing,
 * and every rule reading Clef does not confirm is flagged.
 */
export function goldenClef(lines: GoldenLine[]): ClefClient {
  const byText = new Map(lines.map((line) => [line.line, line]))
  return {
    ask: (request) => {
      const text = request.state['line'] as string
      const item = byText.get(text)
      if (!item) return Promise.reject(new Error(`no golden line reads "${text}"`))
      const system = unitSystemOptions.find((o) => o === item.unit_system) ?? 'not_applicable'
      const answers: Record<string, unknown> = {
        ...extractAnswers(text, item.fields ?? {}),
      }
      for (const id of Object.keys(request.questions)) {
        if (id === 'role') answers.role = choiceAnswer(item.role, Role.options)
        if (id === 'compound')
          answers.compound = choiceAnswer(item.compound ?? 'single', Split.options)
        if (id === 'kind') answers.kind = choiceAnswer(item.kind ?? 'quantified', LineKind.options)
        if (id === 'unit_system') answers.unit_system = choiceAnswer(system, unitSystemOptions)
        if (id === 'resolve') {
          const { criteria } = request.questions[id] as { criteria: Record<string, string> }
          answers.resolve = choiceAnswer(resolvePick(item, criteria), Object.keys(criteria))
        }
      }
      return Promise.resolve(answers)
    },
  }
}
