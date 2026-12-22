// The query tree and its text-level types (docs/spec/query-model.md, "Abstract structure").

export const DIMENSIONS = [
  'meal',
  'cuisine',
  'protein',
  'carb',
  'method',
  'effort',
  'equipment',
  'diet',
] as const

export type DimensionField = (typeof DIMENSIONS)[number]
export type SetField = DimensionField | 'tag' | 'ing' | 'is'
export type FieldName = SetField | 'time' | 'cooked' | 'title'

export type TimeOp = '<' | '<=' | '>' | '>='
export type CookedOp = '<' | '>'

export type Leaf =
  | { kind: 'in'; field: SetField; values: string[] }
  | { kind: 'unknown'; field: DimensionField | 'time' }
  | { kind: 'cmp'; field: 'time'; op: TimeOp; minutes: number }
  | { kind: 'cooked'; op: CookedOp; days: number }
  | { kind: 'never-cooked' }
  | { kind: 'text'; field: 'title'; text: string }

export type Node =
  | { kind: 'and'; children: Node[] }
  | { kind: 'or'; children: Node[] }
  | { kind: 'not'; child: Node }
  | Leaf

/** `root: null` is every recipe. `v` is the tree's format version. */
export type Query = { v: 1; root: Node | null }

/** A problem in the query text. `start` and `end` are UTF-16 offsets, end exclusive. */
export type ParseError = {
  message: string
  start: number
  end: number
  /** The replacement text for the span, when a close match exists (the "did you mean" fix). */
  suggestion?: string
}

export type ParseResult =
  | { tree: Query; errors: [] }
  | { tree: null; errors: ParseError[] }

export const MAX_TEXT_LENGTH = 500
export const MAX_PREDICATES = 32
