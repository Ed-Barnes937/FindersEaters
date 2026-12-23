import type { LibraryRecipe, RecipeTags, SuggestContext, SuggestRequest } from './types.ts'

export function recipe(
  id: string,
  ingredientIds: string[],
  extra: Partial<Omit<LibraryRecipe, 'id' | 'ingredientIds'>> & { tags?: RecipeTags } = {},
): LibraryRecipe {
  return { id, ingredientIds, tags: {}, favourite: false, cookingDates: [], ...extra }
}

export function context(
  recipes: LibraryRecipe[],
  extra: Partial<SuggestContext> = {},
): SuggestContext {
  return {
    recipes,
    ancestors: {},
    alwaysHave: [],
    planRecipeIds: [],
    referenceDate: '2026-10-13',
    pool: [recipes.map((r) => r.id)],
    ...extra,
  }
}

export function request(extra: Partial<SuggestRequest> = {}): SuggestRequest {
  return { planId: 'plan-1', groups: [{ count: 1 }], pending: [], skipped: [], ...extra }
}
