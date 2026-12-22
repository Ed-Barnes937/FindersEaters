// The one function that derives the projections from an engine output
// (docs/spec/data-model.md section 4.3). Pure: no database access.
import type { EngineOutput } from '@finders-eaters/recipe-documents/output'

export interface ProjectedLine {
  lineIndex: number
  partIndex: number
  kind: string | null
  nameNormalised: string | null
}

export interface ProjectedTag {
  dimension: string
  value: string
  source: string
}

export interface Projection {
  lines: ProjectedLine[]
  tags: ProjectedTag[]
  needsReview: boolean
}

export function projectOutput(output: EngineOutput): Projection {
  const lines = output.lines.flatMap((line) =>
    line.parts.map((part) => ({
      lineIndex: line.index,
      partIndex: part.index,
      kind: part.kind.value,
      // The ingredient name is not decided in the output yet (see below).
      nameNormalised: null,
    })),
  )
  // Pinned decisions are never flagged and a correction clears its target's
  // flag, so a `check` flag in the output is exactly "needs review".
  const needsReview = output.flags.some((flag) => flag.severity === 'check')
  // Tags, ingredient resolution and the `optional` mark are still
  // `NotYetDecided` in the engine's output type (engine stages 6 to 8), so
  // there is nothing to project for them yet.
  return { lines, tags: [], needsReview }
}
