import type { KbSnapshot as Kb } from '@finders-eaters/kb/snapshot'
import type { Settled } from '../ladder.ts'
import type { Resolution } from '../output.ts'

/**
 * What stage 5 reads from the knowledge base snapshot: the name index, the
 * "is a" ancestors and each ingredient's slug and display name.
 */
export type ResolveKb = Pick<Kb, 'lookupName' | 'ancestors' | 'ingredient'>

export const UNRESOLVED = { kind: 'unresolved', ingredientId: null } as const

const unresolved: Settled<Resolution> = { source: 'rule', value: UNRESOLVED }

/** The option for "none of these", as the spike framed the resolution question. */
export const NONE = 'none'

/**
 * At most this many options in the resolution question, `none` included: seven
 * candidates plus `none`. A recorded reading of "up to 8 candidates ... plus
 * `none`" in docs/spec/engine-pipeline.md section 3 (#132), which could also
 * be read as eight candidates plus `none`.
 */
const MAX_OPTIONS = 8

/** An ingredient offered to Clef for a line: its option key is the slug, its description the display name. */
export interface Candidate {
  ingredientId: string
  key: string
  name: string
}

/**
 * Stage 5's rule rung (docs/spec/engine-pipeline.md section 3). The span is
 * looked up in the name index, best-ranked names first (own en-gb, then other
 * own, then OFF). When the best-ranked names point at one ingredient, the line
 * resolves to it exactly. When neither the span nor any shorter run of its
 * words is in the index, there is nothing to pick from and the line is
 * unresolved; a line with no ingredient words is too. Anything else is null:
 * the rule cannot settle it, and the Clef rung picks over candidates (#132).
 */
export function resolveByRule(span: string | null, kb: ResolveKb): Settled<Resolution> | null {
  if (span === null) return unresolved
  const hits = kb.lookupName(span)
  if (hits.length > 0) {
    const best = hits.filter((hit) => hit.rank === hits[0]!.rank)
    return best.length === 1
      ? { source: 'rule', value: { kind: 'exact', ingredientId: best[0]!.ingredient } }
      : null
  }
  return subSpans(span).some((sub) => kb.lookupName(sub).length > 0) ? null : unresolved
}

/**
 * Stage 5's candidates for the Clef rung: the index hits for the span and
 * every shorter run of its words, longest first, then each hit's "is a"
 * ancestors, nearest first; at most seven, so that with `none` the question
 * has eight options.
 */
export function candidatesFor(span: string, kb: ResolveKb): Candidate[] {
  const hits = [span, ...subSpans(span)].flatMap((sub) =>
    kb.lookupName(sub).map((hit) => hit.ingredient),
  )
  const ancestors = hits.flatMap((id) => kb.ancestors(id).slice(1))
  const ids = [...new Set([...hits, ...ancestors])]
  return ids
    .map((id) => {
      const ingredient = kb.ingredient(id)
      return { ingredientId: id, key: ingredient.slug, name: ingredient.displayName }
    })
    .filter((candidate) => candidate.key !== NONE)
    .slice(0, MAX_OPTIONS - 1)
}

/**
 * The resolution a candidate gives the line: `exact` when the span itself is
 * one of its names, `parent` when it is an ancestor or a hit for part of the
 * span. `none` is unresolved.
 */
export function resolutionOf(
  key: string,
  candidates: Candidate[],
  span: string | null,
  kb: ResolveKb,
): Resolution {
  const candidate = candidates.find((c) => c.key === key)
  if (!candidate) return UNRESOLVED
  const whole =
    span !== null && kb.lookupName(span).some((hit) => hit.ingredient === candidate.ingredientId)
  return { kind: whole ? 'exact' : 'parent', ingredientId: candidate.ingredientId }
}

/** Every shorter run of the span's words, longest first. */
function subSpans(span: string): string[] {
  const words = span.split(/\s+/).filter((word) => word !== '')
  const out: string[] = []
  for (let length = words.length - 1; length > 0; length -= 1) {
    for (let start = 0; start + length <= words.length; start += 1) {
      out.push(words.slice(start, start + length).join(' '))
    }
  }
  return out
}
