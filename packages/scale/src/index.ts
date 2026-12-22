// Scaling (docs/spec/scaling.md, display units in docs/spec/v0.1.md section 17.1).
// Pure: no database, no I/O. The server (shopping list) and the client (recipe
// view, offline) import the same function, so they cannot disagree.
//
// Public API:
//   scale(recipe, target, kb) -> ScaledRecipe
//     recipe  the engine output's lines, the original line text and the ingredient
//             id each part resolved to (see ScaleRecipe)
//     target  servings wanted (decimals allowed), or null for "as written"
//     kb      the knowledge base snapshot (`wholeOnly`, `seasoning`, `packs`)
//     Unknown servings (recipe.servings null) always scale at factor 1. A target
//     that is not a positive number throws RangeError.
//   scaleFactor(servings, target) -> number     the factor alone
//   factorLabel(factor) -> "×2" | "×½" | "×1.5"  the stepper badge wording
//
// Per line: `text` is the original at factor 1; otherwise only the quantity span
// (and a stepped-up unit, or a pack unit's plural) is replaced, rounded to the
// nearest kitchen fraction, or by size for g and ml. Per part: the scaled amount,
// the use amount, the metric hint and the notes.
//
// Notes are data (`ScalingNote`: a kind plus text). Each part carries at most one in
// `notes`: whole-only "Rounded from ...", then part pack "Part tin - keep the rest"
// (the pack weight is added to the line text), then seasoning above factor 1.5. The
// recipe carries the times-and-sizes `note` at any factor other than 1.
export {
  scale,
  scaleFactor,
  type ScaleKb,
  type ScaleRecipe,
  type ScaledAmount,
  type ScaledLine,
  type ScaledMeasure,
  type ScaledPart,
  type ScaledRecipe,
  type ScalingNote,
} from './scale.ts'
export { factorLabel } from './rounding.ts'
