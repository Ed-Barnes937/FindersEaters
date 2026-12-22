// Test helpers for the engine's own tests and the golden harness.
import { defaultConfig } from './config.ts'
import type { ClefClient } from './clef.ts'
import type { EngineDeps } from './run.ts'
import type { SourceDocument, SourceLine } from './source.ts'
import { TokenLabel, wordTokens } from './stages/extract-labels.ts'

/** A Clef that is always down: every Clef-dependent decision stays unknown. */
export const unavailableClef: ClefClient = {
  ask: () => Promise.reject(new Error('Clef unavailable')),
}

export function testDeps(overrides: Partial<EngineDeps> = {}): EngineDeps {
  return { kb: { version: 'kb-test' }, clef: unavailableClef, config: defaultConfig, ...overrides }
}

export function sourceOf(
  lines: (string | SourceLine)[],
  overrides: Partial<SourceDocument> = {},
): SourceDocument {
  return {
    title: 'Test recipe',
    ingredientLines: lines.map((l) => (typeof l === 'string' ? { text: l } : l)),
    method: [],
    yield: null,
    times: {},
    sourceDomain: null,
    ...overrides,
  }
}

type ExtractField = Exclude<TokenLabel, 'filler'>
/** A field's text in the line, null for none, or a list of acceptable answers (as the golden set writes them). */
type FieldText = string | (string | null)[] | null

/** A fake Clef's answer to one Choice: `choice` at probability `p`, the rest shared out. */
export function choiceAnswer(choice: string, options: readonly string[], p = 1) {
  const rest = options.length > 1 ? (1 - p) / (options.length - 1) : 0
  return {
    choice,
    probabilities: Object.fromEntries(options.map((o) => [o, o === choice ? p : rest])),
  }
}

/**
 * A fake Clef's answers to one line's Extract questions: each word token
 * labelled with the field whose text holds it, filler otherwise, at
 * probability `p`; the span pick names the ingredient's tokens, or `none`.
 * Throws when a field's text is not a run of the line's word tokens.
 */
export function extractAnswers(
  line: string,
  fields: Partial<Record<ExtractField, FieldText>> = {},
  p = 1,
): Record<string, ReturnType<typeof choiceAnswer>> {
  const tokens = [...wordTokens(line)]
  const labels: TokenLabel[] = tokens.map(() => 'filler')
  const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}½¼¾⅓⅔⅛⅜⅝⅞]/gu, '')
  const slice = (a: number, b: number) => line.slice(tokens[a]![1].start, tokens[b]![1].end)
  /** The first run of unlabelled tokens whose text is `text`, punctuation and case aside. */
  const runOf = (text: string): [number, number] | null => {
    for (let a = 0; a < tokens.length; a += 1) {
      for (let b = a; b < tokens.length && labels[b] === 'filler'; b += 1) {
        if (norm(slice(a, b)) === norm(text)) return [a, b]
      }
    }
    return null
  }
  let span = 'none'
  for (const field of ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note'] as const) {
    const options = [fields[field] ?? null].flat()
    const texts = options.filter((o) => o !== null)
    if (texts.length === 0) continue
    const run = texts.map(runOf).find((r) => r !== null)
    if (!run) {
      if (options.includes(null)) continue
      throw new Error(`${field} "${texts.join('" or "')}" is not a run of word tokens in "${line}"`)
    }
    for (let i = run[0]; i <= run[1]; i += 1) labels[i] = field
    if (field === 'ingredient') span = slice(run[0], run[1])
  }
  return {
    ...Object.fromEntries(tokens.map(([id], i) => [id, choiceAnswer(labels[i]!, TokenLabel, p)])),
    ingredient_span: { choice: span, probabilities: { [span]: p } },
  }
}
