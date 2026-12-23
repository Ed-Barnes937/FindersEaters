// Fixtures for the scale tests: build an engine output line from the original
// text, finding each span in it, so tests read as the recipe lines they cover.
import type { Line, Measure, Part } from '@finders-eaters/engine/output'

const rule = <T>(value: T) => ({ source: 'rule' as const, value })
const unknown = { source: null, value: null } as const

export interface Spec {
  /** The amount as written ("2-3", "1½"), found in the text; `from` skips earlier matches. */
  qty: string
  min: number
  max?: number
  from?: number
  unit?: { text: string; id: string; from?: number }
  /** A slashed conversion ("9oz"): its amount text, number and unit id. */
  alt?: { qty: string; min: number; max?: number; unit: string }
  /** A second arithmetic measure ("2 tbsp" in "1 cup plus 2 tbsp"). */
  arith?: { operator: 'plus' | 'minus'; qty: string; min: number; max?: number; unit: string }
  pack?: { qty: string; min: number; unit: string }
  canonical?: {
    dimension: 'mass' | 'volume' | 'count'
    unit: 'g' | 'ml' | 'count'
    min: number
    max?: number
  }
}

const span = (text: string, find: string, from = 0): [number, number] => {
  const at = text.indexOf(find, from)
  if (at < 0) throw new Error(`"${find}" not in "${text}"`)
  return [at, at + find.length]
}

/** The first run of letters in `text` from `from`: a measure's unit word ("oz" in "9oz"). */
const unitSpanFrom = (text: string, from: number): [number, number] => {
  const match = /\p{L}+/u.exec(text.slice(from))
  if (!match) throw new Error(`no unit after ${from} in "${text}"`)
  return [from + match.index, from + match.index + match[0].length]
}

export function line(index: number, text: string, specs: Spec[]): Line {
  const parts: Part[] = specs.map((s, i) => {
    const measure = (qty: string, min: number, max: number | undefined, unit: string): Measure => ({
      text: qty,
      span: span(text, qty),
      min,
      max: max ?? min,
      unit,
      unitSpan: unitSpanFrom(text, span(text, qty)[0]),
    })
    return {
      index: i,
      kind: rule('quantified' as const),
      quantity: rule({
        text: s.qty,
        span: span(text, s.qty, s.from),
        min: s.min,
        max: s.max ?? s.min,
        alternative: s.alt
          ? (() => {
              const at = text.indexOf(s.alt.qty, text.indexOf('/'))
              return {
                text: s.alt.qty,
                span: [at, at + s.alt.qty.length] as [number, number],
                min: s.alt.min,
                max: s.alt.max ?? s.alt.min,
                unit: s.alt.unit,
                unitSpan: unitSpanFrom(text, at + s.alt.qty.length),
              }
            })()
          : null,
        arithmetic: s.arith
          ? {
              operator: s.arith.operator,
              second: (() => {
                const at = text.lastIndexOf(s.arith.qty)
                return {
                  text: s.arith.qty,
                  span: [at, at + s.arith.qty.length] as [number, number],
                  min: s.arith.min,
                  max: s.arith.max ?? s.arith.min,
                  unit: s.arith.unit,
                  unitSpan: unitSpanFrom(text, at + s.arith.qty.length),
                }
              })(),
            }
          : null,
      }),
      unit: rule(
        s.unit
          ? {
              id: s.unit.id,
              text: s.unit.text,
              span: span(text, s.unit.text, s.unit.from),
              modifier: null,
            }
          : null,
      ),
      size: rule(
        s.pack
          ? {
              text: s.pack.qty,
              span: span(text, s.pack.qty),
              pack: measure(s.pack.qty, s.pack.min, undefined, s.pack.unit),
            }
          : null,
      ),
      ingredient: unknown,
      prep: unknown,
      note: unknown,
      optional: rule(false),
      resolution: unknown,
      canonical: s.canonical
        ? rule({
            dimension: s.canonical.dimension,
            unit: s.canonical.unit,
            min: s.canonical.min,
            max: s.canonical.max ?? s.canonical.min,
          })
        : unknown,
    }
  })
  return {
    index,
    normalised: text,
    offsets: [],
    role: rule('ingredient' as const),
    split: rule('single' as const),
    parts,
  }
}

/** A line that is not quantified (a header, "salt, to taste"). */
export const plain = (index: number, role: 'header' | 'ingredient' = 'ingredient'): Line => ({
  index,
  normalised: '',
  offsets: [],
  role: rule(role),
  split: null,
  parts: [],
})
