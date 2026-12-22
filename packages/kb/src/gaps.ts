// The gap list: ingredient strings that do not resolve against the KB snapshot.
// A string resolves "exact" when the snapshot's name index holds it, or "parent"
// when dropping leading words (modifiers) finds a broader name ("unwaxed lemon"
// -> lemon). Anything else is a gap: accepted when the accepted-gap list holds a
// reason for it, otherwise unresolved. Pure and deterministic; the golden set is
// one source of strings (./golden.ts), library ingredients can be another.
import { normaliseName } from './normalise.ts'
import type { KbSnapshot } from './snapshot/snapshot.ts'

export interface Subject {
  /** Where the subject came from, e.g. "golden L12". Reported with a gap. */
  origin: string
  /** Acceptable spellings of one ingredient; it resolves if any of them does. */
  names: string[]
}

export interface AcceptedGap {
  name: string
  reason: string
}

export type Resolution = 'exact' | 'parent' | 'accepted' | 'unresolved'

export interface GapResult {
  /** The first spelling, normalised: the key the accepted list matches. */
  name: string
  origins: string[]
  resolution: Resolution
  /** The slug resolved to, for exact and parent. */
  slug?: string
  reason?: string
}

export interface GapReport {
  results: GapResult[]
  counts: Record<Resolution, number>
  /** Accepted-list entries that now resolve (stale) or match no subject. */
  staleAccepted: string[]
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function resolveName(
  snapshot: KbSnapshot,
  name: string,
): { kind: 'exact' | 'parent'; slug: string } | null {
  const exact = snapshot.lookupName(name)[0]
  if (exact) return { kind: 'exact', slug: snapshot.ingredient(exact.ingredient).slug }
  const words = normaliseName(name).split(' ')
  for (let i = 1; i < words.length; i++) {
    const hit = snapshot.lookupName(words.slice(i).join(' '))[0]
    if (hit) return { kind: 'parent', slug: snapshot.ingredient(hit.ingredient).slug }
  }
  return null
}

export function gapReport(
  snapshot: KbSnapshot,
  subjects: Subject[],
  accepted: AcceptedGap[],
): GapReport {
  const acceptedBy = new Map(accepted.map((a) => [normaliseName(a.name), a.reason]))
  const grouped = new Map<string, { names: string[]; origins: string[] }>()
  for (const s of subjects) {
    const key = normaliseName(s.names[0] ?? '')
    if (key === '') continue
    const entry = grouped.get(key) ?? { names: [], origins: [] }
    entry.names.push(...s.names)
    entry.origins.push(s.origin)
    grouped.set(key, entry)
  }
  const results: GapResult[] = []
  const stale: string[] = []
  const seenAccepted = new Set<string>()
  for (const [key, { names, origins }] of grouped) {
    const hits = names.map((n) => resolveName(snapshot, n)).filter((h) => h !== null)
    const best = hits.find((h) => h.kind === 'exact') ?? hits[0]
    const reason = acceptedBy.get(key)
    if (reason !== undefined) seenAccepted.add(key)
    const base = { name: key, origins: [...new Set(origins)].sort(cmp) }
    if (best) {
      results.push({ ...base, resolution: best.kind, slug: best.slug })
      if (reason !== undefined)
        stale.push(`${key}: on the accepted list but now resolves to ${best.slug}`)
    } else if (reason !== undefined) {
      results.push({ ...base, resolution: 'accepted', reason })
    } else {
      results.push({ ...base, resolution: 'unresolved' })
    }
  }
  for (const a of accepted) {
    const key = normaliseName(a.name)
    if (!seenAccepted.has(key))
      stale.push(`${key}: on the accepted list but no longer in the sources`)
  }
  results.sort((a, b) => cmp(a.name, b.name))
  const counts: Record<Resolution, number> = { exact: 0, parent: 0, accepted: 0, unresolved: 0 }
  for (const r of results) counts[r.resolution]++
  return { results, counts, staleAccepted: [...new Set(stale)].sort(cmp) }
}

/** The report text: counts, each parent resolution, each gap (unresolved first), then warnings. */
export function formatGapReport(report: GapReport): string[] {
  const { counts } = report
  const lines = [
    `kb gaps: ${report.results.length} ingredients: ${counts.exact} exact, ${counts.parent} parent, ${counts.accepted} accepted gaps, ${counts.unresolved} unresolved`,
  ]
  for (const r of report.results.filter((x) => x.resolution === 'parent')) {
    lines.push(`parent: ${r.name} -> ${r.slug} (${r.origins.join(', ')})`)
  }
  for (const r of report.results.filter((x) => x.resolution === 'unresolved')) {
    lines.push(`unresolved: ${r.name} (${r.origins.join(', ')})`)
  }
  for (const r of report.results.filter((x) => x.resolution === 'accepted')) {
    lines.push(`accepted: ${r.name} (${r.origins.join(', ')}): ${r.reason}`)
  }
  for (const s of report.staleAccepted) lines.push(`warning: ${s}`)
  return lines
}
