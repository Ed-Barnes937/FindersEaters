import type { Flag, Line, Part, TextSpan } from './output.ts'
import type { SourceDocument } from './source.ts'

/**
 * A flag as a stage raises it: the question without its highlight span, which
 * is read off the decided line once every stage has run (a stage often raises
 * a flag before the field it asks about is settled).
 */
export type Question = Omit<Flag, 'span' | 'related'> & Partial<Pick<Flag, 'related'>>

/**
 * The flag review shows (docs/spec/engine-pipeline.md section 5): a line flag
 * highlights its field's words in the original line, else the answer's words,
 * else the whole line; a recipe-level flag, or one on a line the recipe no
 * longer has, highlights nothing.
 */
export function asked(question: Question, lines: Line[], input: SourceDocument): Flag {
  const flag = { ...question, span: null, related: question.related ?? null }
  const { target } = question
  if (target.scope !== 'line') return flag
  const original = input.ingredientLines[target.lineIndex]
  if (!original) return flag
  const part = lines[target.lineIndex]?.parts[target.partIndex]
  const span = (part && fieldSpan(part, target.field)) ??
    spanIn(question.answer) ?? [0, original.text.length]
  return { ...flag, span }
}

/** The words of a part's field, joined from its pieces: an amount takes its unit and any second measure. */
function fieldSpan(part: Part, field: string): TextSpan | null {
  switch (field) {
    case 'quantity': {
      const quantity = part.quantity.value
      if (!quantity) return null
      return join([quantity.span, part.unit.value?.span, quantity.arithmetic?.second.span])
    }
    case 'unit':
    case 'size':
    case 'ingredient':
    case 'prep':
    case 'note':
      return part[field].value?.span ?? null
    default:
      return null
  }
}

/** The span of an answer that carries one (a text field or measure read from Clef's labels). */
function spanIn(answer: unknown): TextSpan | null {
  if (typeof answer !== 'object' || answer === null || !('span' in answer)) return null
  const { span } = answer
  return Array.isArray(span) && span.length === 2 ? (span as TextSpan) : null
}

function join(spans: (TextSpan | null | undefined)[]): TextSpan {
  const present = spans.filter((s): s is TextSpan => !!s)
  return [Math.min(...present.map((s) => s[0])), Math.max(...present.map((s) => s[1]))]
}
