import type { EngineConfig } from '../config.ts'
import type { Question } from '../flags.ts'
import { unknownDecision, type Decided } from '../ladder.ts'
import type { Tags } from '../output.ts'
import type { TagPins } from '../pins.ts'
import type { TagAnswers } from './recipe-request.ts'

/** The single-valued tag dimensions the output carries, one Clef Choice each. */
export type ChoiceDimension = 'cuisine' | 'method' | 'effort'
const CHOICE_DIMENSIONS: readonly ChoiceDimension[] = ['cuisine', 'method', 'effort']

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
    if (pinned?.added !== undefined) return { source: 'correction', value: pinned.added }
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
