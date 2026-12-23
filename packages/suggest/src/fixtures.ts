// Deterministic synthetic libraries shaped like the golden-set recipes: pantry staples in most
// recipes, a protein, a carb base, some vegetables, a cuisine, and a small "is a" closure.
// No randomness: every choice comes from the tie hash of the recipe index.
import { tieHash } from './hash.ts'
import type { Effort, LibraryRecipe, SuggestContext } from './types.ts'

const PROTEINS = ['chicken', 'pork', 'beef', 'salmon', 'tofu', 'lentils'] as const
const PROTEIN_CUTS: Record<string, string> = {
  chicken: 'chicken-thigh',
  pork: 'sausage',
  beef: 'beef-mince',
  salmon: 'salmon-fillet',
  tofu: 'tofu',
  lentils: 'red-lentils',
}
const CARBS = ['pasta', 'rice', 'potato', 'bread', 'noodles', 'none'] as const
const CUISINES = ['italian', 'thai', 'indian', 'mexican', 'british', 'japanese'] as const
const METHODS = ['roast', 'simmer', 'fry', 'bake'] as const
const EFFORTS: (Effort | null)[] = ['easy', 'medium', 'hard', null]
const VEG = [
  'tomato',
  'spinach',
  'carrot',
  'courgette',
  'pepper',
  'mushroom',
  'leek',
  'broccoli',
  'aubergine',
  'peas',
  'sweet-potato',
  'cabbage',
] as const
const CHEESES = ['cheddar', 'parmesan', 'feta'] as const

const ANCESTORS: Record<string, string[]> = {
  'chicken-thigh': ['chicken'],
  sausage: ['pork'],
  'beef-mince': ['beef'],
  'salmon-fillet': ['fish'],
  'red-lentils': ['lentils'],
  'red-onion': ['onion'],
  cheddar: ['cheese'],
  parmesan: ['cheese'],
  feta: ['cheese'],
  'sweet-potato': ['potato'],
}

const ALWAYS_HAVE = ['salt', 'olive-oil']

const pick = <T>(items: readonly T[], i: number, salt: string): T =>
  items[tieHash('library', `${i}:${salt}`) % items.length]!

const title = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' ')

export type SyntheticLibrary = {
  recipes: LibraryRecipe[]
  ancestors: Record<string, string[]>
  alwaysHave: string[]
  /** Display names for recipes and ingredients, for the report. */
  names: Record<string, string>
}

/** `size` recipes. Salt is in all but every twelfth; fennel is in exactly two. */
export function syntheticLibrary(size: number): SyntheticLibrary {
  const names: Record<string, string> = {}
  const recipes: LibraryRecipe[] = []
  const fennelAt = new Set([7, Math.min(41, size - 1)])
  for (let i = 0; i < size; i++) {
    const id = `r${String(i).padStart(3, '0')}`
    const protein = pick(PROTEINS, i, 'protein')
    const carb = pick(CARBS, i, 'carb')
    const cuisine = pick(CUISINES, i, 'cuisine')
    const method = pick(METHODS, i, 'method')
    const ingredients = new Set<string>()
    if (i % 12 !== 11) ingredients.add('salt')
    if (i % 3 !== 0) ingredients.add('garlic')
    ingredients.add(i % 2 === 0 ? 'onion' : 'red-onion')
    ingredients.add(PROTEIN_CUTS[protein]!)
    if (carb !== 'none') ingredients.add(carb === 'potato' ? 'potato' : carb)
    for (let k = 0; k < 3; k++) ingredients.add(pick(VEG, i, `veg${k}`))
    if (i % 4 === 0) ingredients.add(pick(CHEESES, i, 'cheese'))
    if (i % 5 === 0) ingredients.add('cream')
    if (fennelAt.has(i)) ingredients.add('fennel')
    const ingredientIds = [...ingredients].sort()
    names[id] = `${title(cuisine)} ${protein} ${carb === 'none' ? 'plate' : carb} (${i})`
    for (const ing of ingredientIds) names[ing] ??= ing.replaceAll('-', ' ')
    recipes.push({
      id,
      ingredientIds,
      tags: {
        cuisine,
        protein: [protein],
        carb: [carb],
        method,
        effort: pick(EFFORTS, i, 'effort'),
      },
      favourite: i % 9 === 0,
      cookingDates: i % 7 === 0 ? [`2026-09-${String(1 + (i % 28)).padStart(2, '0')}`] : [],
    })
  }
  return { recipes, ancestors: ANCESTORS, alwaysHave: ALWAYS_HAVE, names }
}

/** A full suggest context over the library: the whole library is the pool of one group. */
export function syntheticContext(
  size: number,
  extra: Partial<SuggestContext> = {},
): SuggestContext {
  const lib = syntheticLibrary(size)
  return {
    recipes: lib.recipes,
    ancestors: lib.ancestors,
    alwaysHave: lib.alwaysHave,
    planRecipeIds: [],
    referenceDate: '2026-10-13',
    pool: [lib.recipes.map((r) => r.id)],
    ...extra,
  }
}
