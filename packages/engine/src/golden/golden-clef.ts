// A test helper for the golden harness: a fake Clef that knows the labels.
import type { ClefClient } from '../clef.ts'
import { LineKind, Role, Split } from '../output.ts'
import { unitSystemOptions } from '../stages/unit-system.ts'
import { choiceAnswer, extractAnswers } from '../testing.ts'
import type { GoldenLine } from './golden-set.ts'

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
      }
      return Promise.resolve(answers)
    },
  }
}
