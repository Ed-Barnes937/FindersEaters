// The KB snapshot: the artifact indexed for reading, as a pure object. The
// engine, scaling and shopping take it as a dependency, so none of them needs
// a database (docs/spec/food-knowledge-base.md sections 6 and 7). Nothing here
// imports the db package.
import { decodeArtifact, type Artifact, type ArtifactIngredient } from '../artifact.ts'
import { nameForms } from './names.ts'

export type TriState = 'yes' | 'no' | 'unknown'
export type Quality = 'source' | 'proxy' | 'estimate'
export type Dimension = 'count' | 'volume' | 'mass'

export const DIETARY_PROPERTY_NAMES = [
  'contains_meat_poultry',
  'contains_fish_shellfish',
  'contains_other_animal_product',
  'contains_gluten',
  'contains_milk',
  'contains_egg',
  'contains_tree_nuts_or_peanuts',
] as const

export type Dietary = Record<(typeof DIETARY_PROPERTY_NAMES)[number], TriState>

export interface NameCandidate {
  /** The live ingredient the name points at (a retired one is followed to its replacement). */
  ingredient: string
  name: string
  lang: string
  source: 'off' | 'intake24' | 'usda' | 'own'
  rank: number
  /** `exact` when the text matched as normalised; `singular` when a singular guess did. */
  form: 'exact' | 'singular'
}

export interface ItemWeight {
  name: string
  grams: number
  isDefault: boolean
  quality: Quality
}

export interface Measures {
  dimension: Dimension
  itemName: string | null
  defaultSize: string | null
  /** Null when no reviewed or derived proposal exists: mass with no conversions. */
  setBy: 'agent' | 'owner' | null
  /** The default size first. */
  itemWeights: ItemWeight[]
  /** Grams per millilitre. */
  density: { gramsPerMl: number; quality: Quality } | undefined
}

export interface Pack {
  noun: string
  amount: number
  unit: 'g' | 'ml' | 'count'
  quality: Quality
}

export interface KbSnapshot {
  readonly kbVersion: string
  /** An ingredient by id, exactly as stored (retired ones included). Throws on an unknown id. */
  ingredient(id: string): ArtifactIngredient
  /** Whether the snapshot holds an ingredient with this id (retired ones included). */
  has(id: string): boolean
  /** The live ingredient for an id: follows `replacedBy` through retirements. */
  live(id: string): ArtifactIngredient
  /** By current slug or old slug alias. */
  bySlug(slug: string): ArtifactIngredient | undefined
  /** Name index: best candidates first (own en-gb, other own, then OFF). Empty when nothing matches. */
  lookupName(text: string): NameCandidate[]
  /** "Is a" ancestors: the ingredient first, then nearest to furthest. */
  ancestors(id: string): string[]
  isA(id: string, ancestor: string): boolean
  measures(id: string): Measures
  packs(id: string): Pack[]
  /** The ingredient's own aisle or the nearest ancestor's; null when none is set. */
  aisle(id: string): string | null
  /** The own-layer `whole_only` flag: the ingredient's own or the nearest ancestor's; missing is false. */
  wholeOnly(id: string): boolean
  /** The own-layer `seasoning` flag, inherited the same way; missing is false. */
  seasoning(id: string): boolean
  dietary(id: string): Dietary
  /**
   * The ingredients a main-protein tag value's branch starts at (own layer,
   * protein-branches.yaml): a line resolved under one of them carries that
   * protein. Empty when the KB has no branch for the value.
   */
  proteinBranches(protein: string): string[]
  /** Ingredient ids the always-have editor suggests, most common first. */
  alwaysHaveSuggestions(): string[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

export function snapshotFromBytes(bytes: Buffer): KbSnapshot {
  return snapshotFromArtifact(decodeArtifact(bytes))
}

export function snapshotFromArtifact(artifact: Artifact): KbSnapshot {
  const byId = new Map(artifact.ingredients.map((i) => [i.id, i]))
  const bySlug = new Map<string, ArtifactIngredient>()
  for (const i of artifact.ingredients) {
    for (const s of i.slugAliases) bySlug.set(s, i)
  }
  for (const i of artifact.ingredients) bySlug.set(i.slug, i)

  const ingredient = (id: string): ArtifactIngredient => {
    const found = byId.get(id)
    if (!found) throw new Error(`unknown ingredient ${id}`)
    return found
  }
  const live = (id: string): ArtifactIngredient => {
    let current = ingredient(id)
    const seen = new Set<string>()
    while (current.retired && current.replacedBy !== null && !seen.has(current.id)) {
      seen.add(current.id)
      current = ingredient(current.replacedBy)
    }
    return current
  }

  // Name index: normalised name to the rows that carry it.
  const names = new Map<string, Artifact['names']>()
  for (const n of artifact.names) names.set(n.normalised, [...(names.get(n.normalised) ?? []), n])
  // Stored names are also indexed under their singular forms, so a singular
  // query finds a plural stored name ("lentil" -> "Lentils"). Consulted only
  // when no stored name matches the form exactly.
  const singularNames = new Map<string, Artifact['names']>()
  for (const n of artifact.names) {
    for (const form of nameForms(n.normalised).slice(1)) {
      singularNames.set(form, [...(singularNames.get(form) ?? []), n])
    }
  }
  const lookupName = (text: string): NameCandidate[] => {
    for (const [index, form] of nameForms(text).entries()) {
      const exactRows = names.get(form)
      const rows = exactRows ?? singularNames.get(form)
      if (!rows) continue
      const best = new Map<string, NameCandidate>()
      for (const r of rows) {
        const id = live(r.ingredient).id
        const existing = best.get(id)
        if (!existing || r.rank < existing.rank) {
          best.set(id, {
            ingredient: id,
            name: r.name,
            lang: r.lang,
            source: r.source,
            rank: r.rank,
            form: index === 0 && exactRows ? 'exact' : 'singular',
          })
        }
      }
      return [...best.values()].sort(
        (a, b) =>
          a.rank - b.rank || cmp(ingredient(a.ingredient).slug, ingredient(b.ingredient).slug),
      )
    }
    return []
  }

  const parentsOf = (isAOnly: boolean) => {
    const map = new Map<string, string[]>()
    for (const e of artifact.edges) {
      if (isAOnly && e.kind !== 'is_a') continue
      map.set(e.child, [...(map.get(e.child) ?? []), e.parent])
    }
    return map
  }
  const isAParents = parentsOf(true)
  const allParents = parentsOf(false)

  const closure = new Map<string, Set<string>>()
  for (const a of artifact.ancestors) {
    closure.set(a.node, (closure.get(a.node) ?? new Set()).add(a.ancestor))
  }

  const orderCache = new Map<string, string[]>()
  const ancestors = (id: string): string[] => {
    const cached = orderCache.get(id)
    if (cached) return cached
    const order = [id]
    const seen = new Set(order)
    let level = [id]
    while (level.length > 0) {
      const next = new Set<string>()
      for (const node of level) {
        for (const p of isAParents.get(node) ?? []) if (!seen.has(p)) next.add(p)
      }
      level = [...next].sort((a, b) => cmp(ingredient(a).slug, ingredient(b).slug))
      for (const n of level) seen.add(n)
      order.push(...level)
    }
    orderCache.set(id, order)
    return order
  }

  const weights = new Map<string, ItemWeight[]>()
  for (const w of artifact.itemWeights) {
    const list = weights.get(w.ingredient) ?? []
    list.push({ name: w.name, grams: w.grams, isDefault: w.isDefault, quality: w.quality })
    weights.set(w.ingredient, list)
  }
  for (const list of weights.values())
    list.sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
  const densities = new Map(artifact.densities.map((d) => [d.ingredient, d]))
  const packs = new Map<string, Pack[]>()
  for (const p of artifact.packs) {
    packs.set(p.ingredient, [
      ...(packs.get(p.ingredient) ?? []),
      { noun: p.noun, amount: p.amount, unit: p.unit, quality: p.quality },
    ])
  }
  const aisles = new Map(artifact.aisles.map((a) => [a.ingredient, a.aisle]))
  const branches = new Map<string, string[]>()
  for (const b of artifact.proteinBranches) {
    branches.set(b.protein, [...(branches.get(b.protein) ?? []), b.ingredient])
  }
  const scalingFlag = (flag: 'whole_only' | 'seasoning') => {
    const values = new Map(
      artifact.scalingFlags.filter((f) => f.flag === flag).map((f) => [f.ingredient, f.value]),
    )
    return (id: string): boolean => {
      for (const a of ancestors(id)) {
        const value = values.get(a)
        if (value !== undefined) return value
      }
      return false
    }
  }
  const wholeOnly = scalingFlag('whole_only')
  const seasoning = scalingFlag('seasoning')
  const explicit = new Map<string, TriState>()
  for (const p of artifact.properties) explicit.set(`${p.ingredient}\u0000${p.property}`, p.value)

  // A nearer explicit value wins; otherwise a "yes" up any chain wins, then an
  // explicit "unknown" (unknown beats wrong), then "no". Nothing known is null.
  const resolved = new Map<string, TriState | null>()
  const propertyOf = (id: string, property: string, path: Set<string>): TriState | null => {
    const key = `${id}\u0000${property}`
    const own = explicit.get(key)
    if (own !== undefined) return own
    const cached = resolved.get(key)
    if (cached !== undefined) return cached
    if (path.has(id)) return null
    path.add(id)
    const inherited = (allParents.get(id) ?? []).map((p) => propertyOf(p, property, path))
    path.delete(id)
    const value = inherited.includes('yes')
      ? 'yes'
      : inherited.includes('unknown')
        ? 'unknown'
        : inherited.includes('no')
          ? 'no'
          : null
    resolved.set(key, value)
    return value
  }

  return {
    kbVersion: artifact.kbVersion,
    ingredient,
    has: (id) => byId.has(id),
    live,
    bySlug: (slug) => bySlug.get(slug),
    lookupName,
    ancestors,
    isA: (id, ancestor) => id === ancestor || (closure.get(id)?.has(ancestor) ?? false),
    measures: (id) => {
      const c = ingredient(id).canonical
      const d = densities.get(id)
      return {
        dimension: c?.dimension ?? 'mass',
        itemName: c?.itemName ?? null,
        defaultSize: c?.defaultSize ?? null,
        setBy: c?.setBy ?? null,
        itemWeights: weights.get(id) ?? [],
        density: d ? { gramsPerMl: d.gramsPerMl, quality: d.quality } : undefined,
      }
    },
    packs: (id) => packs.get(id) ?? [],
    proteinBranches: (protein) => [...(branches.get(protein) ?? [])],
    alwaysHaveSuggestions: () => [...artifact.alwaysHaveSuggestions],
    aisle: (id) => {
      for (const a of ancestors(id)) {
        const aisle = aisles.get(a)
        if (aisle !== undefined) return aisle
      }
      return null
    },
    wholeOnly,
    seasoning,
    dietary: (id) =>
      Object.fromEntries(
        DIETARY_PROPERTY_NAMES.map((p) => [p, propertyOf(id, p, new Set()) ?? 'unknown']),
      ) as Dietary,
  }
}
