// Name forms for the index: normalised, then the singular guesses. Lookups try
// them in order, and only names the KB actually holds can match, so a wrong
// guess costs nothing.
import { normaliseName } from '../normalise.ts'

const irregular: Record<string, string> = { leaves: 'leaf', loaves: 'loaf', halves: 'half' }

function singulars(word: string): string[] {
  const out: string[] = []
  if (irregular[word]) out.push(irregular[word])
  if (word.length > 4 && word.endsWith('ies')) {
    // The plain "s" strip too: cookies -> cookie, pot-pies -> pot-pie.
    out.push(`${word.slice(0, -3)}y`, `${word.slice(0, -3)}i`, word.slice(0, -1))
  } else if (/(ches|shes|xes)$/.test(word) && word.length > 4) {
    // brioches -> brioch (peaches) and brioche
    out.push(word.slice(0, -2), word.slice(0, -1))
  } else if (/(oes|sses|zes)$/.test(word) && word.length > 4) {
    out.push(word.slice(0, -2))
  } else if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) {
    out.push(word.slice(0, -1))
  }
  return out
}

/** The normalised name first, then singular guesses for its last word. */
export function nameForms(name: string): string[] {
  const normalised = normaliseName(name)
  if (normalised === '') return []
  const cut = normalised.lastIndexOf(' ') + 1
  const head = normalised.slice(0, cut)
  const forms = [normalised, ...singulars(normalised.slice(cut)).map((w) => head + w)]
  return [...new Set(forms)]
}
