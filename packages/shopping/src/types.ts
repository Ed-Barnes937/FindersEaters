import type { ScaleKb, ScaleRecipe } from '@finders-eaters/scale'
import type { KbSnapshot } from '@finders-eaters/kb/snapshot'
import type { AmountGroups } from './amounts.ts'

/** What `buildList` reads of the knowledge base: a structural subset of `KbSnapshot`. */
export type ListKb = ScaleKb &
  Pick<KbSnapshot, 'isA' | 'measures' | 'aisle'> & {
    ingredient(id: string): { displayName: string }
    /** The live ingredient for an id: follows `replacedBy` through retirements. */
    live(id: string): { id: string }
    bySlug(slug: string): { id: string } | undefined
  }

/**
 * A recipe as `buildList` reads it: what `scale` reads (lines, text and the
 * ingredient each part resolved to, supplied by the caller until the engine
 * output carries resolution) plus the facts the engine output does not carry yet.
 */
export interface ListRecipe extends ScaleRecipe {
  id: string
  /** The short title shown in source lines ("Chilli"). */
  title: string
  /** The values of the recipe's applied `carb` tags ("rice", "pasta"); empty when none. */
  carbs: readonly string[]
}

export interface PlanItem {
  id: string
  recipeId: string
  /** In the recipe's yield kind; null is "as written". */
  servings: number | null
  /** ISO date (YYYY-MM-DD); null is undated. */
  date: string | null
}

/** A stored tick record: the latest tap per item key wins by `tickedAt`. */
export interface Tick {
  key: string
  ticked: boolean
  /** Device time of the tap, epoch milliseconds. */
  tickedAt: number
  /** The amounts the shopper saw when ticking; null on an untick. */
  snapshot: AmountGroups | null
}

export type AisleId =
  | 'fruit-and-veg'
  | 'bakery'
  | 'meat-and-fish'
  | 'dairy-and-eggs'
  | 'cupboard'
  | 'spices-and-seasonings'
  | 'oils-sauces-and-condiments'
  | 'frozen'
  | 'other'

/** One recipe's entry under an item's name ("Chilli 400 g"). */
export interface SourceLine {
  recipeId: string
  title: string
  text: string
}

export type Section = 'at_home' | 'basket' | 'aisle'

export interface ShoppingItem {
  /** An ingredient id, or `unresolved:<normalised text>`. */
  key: string
  ingredient: string | null
  name: string
  aisle: AisleId
  /** "400 g", "40 g + some", "800 g · 2 tins"; null when only unquantified lines contribute. */
  amount: string | null
  /** The exact amount groups: what a tick stores as its snapshot. */
  groups: AmountGroups
  /** Every contribution is optional: show the optional badge. */
  optional: boolean
  /** Every contribution is a derived serve-with: show the serve with badge. */
  serveWith: boolean
  /** Covered by an always-have entry. */
  covered: boolean
  sources: SourceLine[]
  ticked: boolean
  /** The tap time of the effective tick; null when ticked by default or unticked. */
  tickedAt: number | null
  /** "was N": the ticked amount in display form, when need has grown past it. */
  was: string | null
  section: Section
}

export interface ShoppingList {
  /** Every item in aisle walk order, then alphabetical by name. */
  items: ShoppingItem[]
  /** Items still to get, grouped by aisle in walk order; empty aisles are hidden. */
  aisles: { id: AisleId; name: string; items: ShoppingItem[] }[]
  atHome: ShoppingItem[]
  /** Most recent tick first. */
  basket: ShoppingItem[]
  /** "N of M to get": N items in aisles, M items not At home. */
  toGet: { remaining: number; total: number }
}
