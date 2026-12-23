import { scale, type ScaledPart } from '@finders-eaters/scale'
import type { Part } from '@finders-eaters/engine/output'
import { AISLES, AISLE_IDS } from '@finders-eaters/kb/aisles'
import {
  addPiece,
  amountText,
  cloneGroups,
  dimensionOf,
  emptyGroups,
  exceeds,
  packHint,
  toCanonical,
  type AmountGroups,
  type ConvertContext,
  type DisplayContext,
  type Measure,
  type Piece,
} from './amounts.ts'
import { unitFact, type Unit } from '@finders-eaters/kb/snapshot'
import type {
  AisleId,
  ListKb,
  ListRecipe,
  PlanItem,
  Section,
  ShoppingItem,
  ShoppingList,
  SourceLine,
  Tick,
} from './types.ts'

/** Carb tag value to the slugs of the ingredient it adds ("pastry" and "grains" add nothing). */
const CARB_SLUGS: Record<string, readonly string[]> = {
  rice: ['rice'],
  pasta: ['pasta'],
  noodles: ['noodle', 'noodles'],
  potato: ['potato', 'potatoes'],
  bread: ['bread'],
}

/** One recipe's running entry under an item. */
interface Entry {
  recipeId: string
  title: string
  groups: AmountGroups
  planItems: Set<string>
  wordings: string[]
  optionalAll: boolean
  serveWith: boolean
  asWritten: boolean
}

interface Acc {
  key: string
  ingredient: string | null
  name: string
  groups: AmountGroups
  optionalAll: boolean
  serveWithAll: boolean
  entries: Map<string, Entry>
}

const normalise = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * True when the recipe's wording is the ingredient's name with modifiers in front
 * ("Kashmiri chilli powder" for chilli powder): the line resolved to a parent. Words
 * after the name ("garlic cloves") are a count noun, not a narrower ingredient.
 * TODO(#43): a heuristic until the engine output carries the resolution kind.
 */
function narrowerThan(text: string, name: string): boolean {
  const singular = (s: string) => normalise(s).replace(/s$/, '')
  const [t, n] = [singular(text), singular(name)]
  return t !== n && t.endsWith(` ${n}`)
}

/** True when tick `a` replaces tick `b` of the same key. */
function tickWins(a: Tick, b: Tick): boolean {
  if (a.tickedAt !== b.tickedAt) return a.tickedAt > b.tickedAt
  if (a.ticked !== b.ticked) return !a.ticked
  const size = (t: Tick) => t.snapshot?.canonical ?? 0
  return size(a) < size(b)
}

/** Plan order: dated items by date, undated last, then by id, whatever order they arrive in. */
function planOrder(items: readonly PlanItem[]): PlanItem[] {
  return [...items].sort((a, b) => {
    if ((a.date === null) !== (b.date === null)) return a.date === null ? 1 : -1
    if (a.date !== b.date) return (a.date ?? '') < (b.date ?? '') ? -1 : 1
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/**
 * The shopping list: a pure function of the plan, its recipes, the household's
 * always-have ingredient ids, the knowledge base and the stored ticks
 * (docs/spec/shopping-list.md). Recipes are looked up by `PlanItem.recipeId`; a
 * plan item whose recipe is missing contributes nothing.
 */
export function buildList(
  planItems: readonly PlanItem[],
  recipes: readonly ListRecipe[],
  alwaysHave: readonly string[],
  kb: ListKb,
  ticks: readonly Tick[],
): ShoppingList {
  const byId = new Map(recipes.map((r) => [r.id, r]))
  const ordered = planOrder(planItems)
  const accs = new Map<string, Acc>()

  const liveId = (id: string) => kb.live(id).id
  const ingredientOf = (recipe: ListRecipe, line: number, part: number): string | null => {
    const id = recipe.ingredient?.(line, part) ?? null
    return id === null ? null : liveId(id)
  }

  // Ingredients each plan item's own lines resolve to, for serve-with suppression.
  const lineIngredients = (recipe: ListRecipe): string[] =>
    recipe.lines.flatMap((line) =>
      line.parts.flatMap((p) => {
        const id = ingredientOf(recipe, line.index, p.index)
        return id === null ? [] : [id]
      }),
    )
  const resolvesTo = (ids: readonly string[], target: string) =>
    ids.some((id) => id === target || kb.isA(id, target))
  const ingredientsByItem = new Map(
    ordered.map((item) => {
      const recipe = byId.get(item.recipeId)
      return [item.id, recipe ? lineIngredients(recipe) : []] as const
    }),
  )

  const accFor = (key: string, ingredient: string | null, name: string): Acc => {
    let acc = accs.get(key)
    if (!acc) {
      acc = {
        key,
        ingredient,
        name,
        groups: emptyGroups(),
        optionalAll: true,
        serveWithAll: true,
        entries: new Map(),
      }
      accs.set(key, acc)
    }
    return acc
  }

  const entryFor = (acc: Acc, recipe: ListRecipe, item: PlanItem, serveWith: boolean): Entry => {
    const key = `${recipe.id}${serveWith ? '#serve-with' : ''}`
    let entry = acc.entries.get(key)
    if (!entry) {
      entry = {
        recipeId: recipe.id,
        title: recipe.title,
        groups: emptyGroups(),
        planItems: new Set(),
        wordings: [],
        optionalAll: true,
        serveWith,
        asWritten: recipe.servings === null,
      }
      acc.entries.set(key, entry)
    }
    entry.planItems.add(item.id)
    return entry
  }

  const contribute = (
    acc: Acc,
    entry: Entry,
    pieces: Piece[],
    some: boolean,
    optional: boolean,
    serveWith: boolean,
    wording: string | null,
  ) => {
    for (const target of [acc.groups, entry.groups]) {
      for (const p of pieces) addPiece(target, p)
      if (some) target.some = true
    }
    if (!optional) {
      acc.optionalAll = false
      entry.optionalAll = false
    }
    if (!serveWith) acc.serveWithAll = false
    if (wording && !entry.wordings.includes(wording)) entry.wordings.push(wording)
  }

  for (const item of ordered) {
    const recipe = byId.get(item.recipeId)
    if (!recipe) continue
    const scaled = scale(recipe, item.servings, kb)

    for (const [li, line] of recipe.lines.entries()) {
      if (line.role.value === 'header' || line.role.value === 'note') continue
      const scaledLine = scaled.lines[li]
      if (!scaledLine) continue
      const alternatives = line.split?.value === 'alternatives'
      const parts = alternatives ? line.parts.slice(0, 1) : line.parts
      const orNote = alternatives
        ? line.parts
            .slice(1)
            .map((p) => p.ingredient.value?.text)
            .filter((t): t is string => !!t)
        : []

      for (const part of parts) {
        if (part.kind.value === 'not_ingredient') continue
        const ingredient = ingredientOf(recipe, line.index, part.index)
        const text = part.ingredient.value?.text ?? line.normalised
        const key = ingredient ?? `unresolved:${normalise(text)}`
        const name = ingredient ? kb.ingredient(ingredient).displayName : normalise(text)
        const acc = accFor(key, ingredient, name)
        const entry = entryFor(acc, recipe, item, false)
        const optional = part.optional.value === true
        const scaledPart = scaledLine.parts.find((p) => p.index === part.index)

        const wordings: string[] = []
        const note = part.note.value?.text
        if (note) wordings.push(note)
        // A parent-resolved line keeps the recipe's own wording ("Kashmiri").
        if (ingredient && part.ingredient.value && narrowerThan(text, name)) {
          wordings.push(text)
        }
        wordings.push(...orNote.map((t) => `or ${t}`))

        if (scaledPart?.amount) {
          const system = recipe.unitSystem
          const ctx: ConvertContext = {
            kb,
            system,
            ingredient,
            statedPack: statedPack(part),
          }
          const pieces = piecesFor(scaledPart, ctx)
          contribute(acc, entry, pieces, false, optional, false, wordings.join(', ') || null)
        } else {
          const wording = note ? wordings : [scaledLine.text, ...wordings]
          contribute(acc, entry, [], true, optional, false, wording.join(', '))
        }
      }
    }

    // Serve-with carbs from the carb tag (section 7).
    const sameDay = ordered.filter(
      (other) => other.id !== item.id && item.date !== null && other.date === item.date,
    )
    const ownIngredients = ingredientsByItem.get(item.id) ?? []
    const derived = new Set<string>()
    for (const value of recipe.carbs) {
      const hit = (CARB_SLUGS[value] ?? [])
        .map((slug) => kb.bySlug(slug))
        .find((i) => i !== undefined)
      if (hit) derived.add(liveId(hit.id))
    }
    for (const id of derived) {
      if (resolvesTo(ownIngredients, id)) continue
      if (sameDay.some((o) => resolvesTo(ingredientsByItem.get(o.id) ?? [], id))) continue
      const acc = accFor(id, id, kb.ingredient(id).displayName)
      const entry = entryFor(acc, recipe, item, true)
      contribute(acc, entry, [], true, false, true, null)
    }
  }

  // Always-have coverage (section 5): same ingredient, descendant or ancestor, never siblings.
  const always = alwaysHave.map(liveId)
  const covers = (id: string) => always.some((a) => id === a || kb.isA(id, a) || kb.isA(a, id))

  // Latest tick per key by tickedAt. A tie breaks by content, not input order: an untick
  // beats a tick, then the smaller snapshot wins (the more cautious reading).
  const latest = new Map<string, Tick>()
  for (const t of ticks) {
    const have = latest.get(t.key)
    if (!have || tickWins(t, have)) latest.set(t.key, t)
  }

  const items = [...accs.values()].map((acc): ShoppingItem => {
    const display = displayContext(acc, kb)
    const base = amountText(acc.groups, display)
    const hint = packHint(acc.groups, acc.ingredient, kb)
    const covered = acc.ingredient !== null && covers(acc.ingredient)
    const record = latest.get(acc.key)

    let ticked: boolean
    let was: string | null = null
    let tickedAt: number | null = null
    if (!record) {
      ticked = covered
    } else if (!record.ticked) {
      ticked = false
    } else if (record.snapshot && exceeds(acc.groups, record.snapshot)) {
      ticked = false
      was = amountText(record.snapshot, display, true)
    } else {
      ticked = true
      tickedAt = record.tickedAt
    }
    const section: Section = ticked ? (covered && !record ? 'at_home' : 'basket') : 'aisle'

    const aisleId = acc.ingredient ? kb.aisle(acc.ingredient) : null
    return {
      key: acc.key,
      ingredient: acc.ingredient,
      name: acc.name,
      aisle: (aisleId !== null && AISLE_IDS.includes(aisleId) ? aisleId : 'other') as AisleId,
      amount: base === null ? null : hint ? `${base} · ${hint}` : base,
      groups: cloneGroups(acc.groups),
      optional: acc.optionalAll,
      serveWith: acc.serveWithAll,
      covered,
      sources: [...acc.entries.values()].map((e) => sourceLine(e, display)),
      ticked,
      tickedAt,
      was,
      section,
    }
  })

  const aisleIndex = new Map<string, number>(AISLES.map((a, i) => [a.id, i]))
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  items.sort(
    (a, b) =>
      (aisleIndex.get(a.aisle) ?? 0) - (aisleIndex.get(b.aisle) ?? 0) ||
      cmp(a.name.toLowerCase(), b.name.toLowerCase()) ||
      cmp(a.key, b.key),
  )

  const inAisles = items.filter((i) => i.section === 'aisle')
  return {
    items,
    aisles: AISLES.map((a) => ({
      id: a.id,
      name: a.name,
      items: inAisles.filter((i) => i.aisle === a.id),
    })).filter((a) => a.items.length > 0),
    atHome: items.filter((i) => i.section === 'at_home'),
    basket: items
      .filter((i) => i.section === 'basket')
      .sort((a, b) => (b.tickedAt ?? 0) - (a.tickedAt ?? 0) || cmp(a.key, b.key)),
    toGet: {
      remaining: inAisles.length,
      total: items.filter((i) => i.section !== 'at_home').length,
    },
  }
}

function displayContext(acc: Acc, kb: ListKb): DisplayContext {
  if (acc.ingredient === null) return { dimension: null, noun: '' }
  const m = kb.measures(acc.ingredient)
  return { dimension: m.dimension, noun: (m.itemName ?? acc.name).toLowerCase() }
}

function sourceLine(entry: Entry, display: DisplayContext): SourceLine {
  const segments: string[] = [entry.title]
  if (entry.serveWith) {
    segments[0] = `${entry.title} · serve with`
  } else {
    const amount = amountText(entry.groups, display)
    const tail = [...(amount ? [amount] : []), ...entry.wordings].join(', ')
    if (tail) segments.push(tail)
  }
  if (entry.planItems.size > 1) segments.push(`×${entry.planItems.size}`)
  if (entry.asWritten) segments.push('(as written)')
  if (entry.optionalAll) segments.push('(optional)')
  return { recipeId: entry.recipeId, title: entry.title, text: segments.join(' ') }
}

/** The pack size a line states about itself ("1 x 400g tin"): per pack, as written. */
function statedPack(part: Part): Measure | null {
  const pack = part.size.value?.pack
  return pack ? { amount: pack.max, unit: pack.unit } : null
}

/**
 * One scaled part's pieces: its use amount, or for an arithmetic quantity the
 * evaluation order of scaling.md section 5.
 */
function piecesFor(part: ScaledPart, ctx: ConvertContext): Piece[] {
  const amount = part.amount
  if (!amount) return []
  const single = (m: Measure): Piece => {
    const canonical = toCanonical(m, ctx)
    return canonical !== null ? { canonical } : { unit: m.unit ?? '', amount: m.amount }
  }
  const first: Measure = { amount: amount.max, unit: amount.unit }
  if (!amount.arithmetic) {
    // A use amount is the scaled max (whole-only counts already rounded).
    return [single(part.use ? { amount: part.use.amount, unit: part.use.unit } : first)]
  }
  const { operator, second: s } = amount.arithmetic
  const second: Measure = { amount: s.max, unit: s.unit }
  const sign = operator === 'plus' ? 1 : -1

  // 1. Both convert to the canonical measure: the evaluated expression.
  const c1 = toCanonical(first, ctx)
  const c2 = toCanonical(second, ctx)
  if (c1 !== null && c2 !== null) return [{ canonical: Math.max(0, c1 + sign * c2) }]

  // 2. Same dimension through unit facts alone: evaluated in the first measure's unit.
  const d1 = dimensionOf(first.unit)
  if (
    first.unit !== null &&
    second.unit !== null &&
    d1 !== null &&
    d1 === dimensionOf(second.unit)
  ) {
    const f1 = unitFact(first.unit as Unit, ctx.system)
    const f2 = unitFact(second.unit as Unit, ctx.system)
    const inFirst = first.amount + (sign * second.amount * f2.base) / f1.base
    return [{ unit: first.unit, amount: Math.max(0, inFirst) }]
  }

  // 3. Cross-dimension: plus buys both terms, minus the first alone.
  return operator === 'plus' ? [single(first), single(second)] : [single(first)]
}
