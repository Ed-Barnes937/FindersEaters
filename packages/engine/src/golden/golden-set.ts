import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

/**
 * The golden set (docs/research/golden-set.md): hand-labelled lines and
 * recipes with the answer the engine should give at each stage. Lines and
 * recipes with no `set` are dev; `heldout` is never tuned on, only reported.
 */
// A verbatim span of the line, null (no such part), or a list of acceptable answers.
const Span = z.union([z.string(), z.array(z.string().nullable())]).nullable()

export const GoldenLine = z.looseObject({
  id: z.string(),
  line: z.string(),
  source: z.string(),
  role: z.enum(['header', 'ingredient', 'note']),
  compound: z.enum(['single', 'compound', 'alternatives']).optional(),
  kind: z.enum(['quantified', 'unquantified', 'not_ingredient']).optional(),
  fields: z
    .object({
      quantity: Span,
      unit: Span,
      size: Span,
      ingredient: Span,
      prep: Span,
      note: Span,
    })
    .optional(),
  resolve: z
    .object({
      candidates: z.record(z.string(), z.string()),
      expected: z.union([z.string(), z.array(z.string())]),
    })
    .optional(),
  unit_system: z.string().optional(),
  set: z.enum(['dev', 'heldout']).optional(),
})
export type GoldenLine = z.infer<typeof GoldenLine>

/**
 * A golden recipe, as the spike's `build_recipe_request_v01` reads it: title,
 * ingredient lines and a method summary, with the V0.1 tags expected
 * (`expected_v01`). A single-valued dimension expects one value; `near` lists
 * near misses, which are scored wrong. A multi-valued dimension expects a list
 * of values; `optional` lists values either answer is right for.
 */
export const GoldenRecipe = z.looseObject({
  id: z.string(),
  title: z.string(),
  ingredients: z.array(z.string()),
  method_summary: z.string(),
  expected_v01: z.looseObject({
    near: z.record(z.string(), z.array(z.string())).optional(),
    optional: z.record(z.string(), z.array(z.string())).optional(),
  }),
  set: z.enum(['dev', 'heldout']).optional(),
})
export type GoldenRecipe = z.infer<typeof GoldenRecipe>

export const GoldenSet = z.looseObject({
  lines: z.array(GoldenLine),
  recipes: z.array(GoldenRecipe),
})
export type GoldenSet = z.infer<typeof GoldenSet>

export type GoldenSetName = 'dev' | 'heldout'

export const defaultGoldenPath = fileURLToPath(
  new URL('../../../../docs/ideation/research/jev-spike/golden.json', import.meta.url),
)

export function loadGolden(path: string = defaultGoldenPath): GoldenSet {
  return GoldenSet.parse(JSON.parse(readFileSync(path, 'utf8')))
}

/** The recipes of one set. Held-out recipes never leave this function in dev mode. */
export function recipesOf(golden: GoldenSet, set: GoldenSetName): GoldenRecipe[] {
  return golden.recipes.filter((recipe) => (recipe.set ?? 'dev') === set)
}

/** The lines of one set. Held-out lines never leave this function in dev mode. */
export function linesOf(golden: GoldenSet, set: GoldenSetName): GoldenLine[] {
  return golden.lines.filter((line) => (line.set ?? 'dev') === set)
}
