import type { KbSnapshot as Kb } from '@finders-eaters/kb/snapshot'
import type { Settled } from '../ladder.ts'
import type { Resolution } from '../output.ts'

/** What stage 5 reads from the knowledge base snapshot so far: the name index. */
export type ResolveKb = Pick<Kb, 'lookupName'>

const unresolved: Settled<Resolution> = {
  source: 'rule',
  value: { kind: 'unresolved', ingredientId: null },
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
