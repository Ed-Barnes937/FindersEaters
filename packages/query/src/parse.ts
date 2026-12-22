// The text form (docs/spec/query-model.md, "Text syntax"): a hand-written recursive
// descent over the characters, so every error carries a span. Syntax problems (an
// unclosed bracket or quote) stop the parse; value problems (an unknown cuisine) are
// collected and the parse carries on, so one pass reports them all.
import { normaliseNode } from './normalise.ts'
import { closest } from './syntax.ts'
import type { ValueToken } from './syntax.ts'
import { fieldNames, lookupField } from './registry.ts'
import { MAX_PREDICATES, MAX_TEXT_LENGTH } from './types.ts'
import type { Leaf, Node, ParseError, ParseResult } from './types.ts'
import type { FieldInput } from './registry.ts'

class SyntaxFailure extends Error {
  readonly error: ParseError
  constructor(error: ParseError) {
    super(error.message)
    this.error = error
  }
}

const isSpace = (char: string | undefined): boolean => char !== undefined && /\s/.test(char)
const stopsBareRun = (char: string): boolean => /[\s()"]/.test(char)

class Parser {
  readonly errors: ParseError[] = []
  private pos = 0
  private predicates = 0
  private limitReported = false
  private readonly text: string

  constructor(text: string) {
    this.text = text
  }

  parseQuery(): Node | null {
    this.skipSpace()
    if (this.atEnd()) return null
    const root = this.parseOr()
    this.skipSpace()
    if (!this.atEnd()) {
      throw new SyntaxFailure({ message: "unexpected ')'", start: this.pos, end: this.pos + 1 })
    }
    return root
  }

  private atEnd(): boolean {
    return this.pos >= this.text.length
  }

  private skipSpace(): void {
    while (isSpace(this.text[this.pos])) this.pos += 1
  }

  private peekRun(): { text: string; end: number } {
    let end = this.pos
    while (end < this.text.length && !stopsBareRun(this.text.charAt(end))) end += 1
    return { text: this.text.slice(this.pos, end), end }
  }

  private atOr(): boolean {
    this.skipSpace()
    return this.peekRun().text === 'OR'
  }

  private parseOr(): Node | null {
    const alternatives: (Node | null)[] = [this.parseAnd()]
    while (this.atOr()) {
      const start = this.pos
      this.pos += 2
      this.skipSpace()
      if (this.atEnd() || this.text[this.pos] === ')' || this.atOr()) {
        throw new SyntaxFailure({
          message: "expected a search term after 'OR'",
          start,
          end: start + 2,
        })
      }
      alternatives.push(this.parseAnd())
    }
    return this.group('or', alternatives)
  }

  private parseAnd(): Node | null {
    const terms: (Node | null)[] = []
    for (;;) {
      this.skipSpace()
      if (this.atEnd() || this.text[this.pos] === ')') break
      if (this.atOr()) {
        if (terms.length === 0) {
          throw new SyntaxFailure({
            message: "expected a search term before 'OR'",
            start: this.pos,
            end: this.pos + 2,
          })
        }
        break
      }
      terms.push(this.parseUnary())
    }
    return this.group('and', terms)
  }

  private group(kind: 'and' | 'or', parts: (Node | null)[]): Node | null {
    const children = parts.filter((part): part is Node => part !== null)
    if (children.length === 0) return null
    return children.length === 1 ? (children[0] ?? null) : { kind, children }
  }

  private parseUnary(): Node | null {
    if (this.text[this.pos] === '-') {
      const start = this.pos
      this.pos += 1
      const next = this.text[this.pos]
      if (next === undefined || isSpace(next) || next === ')') {
        throw new SyntaxFailure({
          message: "expected a search term after '-'",
          start,
          end: start + 1,
        })
      }
      const child = this.parseUnary()
      return child === null ? null : { kind: 'not', child }
    }
    return this.parsePrimary()
  }

  private parsePrimary(): Node | null {
    const open = this.pos
    if (this.text[open] === '(') {
      this.pos += 1
      this.skipSpace()
      if (this.text[this.pos] === ')') {
        throw new SyntaxFailure({
          message: "expected a search term inside '()'",
          start: open,
          end: this.pos + 1,
        })
      }
      const inner = this.parseOr()
      this.skipSpace()
      if (this.text[this.pos] !== ')') {
        throw new SyntaxFailure({ message: "unclosed '('", start: open, end: open + 1 })
      }
      this.pos += 1
      return inner
    }
    const leaf = this.parseLeaf()
    if (leaf !== null) this.countPredicate(open)
    return leaf
  }

  private countPredicate(start: number): void {
    this.predicates += 1
    if (this.predicates > MAX_PREDICATES && !this.limitReported) {
      this.limitReported = true
      this.errors.push({
        message: `too many filters (${MAX_PREDICATES} at most)`,
        start,
        end: this.pos,
      })
    }
  }

  private parseLeaf(): Node | null {
    const start = this.pos
    if (this.text[start] === '"') return this.wordLeaf(this.readQuoted())
    const run = this.peekRun()
    const colon = run.text.indexOf(':')
    if (colon === -1) {
      this.pos = run.end
      return this.wordLeaf({ text: run.text, start, end: run.end, quoted: false })
    }
    const name = run.text.slice(0, colon)
    this.pos = start + colon + 1
    const input = this.readValues()
    const nameEnd = start + colon
    if (name === '') {
      this.errors.push({ message: 'expected a field name before the colon', start, end: start + 1 })
      return null
    }
    const field = lookupField(name)
    if (!field) {
      const suggestion = closest(name, fieldNames) ?? undefined
      const didYouMean = suggestion === undefined ? '' : `, did you mean '${suggestion}'?`
      this.errors.push({
        message: `unknown field '${name}'${didYouMean}`,
        start,
        end: nameEnd,
        ...(suggestion === undefined ? {} : { suggestion }),
      })
      return null
    }
    if (input.values.length === 0) {
      this.errors.push({ message: `expected a value after "${name}:"`, start, end: nameEnd + 1 })
      return null
    }
    if (input.trailingComma !== null) {
      this.errors.push({
        message: 'expected a value after ","',
        start: input.trailingComma,
        end: input.trailingComma + 1,
      })
      return null
    }
    return this.fromField(field.parse(input))
  }

  private fromField(
    result: ReturnType<NonNullable<ReturnType<typeof lookupField>>['parse']>,
  ): Leaf | null {
    if ('errors' in result) {
      this.errors.push(...result.errors)
      return null
    }
    return result.node
  }

  private wordLeaf(token: ValueToken): Node | null {
    const title = lookupField('title')
    if (!title) throw new Error('the title field is not registered')
    return this.fromField(
      title.parse({
        op: null,
        opSpan: null,
        values: [token],
        span: { start: token.start, end: token.end },
      }),
    )
  }

  /** The operator and comma-separated values after `field:`. */
  private readValues(): FieldInput & { trailingComma: number | null } {
    let op: string | null = null
    let opSpan: { start: number; end: number } | null = null
    const first = this.text[this.pos]
    if (first === '<' || first === '>') {
      const length = this.text[this.pos + 1] === '=' ? 2 : 1
      op = this.text.slice(this.pos, this.pos + length)
      opSpan = { start: this.pos, end: this.pos + length }
      this.pos += length
    }
    const values: ValueToken[] = []
    let trailingComma: number | null = null
    for (;;) {
      const token = this.readValue()
      if (token === null) break
      values.push(token)
      trailingComma = null
      if (this.text[this.pos] !== ',') break
      trailingComma = this.pos
      this.pos += 1
    }
    const span = {
      start: values[0]?.start ?? this.pos,
      end: values[values.length - 1]?.end ?? this.pos,
    }
    return { op, opSpan, values, span, trailingComma }
  }

  private readValue(): ValueToken | null {
    const start = this.pos
    const char = this.text[start]
    if (char === '"') return this.readQuoted()
    let end = start
    while (end < this.text.length) {
      const c = this.text.charAt(end)
      if (stopsBareRun(c) || c === ',') break
      end += 1
    }
    if (end === start) return null
    this.pos = end
    return { text: this.text.slice(start, end), start, end, quoted: false }
  }

  private readQuoted(): ValueToken {
    const start = this.pos
    let text = ''
    let i = start + 1
    while (i < this.text.length) {
      const char = this.text.charAt(i)
      if (char === '\\' && i + 1 < this.text.length) {
        text += this.text.charAt(i + 1)
        i += 2
      } else if (char === '"') {
        this.pos = i + 1
        return { text, start, end: i + 1, quoted: true }
      } else {
        text += char
        i += 1
      }
    }
    throw new SyntaxFailure({ message: 'unclosed quote', start, end: this.text.length })
  }
}

/** Parse query text. The tree is null when there are errors: never guess at a query. */
export function parse(text: string): ParseResult {
  if (text.length > MAX_TEXT_LENGTH) {
    return {
      tree: null,
      errors: [
        {
          message: `query is too long (${MAX_TEXT_LENGTH} characters at most)`,
          start: MAX_TEXT_LENGTH,
          end: text.length,
        },
      ],
    }
  }
  const parser = new Parser(text)
  let root: Node | null = null
  try {
    root = parser.parseQuery()
  } catch (error) {
    if (!(error instanceof SyntaxFailure)) throw error
    parser.errors.push(error.error)
  }
  if (parser.errors.length > 0) {
    return { tree: null, errors: parser.errors.toSorted((a, b) => a.start - b.start) }
  }
  const normalised = root === null ? null : normaliseNode(root)
  return { tree: { v: 1, root: normalised }, errors: [] }
}
