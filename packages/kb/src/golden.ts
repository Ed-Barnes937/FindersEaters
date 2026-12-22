// The golden set's ingredient strings, dev split only: the held-out lines stay
// unread (docs/research/golden-set.md), so they are filtered out before any
// field of theirs is looked at.
import { readFile } from 'node:fs/promises'
import { parse } from 'yaml'
import type { AcceptedGap, Subject } from './gaps.ts'

interface GoldenLine {
  id: string
  set?: string
  role?: string
  kind?: string
  fields?: { ingredient?: string | string[] | null }
}

/** Ingredient lines of the dev split; `fields.ingredient` is a span or a list of acceptable spans. */
export function goldenSubjects(json: { lines: GoldenLine[] }): Subject[] {
  const out: Subject[] = []
  for (const line of json.lines) {
    if ((line.set ?? 'dev') !== 'dev') continue
    if (line.role !== 'ingredient' || line.kind === 'not_ingredient') continue
    const field = line.fields?.ingredient
    const names = (Array.isArray(field) ? field : field ? [field] : []).filter(
      (n) => n.trim() !== '',
    )
    if (names.length > 0) out.push({ origin: `golden ${line.id}`, names })
  }
  return out
}

export async function readGoldenSubjects(path: string): Promise<Subject[]> {
  return goldenSubjects(JSON.parse(await readFile(path, 'utf8')) as { lines: GoldenLine[] })
}

export async function readAcceptedGaps(path: string): Promise<AcceptedGap[]> {
  const entries = (parse(await readFile(path, 'utf8')) ?? []) as Partial<AcceptedGap>[]
  for (const e of entries) {
    if (!e.name || !e.reason)
      throw new Error(`${path}: every accepted gap needs a name and a reason`)
  }
  return entries as AcceptedGap[]
}
