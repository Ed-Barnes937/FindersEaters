// The shopping list (docs/spec/shopping-list.md, display units in docs/spec/v0.1.md 17.1).
// Pure: no database, no I/O. The server computes it on every read.
//
// Public API:
//   buildList(planItems, recipes, alwaysHave, kb, ticks) -> ShoppingList
//     planItems   the plan's items: recipe id, servings (null: as written), date (null: undated)
//     recipes     per recipe: what `scale` reads (lines, text, servings, unit system and the
//                 ingredient each part resolved to) plus its short title and `carb` tag values
//     alwaysHave  the household's always-have ingredient ids
//     kb          the knowledge base snapshot
//     ticks       the stored tick records (the latest per key by tickedAt wins)
//   The result does not depend on the order of `planItems`. "Plan order" (source lines,
//   first-seen as-written groups) is date, undated last, then plan item id.
export { buildList } from './build.ts'
export {
  amountText,
  exceeds,
  type AmountGroups,
  type DisplayContext,
  type WrittenGroup,
} from './amounts.ts'
export type {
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
