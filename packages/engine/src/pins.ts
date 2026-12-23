import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Question } from './flags.ts'
import { IngredientId, LineKind, Role, Split } from './output.ts'
import type { SourceDocument } from './source.ts'
import type { Taxonomy } from './taxonomy.ts'

/**
 * A pin: a correction as the engine reads it (docs/spec/engine-pipeline.md
 * section 6). A line pin is anchored by the original line's index, a part
 * index (0 for a line that was not split), the field and a hash of the
 * original line text as a guard. A recipe pin is keyed by field.
 */
export const Pin = z.discriminatedUnion('scope', [
  z.object({
    scope: z.literal('line'),
    lineIndex: z.int().min(0),
    partIndex: z.int().min(0),
    lineHash: z.string(),
    field: z.string(),
    value: z.unknown(),
  }),
  z.object({ scope: z.literal('recipe'), field: z.string(), value: z.unknown() }),
])
export type Pin = z.infer<typeof Pin>

/** The anchor guard: SHA-256 (hex) of the original line text. */
export function lineHash(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
 * The line fields read from pins so far, with the values each takes. An
 * `ingredient` pin is an ingredient id (docs/spec/engine-pipeline.md section
 * 6). Extract's fields (quantity, unit and the rest) take pins with #49.
 */
const LINE_FIELDS = { role: Role, split: Split, kind: LineKind, ingredient: IngredientId } as const
type PinnedLineField = keyof typeof LINE_FIELDS

export interface LinePins {
  role?: Role
  split?: Split
  /** Kind pins by part index. */
  kind: Map<number, LineKind>
  /** The ingredient id a correction points the line at. */
  ingredient?: string
}

/**
 * The recipe fields read from pins so far, by their correction field names
 * (docs/spec/data-model.md section 4.4). Servings is a count in the recipe's
 * yield kind, total time a number of minutes. The unit system takes pins with
 * the ticket that decides it. Tags are read by `tagPin`.
 */
const RECIPE_FIELDS = {
  title: z.string().min(1),
  servings: z.number().positive(),
  total_time: z.number().positive(),
} as const

export interface RecipePins {
  title?: string
  servings?: number
  totalTime?: number
  /** A tag dimension's pins, by dimension slug. */
  tags: Map<string, TagPins>
}

/**
 * The pins on one tag dimension: the values added, in the order they were
 * last added, and the values removed. On a single-valued dimension the last
 * value added decides the dimension and a removed value suppresses only
 * itself; on a multi-valued one each pin settles its own value, and an added
 * value wins over a removed one.
 */
export interface TagPins {
  added: Set<string>
  removed: Set<string>
}

/** A tag correction's value (docs/spec/data-model.md section 4.4). */
const TagChange = z.enum(['add', 'remove'])
type TagChange = z.infer<typeof TagChange>

/**
 * A `tag:<dimension>:<value>` pin on a dimension of the taxonomy: its
 * dimension, value and change, or null when the value is not the dimension's
 * or the change is neither `add` nor `remove`. `undefined` when the field is
 * not a tag pin.
 */
function tagPin(
  field: string,
  value: unknown,
  taxonomy: Taxonomy,
): { dim: string; slug: string; change: TagChange } | null | undefined {
  const [prefix, dim, slug, ...rest] = field.split(':')
  const spec = dim === undefined ? undefined : taxonomy.dimensions[dim]
  if (prefix !== 'tag' || spec === undefined) return undefined
  const change = TagChange.safeParse(value)
  // `none` is no value: the way to leave a dimension unset is to remove the value.
  const known = slug !== undefined && slug !== 'none' && slug in spec.values && rest.length === 0
  return known && change.success ? { dim: dim!, slug, change: change.data } : null
}

export interface PinIndex {
  lines: LinePins[]
  recipe: RecipePins
  /** Pins kept but not applied, as `orphaned_correction` flags. */
  orphaned: Question[]
}

/**
 * Sorts pins onto the lines they anchor to. A pin whose line text changed,
 * whose part no longer exists or whose value the field does not take is
 * orphaned: kept, not applied, flagged with its old value. An ingredient id
 * `knows` rejects (one the knowledge base does not hold) is a value the field
 * does not take. Pins for fields not read from pins yet are left alone.
 */
export function indexPins(
  input: SourceDocument,
  pins: Pin[],
  taxonomy: Taxonomy,
  knows: (ingredientId: string) => boolean,
): PinIndex {
  const lines: LinePins[] = input.ingredientLines.map(() => ({ kind: new Map() }))
  const orphaned: Question[] = []
  const recipe: RecipePins = { tags: new Map() }
  for (const pin of pins) {
    if (pin.scope === 'recipe') {
      const tag = tagPin(pin.field, pin.value, taxonomy)
      if (tag) {
        const dimPins = recipe.tags.get(tag.dim) ?? { added: new Set(), removed: new Set() }
        if (tag.change === 'add') {
          // Re-adding moves a value last, so the last value added decides a single-valued dimension.
          dimPins.added.delete(tag.slug)
          dimPins.added.add(tag.slug)
        } else dimPins.removed.add(tag.slug)
        recipe.tags.set(tag.dim, dimPins)
        continue
      }
      if (tag === null) {
        orphaned.push({
          target: { scope: 'recipe', field: pin.field },
          code: 'orphaned_correction',
          severity: 'check',
          answer: pin.value,
          alternatives: [],
        })
        continue
      }
      if (!(pin.field in RECIPE_FIELDS)) continue
      const field = pin.field as keyof typeof RECIPE_FIELDS
      const value = RECIPE_FIELDS[field].safeParse(pin.value)
      if (!value.success) {
        orphaned.push({
          target: { scope: 'recipe', field },
          code: 'orphaned_correction',
          severity: 'check',
          answer: pin.value,
          alternatives: [],
        })
      } else if (field === 'title') recipe.title = value.data as string
      else if (field === 'servings') recipe.servings = value.data as number
      else recipe.totalTime = value.data as number
      continue
    }
    if (!(pin.field in LINE_FIELDS)) continue
    const field = pin.field as PinnedLineField
    const line = input.ingredientLines[pin.lineIndex]
    const value = LINE_FIELDS[field].safeParse(pin.value)
    const partIndex = field === 'kind' ? pin.partIndex : 0
    const applies =
      line !== undefined &&
      lineHash(line.text) === pin.lineHash &&
      pin.partIndex === partIndex &&
      // Every line is one part until the split into parts is performed.
      partIndex === 0 &&
      value.success &&
      (field !== 'ingredient' || knows(value.data))
    if (!applies) {
      orphaned.push({
        target: { scope: 'line', lineIndex: pin.lineIndex, partIndex: pin.partIndex, field },
        code: 'orphaned_correction',
        severity: 'check',
        answer: pin.value,
        alternatives: [],
      })
      continue
    }
    const pinned = lines[pin.lineIndex]!
    if (field === 'role') pinned.role = value.data as Role
    else if (field === 'split') pinned.split = value.data as Split
    else if (field === 'ingredient') pinned.ingredient = value.data
    else pinned.kind.set(partIndex, value.data as LineKind)
  }
  return { lines, recipe, orphaned }
}
