// Plain-English text for a reason. Node-free: the web app imports it through the barrel.
import type { Reason } from './types.ts'

export type Labels = { names: Record<string, string>; referenceDate: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']
const DAY_MS = 86_400_000

export const nameOf = (labels: Labels, id: string): string => labels.names[id] ?? id

/** Plain English for one reason, using the spec's intended phrasings (section 5). */
export function describeReason(reason: Reason, labels: Labels): string {
  switch (reason.kind) {
    case 'favourite':
      return 'A favourite'
    case 'effort':
      return reason.value === 'easy' ? 'Easy' : 'Hard: more hands-on'
    case 'fresh':
      return reason.planEmpty
        ? 'A first pick: nothing to match yet'
        : 'Different from the rest of the plan'
    case 'recently_cooked': {
      const days = Math.round((Date.parse(labels.referenceDate) - Date.parse(reason.date)) / DAY_MS)
      if (days < 0) {
        const d = new Date(`${reason.date}T00:00:00Z`)
        return `Already planned for ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
      }
      if (days === 0) return 'Had it today'
      return days === 1 ? 'Had it 1 day ago' : `Had it ${days} days ago`
    }
    case 'overlap': {
      const [a, b] = reason.shared
      if (a === undefined) return 'Shares ingredients with the plan'
      if (b === undefined) {
        return `Uses the rest of the ${nameOf(labels, a.ingredientId)} from ${nameOf(labels, a.withRecipeId)}`
      }
      const first = nameOf(labels, a.ingredientId)
      const second = nameOf(labels, b.ingredientId)
      return a.withRecipeId === b.withRecipeId
        ? `Shares ${first} and ${second} with ${nameOf(labels, a.withRecipeId)}`
        : `Shares ${first} with ${nameOf(labels, a.withRecipeId)} and ${second} with ${nameOf(labels, b.withRecipeId)}`
    }
    case 'variety': {
      const top = reason.shared.slice().sort((x, y) => y.count - x.count)[0]
      if (top === undefined) return 'Similar to the rest of the plan'
      return top.count <= 1
        ? `Another ${top.value} dish`
        : `${ORDINALS[top.count] ?? `Number ${top.count + 1}`} ${top.value} dish this week`
    }
  }
}
