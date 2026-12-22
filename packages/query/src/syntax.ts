// Small text helpers shared by the parser, the printer and the field registry.

/** What a field's `parse` receives: the operator and value tokens after `field:`. */
export type ValueToken = { text: string; start: number; end: number; quoted: boolean }

const needsQuote = /[\s()",\\]/

export function quote(text: string): string {
  return `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
}

/** A value after `field:`, quoted only when it has to be. */
export function formatValue(text: string): string {
  if (text.length === 0 || needsQuote.test(text) || /^[<>]/.test(text)) return quote(text)
  return text
}

/** A bare title word, quoted when it would read as syntax. */
export function formatWord(text: string): string {
  if (formatValue(text) !== text || text.includes(':') || text.startsWith('-')) return quote(text)
  return text
}

/** Lowercase, and spaces or hyphens to underscores: how dimension values are compared. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replaceAll(/[\s-]+/g, '_')
}

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function sortedUnique(values: string[]): string[] {
  return [...new Set(values)].sort(compareText)
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i]
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      row[j] = Math.min(
        (previous[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      )
    }
    previous = row
  }
  return previous[b.length] ?? 0
}

/** The closest candidate to `input`, if it is close enough to be a plausible typo. */
export function closest(input: string, candidates: string[]): string | null {
  const target = input.toLowerCase()
  const limit = Math.max(1, Math.floor(target.length / 3))
  let best: string | null = null
  let bestDistance = limit + 1
  for (const candidate of candidates) {
    const d = distance(target, candidate.toLowerCase())
    if (d < bestDistance) {
      best = candidate
      bestDistance = d
    }
  }
  return best
}
