import { z } from 'zod'

/**
 * The engine output document (docs/spec/engine-pipeline.md sections 1, 3 and 5;
 * docs/spec/data-model.md section 4.2). This zod type is the contract: the
 * server stores it as one JSON document per recipe and the review screen, the
 * recipe view, scaling and the shopping list read it.
 *
 * It is derived data, so its shape changes by re-parse under a new engine
 * version, never by data migration.
 */

/** Where a decided value came from, the rung of the ladder that settled it. */
export const DecisionSource = z.enum(['correction', 'rule', 'model', 'derived'])
export type DecisionSource = z.infer<typeof DecisionSource>

/**
 * One decided value. `source: null` is unknown: no rung settled it (Clef was
 * unavailable, or the stage that owns it has not been built yet). A Clef
 * decision keeps Clef's top answer, the confidence the engine computed for it
 * and up to three alternatives with their probabilities; its `value` is the
 * applied value, which is null when a below-gate answer is only offered as a
 * suggestion (resolution and tags).
 */
export function decision<T extends z.ZodType>(value: T) {
  const alternative = z.object({ value, probability: z.number().min(0).max(1) })
  return z.discriminatedUnion('source', [
    z.object({ source: z.literal('correction'), value }),
    z.object({ source: z.literal('rule'), value }),
    z.object({ source: z.literal('derived'), value }),
    z.object({
      source: z.literal('model'),
      value: value.nullable(),
      answer: value,
      confidence: z.number().min(0).max(1),
      alternatives: z.array(alternative).max(3),
    }),
    z.object({ source: z.literal(null), value: z.literal(null) }),
  ])
}

export const Role = z.enum(['header', 'ingredient', 'note'])
export type Role = z.infer<typeof Role>

/** A line's structure: one ingredient, several, or interchangeable options. */
export const Split = z.enum(['single', 'compound', 'alternatives'])
export type Split = z.infer<typeof Split>

/** Line kind (CONTEXT.md): would you buy it or get it out? */
export const LineKind = z.enum(['quantified', 'unquantified', 'not_ingredient'])
export type LineKind = z.infer<typeof LineKind>

export const RoleDecision = decision(Role)
export const SplitDecision = decision(Split)
export const LineKindDecision = decision(LineKind)

/**
 * A [start, end) range of the original line (not the normalised one), so the
 * recipe view can highlight or replace exactly what the author wrote.
 */
export const TextSpan = z.tuple([z.int().min(0), z.int().min(0)])
export type TextSpan = z.infer<typeof TextSpan>

/**
 * A unit id from the unit lexicon in engine configuration. Mass and volume ids
 * (g, kg, oz, lb, ml, l, tsp, tbsp, cup, fl_oz, pint) are the knowledge base's
 * unit facts; the rest are count-like units (clove, tin, pinch, ...).
 */
export const UnitId = z.string().min(1)

/** An amount as written: a single number has `min` equal to `max`, a range ("2-3") does not. */
const amount = {
  text: z.string(),
  span: TextSpan,
  min: z.number().min(0),
  max: z.number().min(0),
}

/**
 * A second measure on a line: a slashed conversion, a pack size or an
 * arithmetic term. Its span covers the amount and the unit ("9oz");
 * `unitSpan` is the unit's own span, null when it has no unit, so the scale
 * module can replace the amount and the unit apart.
 */
export const Measure = z.object({
  ...amount,
  unit: UnitId.nullable(),
  unitSpan: TextSpan.nullable(),
})
export type Measure = z.infer<typeof Measure>

/**
 * The line's main amount. `alternative` is a slashed conversion ("250g/9oz"
 * keeps 9 oz here). `arithmetic` is a two-measure expression ("1 cup plus 2
 * tbsp"): this amount and the part's unit are the first measure, `second` the
 * other; how they combine belongs to scaling (docs/spec/scaling.md section 5).
 */
export const Quantity = z.object({
  ...amount,
  alternative: Measure.nullable(),
  arithmetic: z.object({ operator: z.enum(['plus', 'minus']), second: Measure }).nullable(),
})
export type Quantity = z.infer<typeof Quantity>

/** The unit of the main amount. */
export const Unit = z.object({
  id: UnitId,
  text: z.string(),
  span: TextSpan,
  modifier: z.enum(['heaped', 'level', 'rounded']).nullable(),
})
export type Unit = z.infer<typeof Unit>

/** Words of the line as written: the ingredient, its prep or a note. */
export const TextField = z.object({ text: z.string(), span: TextSpan })
export type TextField = z.infer<typeof TextField>

/**
 * The size of each item or container: a size word ("large") or a stated pack
 * size ("400g" in "1 x 400g tin"), whose measure is then `pack`. The pack
 * count scales, the pack size does not (docs/spec/scaling.md section 4).
 */
export const Size = z.object({ ...TextField.shape, pack: Measure.nullable() })
export type Size = z.infer<typeof Size>

/**
 * The line's amount in its resolved ingredient's canonical measure: grams,
 * millilitres or a count of items (docs/spec/food-knowledge-base.md section
 * 6). Found from unit facts, a stated pack size and the ingredient's density,
 * item weights and typical packs.
 */
export const Canonical = z.object({
  dimension: z.enum(['mass', 'volume', 'count']),
  unit: z.enum(['g', 'ml', 'count']),
  min: z.number().min(0),
  max: z.number().min(0),
})
export type Canonical = z.infer<typeof Canonical>

/** The recipe's unit system: it sets the tablespoon, cup, fluid ounce and pint. */
export const UnitSystem = z.enum(['uk', 'us', 'au'])
export type UnitSystem = z.infer<typeof UnitSystem>

/** A food knowledge base ingredient id (UUID, docs/spec/data-model.md section 1). */
export const IngredientId = z.uuid()

/**
 * Resolution (CONTEXT.md, docs/spec/food-knowledge-base.md section 7): the
 * ingredient the line names (`exact`), a broader one that clearly applies
 * (`parent`), or none (`unresolved`, no ingredient id).
 */
export const Resolution = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('exact'), ingredientId: IngredientId }),
  z.object({ kind: z.literal('parent'), ingredientId: IngredientId }),
  z.object({ kind: z.literal('unresolved'), ingredientId: z.null() }),
])
export type Resolution = z.infer<typeof Resolution>
export type ResolutionKind = Resolution['kind']

/** A decided null field means the line has none ("salt, to taste" has no quantity or unit). */
export const QuantityDecision = decision(Quantity.nullable())
export const UnitDecision = decision(Unit.nullable())
export const SizeDecision = decision(Size.nullable())
export const TextFieldDecision = decision(TextField.nullable())
export const OptionalDecision = decision(z.boolean())
export const CanonicalDecision = decision(Canonical)
export const UnitSystemDecision = decision(UnitSystem)
/**
 * Stage 5. Its source is the rung that settled it; a Clef pick also carries
 * its confidence and up to three alternatives. A decided null is a
 * not-an-ingredient line, which has no ingredient (and is never unresolved).
 */
export const ResolutionDecision = decision(Resolution.nullable())

/** One part of an ingredient line: part 0 for a line that was not split. */
export const Part = z.object({
  index: z.int().min(0),
  kind: LineKindDecision,
  quantity: QuantityDecision,
  unit: UnitDecision,
  size: SizeDecision,
  ingredient: TextFieldDecision,
  prep: TextFieldDecision,
  note: TextFieldDecision,
  optional: OptionalDecision,
  resolution: ResolutionDecision,
  canonical: CanonicalDecision,
})
export type Part = z.infer<typeof Part>

export const Line = z.object({
  /** The original line's index in the source document's `ingredientLines`. */
  index: z.int().min(0),
  normalised: z.string(),
  /**
   * The offset map: for each character of `normalised`, the [start, end)
   * range of the original line it came from.
   */
  offsets: z.array(z.tuple([z.int().min(0), z.int().min(0)])),
  role: RoleDecision,
  /** Null when the line is decided not to be an ingredient line. */
  split: SplitDecision.nullable(),
  /** Empty when the line is decided not to be an ingredient line. */
  parts: z.array(Part),
})
export type Line = z.infer<typeof Line>

export const FlagCode = z.enum([
  'low_confidence',
  'review_first',
  'extract_disagreement',
  'no_conversion',
  'implausible_amount',
  'duplicate_ingredient',
  'unit_mismatch',
  'servings_unknown',
  'unit_system_assumed',
  'meal_type_fallback',
  'tag_suggestion',
  'orphaned_correction',
  'arithmetic_quantity',
  /** Stage 9: no line of the recipe is an ingredient line (recipe-level, field `lines`). */
  'no_ingredient_lines',
])
export type FlagCode = z.infer<typeof FlagCode>

/**
 * What a flag points at. `field` names the output field, which is also the
 * correction field (docs/spec/data-model.md section 4.4), so a correction to
 * the target clears the flag.
 */
export const FlagTarget = z.discriminatedUnion('scope', [
  z.object({
    scope: z.literal('line'),
    lineIndex: z.int().min(0),
    partIndex: z.int().min(0),
    field: z.string(),
  }),
  z.object({ scope: z.literal('recipe'), field: z.string() }),
])
export type FlagTarget = z.infer<typeof FlagTarget>

/**
 * A review question (docs/spec/engine-pipeline.md section 5): what it points
 * at, why, how much it matters, the engine's answer and up to three other
 * answers offered as one-tap alternatives. The fields after `alternatives`
 * were added later and default to null, so a document stored without them
 * still parses.
 */
export const Flag = z.object({
  target: FlagTarget,
  code: FlagCode,
  severity: z.enum(['check', 'info']),
  /** The engine's answer (or, for an orphaned correction, the old value). */
  answer: z.unknown(),
  alternatives: z.array(z.object({ value: z.unknown(), probability: z.number().min(0).max(1) })),
  /**
   * The part of the original line to highlight: the target field's words, or
   * the whole line for a field with none of its own (role, split, kind). Null
   * for a recipe-level flag and for a line the recipe no longer has.
   */
  span: TextSpan.nullable().default(null),
  /**
   * Another line the question refers to: for `duplicate_ingredient`, the
   * first line in the section naming the same ingredient ("Butter is also on
   * line 2"). Null for every other flag.
   */
  related: z
    .object({ lineIndex: z.int().min(0), partIndex: z.int().min(0) })
    .nullable()
    .default(null),
})
export type Flag = z.infer<typeof Flag>

/** Stage 8. The title is the source document's, unless a correction pins another. */
export const TitleDecision = decision(z.string())

/** How the recipe's yield counts: people served, or things made ("Makes 12"). */
export const YieldKind = z.enum(['serves', 'makes'])
export type YieldKind = z.infer<typeof YieldKind>

/**
 * Servings in the recipe's yield kind (docs/spec/data-model.md section 6):
 * people for `serves`, things made for `makes`. A range is reduced to its
 * lower bound (docs/spec/scaling.md section 2).
 */
export const Servings = z.object({ kind: YieldKind, count: z.number().positive() })
export type Servings = z.infer<typeof Servings>

/** Stage 8. Unknown servings is flagged `servings_unknown`: scaling needs them. */
export const ServingsDecision = decision(Servings)

/** Stage 8. Total time in minutes (decimals allowed). Unknown is a valid fact, so it is not flagged. */
export const TotalTimeDecision = decision(z.number().positive())

/** The `diet` dimension's values (docs/spec/tag-taxonomy.md), in the taxonomy's order. */
export const Diet = z.enum([
  'vegan',
  'vegetarian',
  'pescatarian',
  'gluten_free',
  'dairy_free',
  'egg_free',
  'nut_free',
])
export type Diet = z.infer<typeof Diet>

/**
 * Stage 8. Always `derived` from the resolved lines and the knowledge base,
 * never classified or corrected directly; implied values are stored (a vegan
 * recipe also carries vegetarian, pescatarian, dairy free and egg free).
 */
export const DietDecision = decision(z.array(Diet))

/**
 * A tag value's slug in its dimension (docs/spec/tag-taxonomy.md). The
 * taxonomy itself is engine configuration, versioned with the engine.
 */
export const TagSlug = z.string().min(1)

/**
 * Stage 8. A single-valued dimension (`cuisine`, `method`, `effort`), one Clef
 * Choice with `none`. A decided null is no value: Clef answered `none`, the
 * answer is below its gate and only offered as a `tag_suggestion`, or a
 * correction removed the value. A Clef decision keeps its answer (a slug or
 * `none`), confidence and top three alternatives either way.
 */
export const TagChoiceDecision = decision(TagSlug.nullable())

/**
 * Stage 8. One value of a multi-valued dimension (`meal`, `protein`, `carb`,
 * `equipment`), one Clef Noul each: true when the value applies, false when
 * it does not (Clef's confident no, or a correction removed it), null when it
 * is unknown. A Clef decision keeps its yes or no answer, the confidence
 * |2p - 1| and the other answer as its one alternative; its value is null
 * when the answer is below the value's threshold (a yes is then offered as a
 * `tag_suggestion`).
 */
export const TagNoulDecision = decision(z.boolean())

/** A multi-valued dimension: every value of the taxonomy's dimension, by slug. */
export const TagValues = z.record(TagSlug, TagNoulDecision)

/** The recipe's tags by dimension. */
export const Tags = z.object({
  diet: DietDecision,
  meal: TagValues,
  cuisine: TagChoiceDecision,
  protein: TagValues,
  carb: TagValues,
  method: TagChoiceDecision,
  effort: TagChoiceDecision,
  equipment: TagValues,
})
export type Tags = z.infer<typeof Tags>

export const RecipeFacts = z.object({
  title: TitleDecision,
  servings: ServingsDecision,
  totalTime: TotalTimeDecision,
  unitSystem: UnitSystemDecision,
  tags: Tags,
})
export type RecipeFacts = z.infer<typeof RecipeFacts>

export const RunStatus = z.enum(['complete', 'partial'])
export type RunStatus = z.infer<typeof RunStatus>

export const EngineOutput = z.object({
  engineVersion: z.string(),
  kbVersion: z.string(),
  runStatus: RunStatus,
  lines: z.array(Line),
  recipe: RecipeFacts,
  flags: z.array(Flag),
})
export type EngineOutput = z.infer<typeof EngineOutput>
