// The one field registry: the only place a field is defined (docs/spec/query-model.md,
// "Module shape"). Each entry owns how its predicate parses, normalises, prints and is
// labelled as a chip, plus the filter sheet's UI metadata. The server-side compiler
// (#95) reads the same entries: it dispatches on a node with `fieldOf(node)` and reads
// `values`, `cardinality` and `kind` from the entry, so a new field is one entry here.
import { TAXONOMY } from './taxonomy.ts'
import type { TaxonomyValue } from './taxonomy.ts'
import { closest, formatValue, formatWord, slugify, sortedUnique } from './syntax.ts'
import type { ValueToken } from './syntax.ts'
import { DIMENSIONS, MAX_DAYS, MAX_MINUTES } from './types.ts'
import type { DimensionField, FieldName, Leaf, Node, ParseError, TimeOp } from './types.ts'

export type FieldInput = {
  op: string | null
  opSpan: { start: number; end: number } | null
  values: ValueToken[]
  /** The span of the whole value list. */
  span: { start: number; end: number }
}

export type FieldParse = { node: Leaf } | { errors: ParseError[] }

export type FieldUi = {
  /** Position in the filter sheet (docs/spec/search-and-library.md); null for no sheet row. */
  row: number | null
  control: 'tri-state-chips' | 'toggle-chips' | 'single-select-chips' | 'autocomplete' | 'none'
  /** What typeahead offers for this field's values. */
  typeahead: 'taxonomy-values' | 'kb-nodes' | 'user-tags' | 'none'
}

type FieldBase = {
  name: FieldName
  ui: FieldUi
  /** Parse the operator and values after `name:`. */
  parse(input: FieldInput): FieldParse
  /** Canonicalise a leaf of this field (the tree-level rules live in `normalise`). */
  normalise(leaf: Leaf): Leaf
  /** Whether a leaf belongs to this field. */
  owns(leaf: Leaf): boolean
  /** The predicate text without any leading `-`. */
  print(leaf: Leaf): string
  /** The plain-English chip label for the filter UI. */
  chip(leaf: Leaf, negated: boolean): string
}

export type DimensionDef = FieldBase & {
  kind: 'dimension'
  name: DimensionField
  label: string
  cardinality: 'single' | 'multi'
  values: TaxonomyValue[]
}
export type TagDef = FieldBase & { kind: 'tag'; name: 'tag' }
export type IngDef = FieldBase & { kind: 'ing'; name: 'ing' }
export type IsDef = FieldBase & { kind: 'is'; name: 'is'; values: TaxonomyValue[] }
export type TimeDef = FieldBase & { kind: 'time'; name: 'time' }
export type CookedDef = FieldBase & { kind: 'cooked'; name: 'cooked' }
export type TitleDef = FieldBase & { kind: 'title'; name: 'title' }
export type Field = DimensionDef | TagDef | IngDef | IsDef | TimeDef | CookedDef | TitleDef

const err = (message: string, start: number, end: number, suggestion?: string): ParseError =>
  suggestion === undefined ? { message, start, end } : { message, start, end, suggestion }

const fail = (...errors: ParseError[]): { errors: ParseError[] } => ({ errors })

const lowerFirst = (text: string): string =>
  /^[A-Z][a-z]/.test(text) && !/[A-Z]/.test(text.slice(1))
    ? text.charAt(0).toLowerCase() + text.slice(1)
    : text

const joinOr = (items: string[]): string => items.join(' or ')

const plural = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const h = hours === 1 ? '1 hour' : `${hours} hours`
  return rest === 0 ? h : `${h} ${rest} min`
}

function formatDays(days: number): string {
  return days % 7 === 0 ? plural(days / 7, 'week') : plural(days, 'day')
}

/** A single-valued field refuses a list; an operator-less field refuses an operator. */
function checkShape(
  name: string,
  input: FieldInput,
  shape: { single: boolean; operators: boolean },
): ParseError[] {
  const errors: ParseError[] = []
  if (input.op !== null && !shape.operators && input.opSpan) {
    errors.push(err(`'${name}' does not take an operator`, input.opSpan.start, input.opSpan.end))
  }
  if (shape.single && input.values.length > 1) {
    errors.push(err(`'${name}' takes a single value`, input.span.start, input.span.end))
  }
  const empty = input.values.find((token) => token.text.trim() === '')
  if (empty) errors.push(err('expected a non-empty value', empty.start, empty.end))
  return errors
}

const isUnknownToken = (token: ValueToken): boolean => token.text.trim().toLowerCase() === 'unknown'

/** `slug` or a display label (spaces or hyphens for underscores), to the slug. */
export function resolveDimensionValue(dimension: DimensionField, text: string): string | null {
  const key = slugify(text)
  for (const value of TAXONOMY[dimension].values) {
    if (value.slug === key || slugify(value.label) === key) return value.slug
  }
  return null
}

function suggestValue(values: TaxonomyValue[], text: string): string | undefined {
  const byKey = new Map<string, string>()
  for (const value of values) {
    byKey.set(value.slug, value.slug)
    byKey.set(slugify(value.label), value.slug)
  }
  const match = closest(slugify(text), [...byKey.keys()])
  return match === null ? undefined : byKey.get(match)
}

function listChip(
  prefix: string,
  negatedPrefix: string,
  items: string[],
  negated: boolean,
): string {
  return `${negated ? negatedPrefix : prefix} ${joinOr(items)}`
}

function dimensionField(name: DimensionField, row: number): DimensionDef {
  const dimension = TAXONOMY[name]
  const labelOf = (slug: string): string =>
    dimension.values.find((value) => value.slug === slug)?.label ?? slug
  return {
    kind: 'dimension',
    name,
    label: dimension.label,
    cardinality: dimension.cardinality,
    values: dimension.values,
    ui: { row, control: 'tri-state-chips', typeahead: 'taxonomy-values' },
    owns: (leaf) => (leaf.kind === 'in' || leaf.kind === 'unknown') && leaf.field === name,
    parse(input) {
      const errors = checkShape(name, input, { single: false, operators: false })
      const unknown = input.values.find(isUnknownToken)
      if (unknown && input.values.length > 1) {
        errors.push(
          err("'unknown' cannot be combined with other values", unknown.start, unknown.end),
        )
      }
      if (errors.length > 0) return fail(...errors)
      if (unknown) return { node: { kind: 'unknown', field: name } }
      const values: string[] = []
      for (const token of input.values) {
        const slug = resolveDimensionValue(name, token.text)
        if (slug === null) {
          const suggestion = suggestValue(dimension.values, token.text)
          const didYouMean = suggestion === undefined ? '' : `, did you mean '${suggestion}'?`
          errors.push(
            err(`unknown ${name} '${token.text}'${didYouMean}`, token.start, token.end, suggestion),
          )
        } else values.push(slug)
      }
      if (errors.length > 0) return fail(...errors)
      return { node: { kind: 'in', field: name, values: sortedUnique(values) } }
    },
    normalise(leaf) {
      if (leaf.kind !== 'in') return leaf
      const values = leaf.values.map(
        (value) => resolveDimensionValue(name, value) ?? value.trim().toLowerCase(),
      )
      return { ...leaf, values: sortedUnique(values) }
    },
    print(leaf) {
      if (leaf.kind === 'unknown') return `${name}:unknown`
      if (leaf.kind !== 'in') throw new Error(`not a ${name} predicate`)
      return `${name}:${leaf.values.map(formatValue).join(',')}`
    },
    chip(leaf, negated) {
      if (leaf.kind === 'unknown') return `${dimension.label} ${negated ? 'set' : 'not set'}`
      if (leaf.kind !== 'in') throw new Error(`not a ${name} predicate`)
      const labels = leaf.values.map(labelOf)
      return negated ? `Not ${joinOr(labels.map(lowerFirst))}` : joinOr(labels)
    },
  }
}

/** Free-text values (user tags, knowledge base slugs): trimmed, lowercased, sorted, unique. */
function textListField<K extends 'tag' | 'ing'>(
  name: K,
  ui: FieldUi,
  chip: (items: string[], negated: boolean) => string,
): FieldBase & { kind: K; name: K } {
  return {
    kind: name,
    name,
    ui,
    owns: (leaf) => leaf.kind === 'in' && leaf.field === name,
    parse(input) {
      const errors = checkShape(name, input, { single: false, operators: false })
      if (errors.length > 0) return fail(...errors)
      const values = sortedUnique(input.values.map((token) => token.text.trim().toLowerCase()))
      return { node: { kind: 'in', field: name, values } }
    },
    normalise: (leaf) =>
      leaf.kind === 'in'
        ? { ...leaf, values: sortedUnique(leaf.values.map((value) => value.trim().toLowerCase())) }
        : leaf,
    print(leaf) {
      if (leaf.kind !== 'in') throw new Error(`not a ${name} predicate`)
      return `${name}:${leaf.values.map(formatValue).join(',')}`
    },
    chip(leaf, negated) {
      if (leaf.kind !== 'in') throw new Error(`not a ${name} predicate`)
      return chip(
        leaf.values.map((value) => value.replaceAll(/[-_]+/g, ' ')),
        negated,
      )
    },
  }
}

const IS_VALUES: TaxonomyValue[] = [{ slug: 'favourite', label: 'Favourite' }]

const isField: IsDef = {
  kind: 'is',
  name: 'is',
  values: IS_VALUES,
  ui: { row: 1, control: 'toggle-chips', typeahead: 'taxonomy-values' },
  owns: (leaf) => leaf.kind === 'in' && leaf.field === 'is',
  parse(input) {
    const errors = checkShape('is', input, { single: false, operators: false })
    const values: string[] = []
    for (const token of input.values) {
      const key = token.text.trim().toLowerCase()
      if (IS_VALUES.some((value) => value.slug === key)) values.push(key)
      else {
        const suggestion = suggestValue(IS_VALUES, key)
        const message =
          suggestion === undefined
            ? `unknown value '${token.text}' for is`
            : `unknown value '${token.text}' for is, did you mean '${suggestion}'?`
        errors.push(err(message, token.start, token.end, suggestion))
      }
    }
    if (errors.length > 0) return fail(...errors)
    return { node: { kind: 'in', field: 'is', values: sortedUnique(values) } }
  },
  normalise: (leaf) =>
    leaf.kind === 'in'
      ? { ...leaf, values: sortedUnique(leaf.values.map((v) => v.trim().toLowerCase())) }
      : leaf,
  print(leaf) {
    if (leaf.kind !== 'in') throw new Error('not an is predicate')
    return `is:${leaf.values.join(',')}`
  },
  chip: (_leaf, negated) => (negated ? 'Not favourites' : 'Favourites'),
}

const TIME_OPS = new Set<string>(['<', '<=', '>', '>='])

export function parseMinutes(text: string): number | null {
  const match = /^(?:(\d+)h(?:(\d+)m?)?|(\d+)m?)$/i.exec(text.trim())
  if (!match) return null
  if (match[3] !== undefined) return Number(match[3])
  return Number(match[1]) * 60 + Number(match[2] ?? 0)
}

const timeField: TimeDef = {
  kind: 'time',
  name: 'time',
  ui: { row: 3, control: 'single-select-chips', typeahead: 'none' },
  owns: (leaf) => leaf.kind === 'cmp' || (leaf.kind === 'unknown' && leaf.field === 'time'),
  parse(input) {
    const errors = checkShape('time', input, { single: true, operators: true })
    const token = input.values[0]
    if (errors.length > 0 || !token) return fail(...errors)
    if (isUnknownToken(token)) {
      if (input.op !== null && input.opSpan) {
        return fail(err("'unknown' cannot take an operator", input.opSpan.start, input.opSpan.end))
      }
      return { node: { kind: 'unknown', field: 'time' } }
    }
    const minutes = parseMinutes(token.text)
    if (minutes !== null && minutes > MAX_MINUTES) {
      return fail(err(`time is too long (${MAX_MINUTES} minutes at most)`, token.start, token.end))
    }
    if (minutes === null) {
      return fail(
        err(`invalid time '${token.text}', try 30, 30m, 1h or 1h30`, token.start, token.end),
      )
    }
    const op = input.op ?? '<='
    if (!TIME_OPS.has(op)) return fail(err(`invalid operator '${op}'`, token.start, token.end))
    return { node: { kind: 'cmp', field: 'time', op: op as TimeOp, minutes } }
  },
  normalise: (leaf) => leaf,
  print(leaf) {
    if (leaf.kind === 'unknown') return 'time:unknown'
    if (leaf.kind !== 'cmp') throw new Error('not a time predicate')
    return `time:${leaf.op}${leaf.minutes}`
  },
  chip(leaf, negated) {
    if (leaf.kind === 'unknown') return negated ? 'Time set' : 'Time not set'
    if (leaf.kind !== 'cmp') throw new Error('not a time predicate')
    const amount = formatMinutes(leaf.minutes)
    const text = {
      '<': `Under ${amount}`,
      '<=': `Up to ${amount}`,
      '>': `Over ${amount}`,
      '>=': `${amount} or more`,
    }[leaf.op]
    return negated ? `Not ${lowerFirst(text)}` : text
  },
}

const cookedField: CookedDef = {
  kind: 'cooked',
  name: 'cooked',
  ui: { row: 1, control: 'toggle-chips', typeahead: 'none' },
  owns: (leaf) => leaf.kind === 'cooked' || leaf.kind === 'never-cooked',
  parse(input) {
    const errors = checkShape('cooked', input, { single: true, operators: true })
    const token = input.values[0]
    if (errors.length > 0 || !token) return fail(...errors)
    if (token.text.trim().toLowerCase() === 'never') {
      if (input.op !== null && input.opSpan) {
        return fail(err("'never' cannot take an operator", input.opSpan.start, input.opSpan.end))
      }
      return { node: { kind: 'never-cooked' } }
    }
    if (input.op !== '<' && input.op !== '>') {
      return fail(err("cooked needs '<' or '>', for example cooked:<14d", token.start, token.end))
    }
    const match = /^(\d+)([dw])$/i.exec(token.text.trim())
    const count = match ? Number(match[1]) : 0
    if (!match || count < 1) {
      return fail(err(`invalid duration '${token.text}', try 14d or 2w`, token.start, token.end))
    }
    const days = match[2]?.toLowerCase() === 'w' ? count * 7 : count
    if (days > MAX_DAYS) {
      return fail(err(`duration is too long (${MAX_DAYS} days at most)`, token.start, token.end))
    }
    return { node: { kind: 'cooked', op: input.op, days } }
  },
  normalise: (leaf) => leaf,
  print(leaf) {
    if (leaf.kind === 'never-cooked') return 'cooked:never'
    if (leaf.kind !== 'cooked') throw new Error('not a cooked predicate')
    const amount = leaf.days % 7 === 0 ? `${leaf.days / 7}w` : `${leaf.days}d`
    return `cooked:${leaf.op}${amount}`
  },
  chip(leaf, negated) {
    if (leaf.kind === 'never-cooked') return negated ? 'Cooked before' : 'Never cooked'
    if (leaf.kind !== 'cooked') throw new Error('not a cooked predicate')
    const amount = formatDays(leaf.days)
    if (leaf.op === '<') return negated ? `Not cooked in ${amount}` : `Cooked in the last ${amount}`
    return negated ? `Not cooked over ${amount} ago` : `Last cooked over ${amount} ago`
  },
}

const titleField: TitleDef = {
  kind: 'title',
  name: 'title',
  ui: { row: null, control: 'none', typeahead: 'none' },
  owns: (leaf) => leaf.kind === 'text',
  parse(input) {
    const errors = checkShape('title', input, { single: true, operators: false })
    const token = input.values[0]
    if (errors.length > 0 || !token) return fail(...errors)
    return { node: { kind: 'text', field: 'title', text: token.text.trim().toLowerCase() } }
  },
  normalise: (leaf) =>
    leaf.kind === 'text' ? { ...leaf, text: leaf.text.trim().toLowerCase() } : leaf,
  print(leaf) {
    if (leaf.kind !== 'text') throw new Error('not a title predicate')
    return formatWord(leaf.text)
  },
  chip(leaf, negated) {
    if (leaf.kind !== 'text') throw new Error('not a title predicate')
    return `${negated ? 'Not in title' : 'Title'}: ${leaf.text}`
  },
}

const tagField = textListField(
  'tag',
  { row: 12, control: 'tri-state-chips', typeahead: 'user-tags' },
  (items, negated) => listChip('Tagged', 'Not tagged', items, negated),
)

const ingField = textListField(
  'ing',
  { row: 8, control: 'autocomplete', typeahead: 'kb-nodes' },
  (items, negated) => listChip('With', 'Without', items, negated),
)

// Filter sheet rows after the quick row: meal 2, time 3, protein 4, carb 5, cuisine 6,
// diet 7, ingredients 8, effort 9, method 10, equipment 11, tags 12.
const DIMENSION_ROWS: Record<DimensionField, number> = {
  meal: 2,
  protein: 4,
  carb: 5,
  cuisine: 6,
  diet: 7,
  effort: 9,
  method: 10,
  equipment: 11,
}

export const fields: Record<FieldName, Field> = {
  ...(Object.fromEntries(
    DIMENSIONS.map((name) => [name, dimensionField(name, DIMENSION_ROWS[name])]),
  ) as Record<DimensionField, DimensionDef>),
  tag: tagField,
  ing: ingField,
  is: isField,
  time: timeField,
  cooked: cookedField,
  title: titleField,
}

export const fieldNames = Object.keys(fields) as FieldName[]

/** Case-insensitive lookup of a typed field name. */
export function lookupField(name: string): Field | null {
  const key = name.toLowerCase()
  return Object.hasOwn(fields, key) ? fields[key as FieldName] : null
}

/** The registry entry that owns a leaf node. */
export function fieldOf(leaf: Leaf): Field {
  const field = Object.values(fields).find((candidate) => candidate.owns(leaf))
  if (!field) throw new Error(`no field owns a ${leaf.kind} node`)
  return field
}

export function isLeaf(node: Node): node is Leaf {
  return node.kind !== 'and' && node.kind !== 'or' && node.kind !== 'not'
}
