// Plain, JSON-serialisable types (docs/spec/suggestion-scoring.md sections 1, 3, 5, 6).
// Ids are strings and dates are ISO strings, so a report CLI can read a JSON file.

export type Effort = 'easy' | 'medium' | 'hard'

/** Effective tags after corrections. Unknown is null or an empty list; `none` never shares. */
export type RecipeTags = {
  cuisine?: string | null
  protein?: string[]
  carb?: string[]
  method?: string | null
  effort?: Effort | null
}

export type LibraryRecipe = {
  id: string
  /** Resolved ingredient ids of the recipe's lines. */
  ingredientIds: string[]
  tags: RecipeTags
  favourite: boolean
  /** ISO dates the recipe was or will be cooked, excluding this plan. */
  cookingDates: string[]
}

export type SuggestRequest = {
  planId: string
  /** The group's query is run by the server; its matches arrive in `SuggestContext.pool`. */
  groups: { count: number }[]
  pending: string[]
  skipped: string[]
  replace?: string
  /** Which group the replaced recipe came from. Needed only when several pools hold it. */
  replaceGroup?: number
}

export type SuggestContext = {
  /** The whole library. N and df are computed from it. */
  recipes: LibraryRecipe[]
  /** Ingredient id -> its "is a" ancestors (the closure, not including itself). */
  ancestors: Record<string, string[]>
  alwaysHave: string[]
  /** Recipe ids of this plan's items (the anchors). */
  planRecipeIds: string[]
  /** ISO date: the plan's earliest date, or today. */
  referenceDate: string
  /** Per group index: ids of library recipes matching the group's query. */
  pool: string[][]
}

export type Reason =
  | {
      kind: 'overlap'
      contribution: number
      shared: { ingredientId: string; withRecipeId: string }[]
    }
  | { kind: 'favourite'; contribution: number }
  | { kind: 'effort'; contribution: number; value: 'easy' | 'hard' }
  | { kind: 'recently_cooked'; contribution: number; date: string }
  | {
      kind: 'variety'
      contribution: number
      shared: { dimension: string; value: string; count: number }[]
    }
  | { kind: 'fresh'; contribution: 0; planEmpty: boolean }

export type Suggestion = {
  recipeId: string
  groupIndex: number
  score: number
  /** Every non-zero term; the contributions sum to `score`. */
  reasons: Reason[]
  /** True when the set this pick was scored against (plan, pending, earlier picks) was empty. */
  planEmpty: boolean
}

export type GroupCount = {
  groupIndex: number
  asked: number
  /** Candidates the group had after the hard filters, before picking. */
  available: number
}

export type SuggestResult = {
  suggestions: Suggestion[]
  groups: GroupCount[]
}
