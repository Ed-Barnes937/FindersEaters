import type { EngineConfig } from '../config.ts'
import type { TextField } from '../output.ts'
import type { Normalised } from './normalise.ts'
import { headTokens, type Reading } from './extract.ts'
import { tokenise, type Token } from './extract-quantity.ts'

type ExtractRules = EngineConfig['rules']['extract']

/** The words of an ingredient line, read around its measure. */
export interface Words {
  ingredient: TextField | null
  prep: TextField | null
  note: TextField | null
  /** A note matching "optional" marks the line optional. */
  optional: boolean
}

/** A [start, end) range of the normalised line. */
type Piece = [number, number]

/**
 * The rules' proposal for the line's words, once they have read its measure;
 * Clef's token labels confirm it before it applies silently (run.ts).
 * The rest of the head (the text before the first comma) is the ingredient,
 * after a part-used lead ("Juice of"), a filler "of" and a prep run that
 * starts with an adverb ("freshly ground"). Each clause after the first comma
 * is a note when it starts with a note word, otherwise a prep run, optionally
 * followed by a note ("crumbled into 500ml boiling water"). Bracketed asides
 * are notes. Returns null to leave the words to Clef when a clause or a lead
 * has a shape the rules do not know, or the fields would overlap.
 */
export function wordsByRule(
  original: string,
  normalised: Normalised,
  reading: Reading,
  rules: ExtractRules,
): Words | null {
  const lower = (t: Token | undefined) => t?.text.toLowerCase() ?? ''
  const isPrep = (tokens: Token[], i: number) =>
    rules.prepWords.includes(lower(tokens[i])) ||
    // "cut into chunks", but not "crumbled into 500ml boiling water".
    (lower(tokens[i]) === 'into' && rules.prepWords.includes(lower(tokens[i + 1])))
  const prep: Piece[] = []
  const notes: Piece[] = []

  // The head: a part-used lead, the measure, then the ingredient.
  const head = headTokens(normalised.text)
  const lead = head.slice(0, reading.lead)
  if (lead.length > 0) {
    if (!lead.every((t) => rules.partWords.includes(lower(t))) || lower(lead.at(-1)) !== 'of') {
      return null
    }
    prep.push([lead[0]!.start, lead.at(-1)!.end])
  }
  let i = reading.end
  if (lower(head[i]) === 'of') i += 1
  if (rules.prepAdverbs.includes(lower(head[i])) && isPrep(head, i + 1)) {
    prep.push([head[i]!.start, head[i + 1]!.end])
    i += 2
  }
  // The ingredient is the rest of the head, stray marks at its ends left out ("& ground cumin").
  const isWord = (t: Token) => /[\p{L}\p{N}]/u.test(t.text)
  const rest = head.slice(i)
  const first = rest.findIndex(isWord)
  const last = rest.findLastIndex(isWord)
  const ingredient: Piece | null = first < 0 ? null : [rest[first]!.start, rest[last]!.end]

  // The clauses after the first comma, and every bracketed aside.
  const { clauses, brackets } = tailOf(normalised.text)
  // A bracketed pack size the measure used is the size, not a note.
  notes.push(...brackets.filter(([start]) => start !== reading.aside?.[0]))
  for (const clause of clauses) {
    if (rules.noteStarts.includes(lower(clause[0]))) {
      notes.push([clause[0]!.start, clause.at(-1)!.end])
      continue
    }
    let run = 0
    while (
      run < clause.length &&
      (isPrep(clause, run) || rules.prepAdverbs.includes(lower(clause[run])))
    ) {
      run += 1
    }
    while (run > 0 && lower(clause[run - 1]) === 'and') run -= 1
    if (run === 0) return null
    prep.push([clause[0]!.start, clause[run - 1]!.end])
    if (run === clause.length) continue
    if (!rules.noteStarts.includes(lower(clause[run]))) return null
    notes.push([clause[run]!.start, clause.at(-1)!.end])
  }

  const merged = (pieces: Piece[]): Piece | null =>
    pieces.length === 0
      ? null
      : [Math.min(...pieces.map((p) => p[0])), Math.max(...pieces.map((p) => p[1]))]
  const fields = [ingredient, merged(prep), merged(notes)]
  const present = fields.filter((f) => f !== null)
  const overlap = present.some((a, x) =>
    present.some((b, y) => x !== y && a[0] < b[1] && b[0] < a[1]),
  )
  if (overlap) return null

  const field = (piece: Piece | null): TextField | null => {
    if (!piece) return null
    const start = normalised.offsets[piece[0]]![0]
    const end = normalised.offsets[piece[1] - 1]![1]
    return { text: original.slice(start, end), span: [start, end] }
  }
  const optional = notes.some(([start, end]) =>
    tokenise(normalised.text.slice(start, end)).some((t) => rules.optionalWords.includes(lower(t))),
  )
  return {
    ingredient: field(fields[0]!),
    prep: field(fields[1]!),
    note: field(fields[2]!),
    optional,
  }
}

/**
 * The line after its head: the clauses after the first top-level comma or
 * semicolon (bracketed asides left out), and each top-level bracketed aside
 * anywhere in the line, brackets included.
 */
function tailOf(text: string): { clauses: Token[][]; brackets: Piece[] } {
  const clauses: Token[][] = []
  const brackets: Piece[] = []
  let depth = 0
  let open = 0
  let current: Token[] | null = null
  for (const token of tokenise(text)) {
    if (token.text === '(' || token.text === '[') {
      if (depth === 0) open = token.start
      depth += 1
    } else if (token.text === ')' || token.text === ']') {
      if (depth === 1) brackets.push([open, token.end])
      depth = Math.max(0, depth - 1)
    } else if (depth === 0 && (token.text === ',' || token.text === ';')) {
      if (current && current.length > 0) clauses.push(current)
      current = []
    } else if (depth === 0 && current) current.push(token)
  }
  if (current && current.length > 0) clauses.push(current)
  return { clauses, brackets }
}
