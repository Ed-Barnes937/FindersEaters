import type { Dietary, KbSnapshot as Kb } from '@finders-eaters/kb/snapshot'
import { Diet, type Line, type Resolution } from '../output.ts'

/** What diet derivation reads from the knowledge base snapshot: dietary facts and the "is a" chain. */
export type DietKb = Pick<Kb, 'dietary' | 'ancestors' | 'ingredient'>

type Property = keyof Dietary

/** The properties a counted line must have as "no" for each value (docs/spec/tag-taxonomy.md). */
const NEEDS_NO: Record<Diet, Property[]> = {
  vegan: [
    'contains_meat_poultry',
    'contains_fish_shellfish',
    'contains_other_animal_product',
    'contains_milk',
    'contains_egg',
  ],
  vegetarian: ['contains_meat_poultry', 'contains_fish_shellfish'],
  pescatarian: ['contains_meat_poultry'],
  gluten_free: ['contains_gluten'],
  dairy_free: ['contains_milk'],
  egg_free: ['contains_egg'],
  nut_free: ['contains_tree_nuts_or_peanuts'],
}

/**
 * Where vegetarian also reads "other animal product": gelatine and rennet,
 * which the taxonomy names. Dairy and egg carry that property as yes too
 * (packages/kb/own/CURATION-NOTES.md), so it is read nowhere else. Cheese
 * counts as rennet: the KB does not record which cheeses use animal rennet,
 * and the taxonomy's own example is that parmesan stops vegetarian.
 */
const VEGETARIAN_READS_OTHER_ANIMAL = new Set(['gelatin', 'rennet', 'cheese'])

/**
 * Stage 8's derived diet. A value applies only when every counted line (an
 * ingredient line's quantified or unquantified parts, optional ones included)
 * resolves to an ingredient whose facts read "no" for each property the
 * value needs. Unknown blocks the tag: a line whose role, kind or resolution
 * is not decided, an unresolved line or an unknown fact stops every value it
 * touches. A recipe with nothing counted makes no claim, and nor does a run
 * with no knowledge base (null): no dietary fact is known.
 */
export function deriveDiet(lines: Line[], kb: DietKb | null): Diet[] {
  if (kb === null) return []
  const counted = countedIngredients(lines)
  if (counted.length === 0 || counted.some((id) => id === null)) return []
  const facts = (counted as string[]).map((id) => ({ id, dietary: kb.dietary(id) }))
  return Diet.options.filter((diet) =>
    facts.every(({ id, dietary }) => {
      const needs = [...NEEDS_NO[diet]]
      if (diet === 'vegetarian' && readsOtherAnimal(id, kb)) {
        needs.push('contains_other_animal_product')
      }
      return needs.every((property) => dietary[property] === 'no')
    }),
  )
}

/**
 * The ingredient each counted line resolves to, null where it is not known:
 * an ingredient line's quantified or unquantified parts (optional ones
 * included). A line whose role, kind or resolution is not decided, or an
 * alternatives line read as one part (its other alternatives uncounted),
 * counts as null.
 */
export function countedIngredients(lines: Line[]): (string | null)[] {
  return countedResolutions(lines).map((resolution) => resolution?.ingredientId ?? null)
}

/** The resolution of each counted line (see `countedIngredients`), null where it is not decided. */
export function countedResolutions(lines: Line[]): (Resolution | null)[] {
  const counted: (Resolution | null)[] = []
  for (const line of lines) {
    if (line.role.value === 'header' || line.role.value === 'note') continue
    // An ingredient line with no parts has not been read yet; an alternatives
    // line read as one part has its other alternatives uncounted.
    if (line.parts.length === 0) counted.push(null)
    if (line.split?.value === 'alternatives' && line.parts.length === 1) counted.push(null)
    for (const part of line.parts) {
      if (part.kind.value === 'not_ingredient') continue
      counted.push(part.kind.value === null ? null : part.resolution.value)
    }
  }
  return counted
}

function readsOtherAnimal(id: string, kb: DietKb): boolean {
  return kb.ancestors(id).some((a) => VEGETARIAN_READS_OTHER_ANIMAL.has(kb.ingredient(a).slug))
}
