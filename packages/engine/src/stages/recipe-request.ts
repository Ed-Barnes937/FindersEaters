import type { ClefQuestion, ClefRequest } from '../clef.ts'
import type { EngineConfig } from '../config.ts'
import { choiceQuestion, modelDecision, noulDecision, type ModelDecision } from '../ladder.ts'
import type { SourceDocument } from '../source.ts'
import type { Taxonomy } from '../taxonomy.ts'

/**
 * The recipe-level Clef request (docs/spec/engine-pipeline.md sections 3 and
 * 4): one per recipe, with stage 8's tag questions and, when the recipe needs
 * it, stage 6's unit system question. The tag questions are the spike's
 * `build_recipe_request_v01` (docs/ideation/research/jev-spike/run_spike.py)
 * with `--framing v2 --taxonomy v01`, unchanged: thresholds are only valid for
 * the exact template they were tuned on.
 */

/** Stage 6's question, when the recipe needs one: the line to ask about and the source site. */
export interface UnitSystemAsk {
  line: string
  site: string | null
}

/** Clef's answer to each single-valued dimension's Choice, by dimension slug. */
export type TagAnswers = Record<string, ModelDecision<string>>

/** Clef's answer to each multi-valued dimension's Nouls, by dimension slug and then value slug. */
export type NoulAnswers = Record<string, Record<string, ModelDecision<boolean>>>

/** The spike's `none` option for a Choice whose taxonomy has no `none` value of its own. */
const NONE_CRITERION = 'None of the other values fits, or it cannot be told from the recipe.'

/** The meal-type fallback Choice's question id (docs/spec/tag-taxonomy.md, "Applying tags"). */
export const MEAL_FALLBACK = 'meal_fallback'

/**
 * The meal-type fallback Choice's instructions: the meal question asked as a
 * pick of one. Not from the spike, which had no fallback; invented here.
 */
const MEAL_FALLBACK_QUESTION = 'Which one of these would a UK home cook most likely serve this as?'

/** The question id of one value's Noul in a multi-valued dimension. */
export const noulId = (dim: string, slug: string) => `${dim}__${slug}`

/**
 * The tag questions, by question id, in taxonomy order. A single-valued
 * dimension is one Choice over its values' definitions plus `none`. A
 * multi-valued dimension is one Noul per value, `<dimension>__<value>`, in the
 * spike's words: the question with `X` or `…` as the value's label in lower
 * case, then `'<label>' means: <definition>`. A taxonomy with a `meal`
 * dimension also has the meal-type fallback, a Choice over the meal values'
 * definitions with no `none`: a recipe always has a meal type.
 */
export function tagQuestions(taxonomy: Taxonomy): Record<string, ClefQuestion> {
  const questions: Record<string, ClefQuestion> = {}
  for (const [dim, spec] of Object.entries(taxonomy.dimensions)) {
    if (spec.cardinality === 'single') {
      const criteria: Record<string, string> = Object.fromEntries(
        Object.entries(spec.values).map(([slug, value]) => [slug, value.definition]),
      )
      criteria.none ??= NONE_CRITERION
      questions[dim] = choiceQuestion({ instructions: spec.question, criteria })
      continue
    }
    for (const [slug, { label, definition }] of Object.entries(spec.values)) {
      // The spike's `re.sub(r"\bX\b|…", label.lower(), question)`.
      const ask = spec.question.replace(/\bX\b|…/g, () => label.toLowerCase())
      questions[noulId(dim, slug)] = {
        type: 'noul',
        instructions: `${ask} '${label}' means: ${definition}`,
      }
    }
  }
  const meal = taxonomy.dimensions.meal
  if (meal) {
    questions[MEAL_FALLBACK] = choiceQuestion({
      instructions: MEAL_FALLBACK_QUESTION,
      criteria: Object.fromEntries(
        Object.entries(meal.values).map(([slug, value]) => [slug, value.definition]),
      ),
    })
  }
  return questions
}

/**
 * The recipe-level request, or null when it has no question to ask (a
 * taxonomy with no dimensions, as the golden line runs use, and no unit
 * system question). State is the spike's: title, the ingredient lines as
 * written and the method text for the tags; the line and site for the unit
 * system. A recipe that needs both carries both states in one request.
 */
export function recipeLevelRequest(
  input: SourceDocument,
  unitSystem: UnitSystemAsk | null,
  config: EngineConfig,
): ClefRequest | null {
  const tags = tagQuestions(config.taxonomy)
  const state: Record<string, unknown> = {}
  const questions: Record<string, ClefQuestion> = { ...tags }
  if (Object.keys(tags).length > 0) {
    state.title = input.title
    state.ingredients = input.ingredientLines.map((line) => line.text)
    state.method = input.method.map((step) => step.text).join('\n')
  }
  if (unitSystem) {
    state.line = unitSystem.line
    state.source_site = unitSystem.site ?? ''
    questions.unit_system = choiceQuestion(config.framing.questions.unitSystem)
  }
  return Object.keys(questions).length === 0 ? null : { state, questions }
}

/**
 * Clef's answers to the tag Choices, read the way every other Choice is: the
 * engine's own confidence and the top three alternatives. An answer missing or
 * outside the offered values is unusable (the run is then partial).
 */
export function readTagAnswers(raw: Record<string, unknown>, config: EngineConfig): TagAnswers {
  const answers: TagAnswers = {}
  for (const [dim, question] of Object.entries(tagQuestions(config.taxonomy))) {
    if (question.type !== 'choice' || dim === MEAL_FALLBACK) continue
    answers[dim] = modelDecision(raw[dim], Object.keys(question.criteria), config.confidenceFormula)
  }
  return answers
}

/**
 * Clef's answers to the tag Nouls, by dimension and value, with the engine's
 * own confidence. An answer missing or malformed is unusable (the run is then
 * partial).
 */
export function readNoulAnswers(raw: Record<string, unknown>, config: EngineConfig): NoulAnswers {
  const answers: NoulAnswers = {}
  for (const [dim, spec] of Object.entries(config.taxonomy.dimensions)) {
    if (spec.cardinality !== 'multi') continue
    answers[dim] = Object.fromEntries(
      Object.keys(spec.values).map((slug) => [
        slug,
        noulDecision(raw[noulId(dim, slug)], config.confidenceFormula),
      ]),
    )
  }
  return answers
}

/**
 * Clef's answer to the meal-type fallback Choice, or undefined when the
 * taxonomy has no meal dimension. Unusable the way every other Choice is.
 */
export function readMealFallback(
  raw: Record<string, unknown>,
  config: EngineConfig,
): ModelDecision<string> | undefined {
  const meal = config.taxonomy.dimensions.meal
  if (!meal) return undefined
  return modelDecision(raw[MEAL_FALLBACK], Object.keys(meal.values), config.confidenceFormula)
}
