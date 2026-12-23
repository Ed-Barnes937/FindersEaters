import type { EngineConfig } from '../config.ts'
import type { Question } from '../flags.ts'
import { unknownDecision, type Decided } from '../ladder.ts'
import type { Tags } from '../output.ts'
import type { TagPins } from '../pins.ts'
import type { NoulAnswers, TagAnswers } from './recipe-request.ts'

/** The single-valued tag dimensions the output carries, one Clef Choice each. */
export type ChoiceDimension = 'cuisine' | 'method' | 'effort'
const CHOICE_DIMENSIONS: readonly ChoiceDimension[] = ['cuisine', 'method', 'effort']

/** The multi-valued tag dimensions the output carries, one Clef Noul per value. */
export type NoulDimension = 'meal' | 'protein' | 'carb' | 'equipment'
const NOUL_DIMENSIONS: readonly NoulDimension[] = ['meal', 'protein', 'carb', 'equipment']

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
        // `none` is not a value to offer: leaving the dimension unset is the review's own choice.
        alternatives: answer.alternatives.filter((a) => a.value !== NONE),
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
 * answers (Clef unavailable) every unpinned value is unknown.
 */
export function decideNoulTags(
  answers: NoulAnswers | undefined,
  pins: Map<string, TagPins>,
  config: EngineConfig,
): { tags: Pick<Tags, NoulDimension>; flags: Question[] } {
  const flags: Question[] = []
  const decide = (dim: NoulDimension, slug: string): Decided<boolean | null> => {
    const pinned = pins.get(dim)
    if (pinned?.added.has(slug)) return { source: 'correction', value: true }
    if (pinned?.removed.has(slug)) return { source: 'correction', value: false }
    const answer = answers?.[dim]?.[slug]
    if (!answer) return unknownDecision
    const gate = config.tagValueGates[dim]?.[slug]
    const clears = gate !== undefined && answer.confidence >= gate
    if (answer.answer && !clears) {
      flags.push({
        target: { scope: 'recipe', field: `tag:${dim}:${slug}` },
        code: 'tag_suggestion',
        severity: 'check',
        // The value is what review offers; accepting it is the only alternative to leaving it unset.
        answer: slug,
        alternatives: [],
      })
    }
    return { ...answer, value: clears ? answer.answer : null }
  }
  const tags = Object.fromEntries(
    NOUL_DIMENSIONS.map((dim) => {
      const values = Object.keys(config.taxonomy.dimensions[dim]?.values ?? {})
      return [dim, Object.fromEntries(values.map((slug) => [slug, decide(dim, slug)]))]
    }),
  )
  return { tags: tags as Pick<Tags, NoulDimension>, flags }
}
