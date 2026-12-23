import type { KbSnapshot as Kb } from '@finders-eaters/kb/snapshot'
import type { EngineConfig } from '../config.ts'
import type { Question } from '../flags.ts'
import { unknownDecision, type Decided, type ModelDecision } from '../ladder.ts'
import type { Line, Tags } from '../output.ts'
import { countedResolutions } from './diet.ts'
import type { TagPins } from '../pins.ts'
import type { NoulAnswers, TagAnswers } from './recipe-request.ts'

/** Clef's answers stage 8's multi-valued tags read: the value Nouls and the meal-type fallback Choice. */
export interface NoulTagAnswers {
  nouls: NoulAnswers
  mealFallback?: ModelDecision<string> | undefined
}

/** The single-valued tag dimensions the output carries, one Clef Choice each. */
export type ChoiceDimension = 'cuisine' | 'method' | 'effort'
const CHOICE_DIMENSIONS: readonly ChoiceDimension[] = ['cuisine', 'method', 'effort']

/** The multi-valued tag dimensions the output carries, one Clef Noul per value. */
export type NoulDimension = 'meal' | 'protein' | 'carb' | 'equipment'
export const NOUL_DIMENSIONS: readonly NoulDimension[] = ['meal', 'protein', 'carb', 'equipment']

/** Clef's answer that no value of the dimension fits. */
const NONE = 'none'

/**
 * Stage 8's single-valued tags (docs/spec/tag-taxonomy.md, "How tags are
 * assigned"): an added pin skips the ladder, and a removed pin suppresses
 * Clef's answer only when the answer is that value. Else Clef's answer is
 * applied when its dimension is `auto` and the answer clears the gate, and
 * otherwise only offered as a `tag_suggestion` on the field accepting it would
 * correct (`tag:<dimension>:<value>`). A `none` answer applies nothing and
 * suggests nothing. With no answers (Clef unavailable) a dimension with no
 * added pin is unknown.
 */
export function decideChoiceTags(
  answers: TagAnswers | undefined,
  pins: Map<string, TagPins>,
  config: EngineConfig,
): { tags: Pick<Tags, ChoiceDimension>; flags: Question[] } {
  const flags: Question[] = []
  const decide = (dim: ChoiceDimension): Decided<string | null> => {
    const pinned = pins.get(dim)
    const added = [...(pinned?.added ?? [])].at(-1)
    if (added !== undefined) return { source: 'correction', value: added }
    const answer = answers?.[dim]
    if (!answer) return unknownDecision
    if (pinned?.removed.has(answer.answer)) return { source: 'correction', value: null }
    const { mode, gate } = config.tagModes[dim] ?? { mode: 'review-first', gate: 1 }
    const applied = answer.answer !== NONE && mode === 'auto' && answer.confidence >= gate
    if (answer.answer !== NONE && !applied) {
      flags.push({
        target: { scope: 'recipe', field: `tag:${dim}:${answer.answer}` },
        code: 'tag_suggestion',
        severity: 'check',
        answer: answer.answer,
        // `none` is not a value to offer: leaving the dimension unset is the review's own
        // choice. Nor is a value the user removed.
        alternatives: answer.alternatives.filter(
          (a) => a.value !== NONE && !pinned?.removed.has(a.value),
        ),
      })
    }
    return { ...answer, value: applied ? answer.answer : null }
  }
  const tags = Object.fromEntries(CHOICE_DIMENSIONS.map((dim) => [dim, decide(dim)]))
  return { tags: tags as Pick<Tags, ChoiceDimension>, flags }
}

/**
 * Stage 8's multi-valued tags (docs/spec/tag-taxonomy.md, "Applying tags"):
 * every value of each dimension is decided on its own. A pin settles its
 * value (an added one wins over a removed one). Else Clef's yes is applied at
 * or above the value's threshold, and below it only offered as a
 * `tag_suggestion` on `tag:<dimension>:<value>`; Clef's no is a known no at or
 * above the threshold and unknown below it, and suggests nothing. With no
 * answers (Clef unavailable) every unpinned value is unknown. A `protein`
 * yes also passes the protein gate: where the gate fails it is a known no
 * with no suggestion, and where it cannot tell the value is unknown and
 * offered as a suggestion.
 *
 * Meal type always has a value: when none passes, the fallback Choice's pick
 * is applied and flagged `meal_type_fallback` (in place of any suggestion for
 * that value). A value the user removed is never picked or offered: the
 * Choice's next-ranked value is applied instead.
 */
export function decideNoulTags(
  answers: NoulTagAnswers | undefined,
  pins: Map<string, TagPins>,
  config: EngineConfig,
  protein: ProteinGate,
): { tags: Pick<Tags, NoulDimension>; flags: Question[] } {
  const flags: Question[] = []
  const decide = (dim: NoulDimension, slug: string): Decided<boolean | null> => {
    const pinned = pins.get(dim)
    if (pinned?.added.has(slug)) return { source: 'correction', value: true }
    if (pinned?.removed.has(slug)) return { source: 'correction', value: false }
    const answer = answers?.nouls[dim]?.[slug]
    if (!answer) return unknownDecision
    const gate = config.tagValueGates[dim]?.[slug]
    const clears = gate !== undefined && answer.confidence >= gate
    if (!answer.answer) return { ...answer, value: clears ? false : null }
    const checked = dim === 'protein' ? protein(slug) : 'pass'
    // The ingredients say it is not a main protein: a known no, offered to no one.
    if (checked === 'fail') return { ...answer, value: false }
    if (!clears || checked === 'unknown') {
      flags.push({
        target: { scope: 'recipe', field: `tag:${dim}:${slug}` },
        code: 'tag_suggestion',
        severity: 'check',
        // The value is what review offers; accepting it is the only alternative to leaving it unset.
        answer: slug,
        alternatives: [],
      })
    }
    return { ...answer, value: clears && checked === 'pass' ? true : null }
  }
  const tags = Object.fromEntries(
    NOUL_DIMENSIONS.map((dim) => {
      const values = Object.keys(config.taxonomy.dimensions[dim]?.values ?? {})
      return [dim, Object.fromEntries(values.map((slug) => [slug, decide(dim, slug)]))]
    }),
  ) as Pick<Tags, NoulDimension>
  const fallback = mealFallback(tags.meal, answers?.mealFallback, pins.get('meal'))
  if (!fallback) return { tags, flags }
  tags.meal[fallback.slug] = fallback.decided
  const field = `tag:meal:${fallback.slug}`
  return { tags, flags: [...flags.filter((f) => f.target.field !== field), fallback.flag] }
}

/** What the ingredients say of one `protein` value. */
export type ProteinGate = (protein: string) => 'pass' | 'fail' | 'unknown'

/** What the protein gate reads from the knowledge base snapshot: the branches and the "is a" chain. */
export type ProteinKb = Pick<Kb, 'proteinBranches' | 'isA' | 'has'>

/**
 * The protein gate (docs/spec/tag-taxonomy.md, "Applying tags"): a value
 * passes when a counted line (as diet derivation counts them) resolves under
 * one of its branches in the "is a" hierarchy. It fails when there is a
 * counted line, every counted line is resolved exactly and none is under a
 * branch. Unknown beats wrong, so it cannot tell when no line is counted, when
 * a counted line is not resolved or resolved only to a parent (which may sit
 * above the branch), when the knowledge base has no branch for the value, or
 * when there is no knowledge base (null).
 */
export function proteinGate(lines: Line[], kb: ProteinKb | null): ProteinGate {
  if (kb === null) return () => 'unknown'
  const counted = countedResolutions(lines)
  const resolved = counted.flatMap((r) =>
    r?.ingredientId != null && kb.has(r.ingredientId) ? [r.ingredientId] : [],
  )
  const allExact =
    counted.length > 0 && counted.every((r) => r?.kind === 'exact' && kb.has(r.ingredientId))
  return (protein) => {
    const branches = kb.proteinBranches(protein)
    if (branches.length === 0) return 'unknown'
    if (resolved.some((id) => branches.some((branch) => kb.isA(id, branch)))) return 'pass'
    return allExact ? 'fail' : 'unknown'
  }
}

/**
 * The meal-type fallback, when no meal value passes and Clef answered the
 * Choice: its highest-ranked value the user has not removed, applied with the
 * Choice's confidence, and the flag that asks review to confirm it.
 */
function mealFallback(
  meal: Tags['meal'],
  answer: ModelDecision<string> | undefined,
  pinned: TagPins | undefined,
) {
  if (!answer || Object.values(meal).some((d) => d.value === true)) return undefined
  const ranked = [answer.answer, ...answer.alternatives.map((a) => a.value)].filter(
    (slug) => slug in meal && !pinned?.removed.has(slug),
  )
  const slug = ranked[0]
  if (slug === undefined) return undefined
  const decided: Tags['meal'][string] = {
    source: 'model',
    value: true,
    answer: true,
    confidence: answer.confidence,
    alternatives: [],
  }
  const flag: Question = {
    target: { scope: 'recipe', field: `tag:meal:${slug}` },
    code: 'meal_type_fallback',
    severity: 'check',
    answer: slug,
    alternatives: answer.alternatives.filter(
      (a) => a.value !== slug && !pinned?.removed.has(a.value),
    ),
  }
  return { slug, decided, flag }
}
