// suggest-report: prints the picks, their reasons, scores and the weights used, for the owner's
// review of suggestions before weights are frozen (docs/spec/v0.1.md section 17.2).
// Pure rendering is exported; only `main` touches the file system and stdout.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { syntheticLibrary } from './fixtures.ts'
import { cardReasons, detailReasons } from './reasons.ts'
import { suggest } from './suggest.ts'
import type { Reason, SuggestContext, SuggestRequest, SuggestResult } from './types.ts'
import { resolveWeights, type WeightOverrides } from './weights.ts'

export type ReportInput = {
  request: SuggestRequest
  context: SuggestContext
  weights?: WeightOverrides
  /** Optional display names for recipe ids and ingredient ids. Ids are shown when missing. */
  names?: Record<string, string>
}

export type Labels = { names: Record<string, string>; referenceDate: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']
const DAY_MS = 86_400_000

const nameOf = (labels: Labels, id: string): string => labels.names[id] ?? id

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
      const days = Math.round(
        (Date.parse(labels.referenceDate) - Date.parse(reason.date)) / DAY_MS,
      )
      if (days < 0) {
        const d = new Date(`${reason.date}T00:00:00Z`)
        return `Already planned for ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
      }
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
      const top = reason.shared
        .slice()
        .sort((x, y) => y.count - x.count)[0]
      if (top === undefined) return 'Similar to the rest of the plan'
      return top.count <= 1
        ? `Another ${top.value} dish`
        : `${ORDINALS[top.count] ?? `Number ${top.count + 1}`} ${top.value} dish this week`
    }
  }
}

const signed = (n: number): string => `${n < 0 ? '-' : '+'}${Math.abs(n).toFixed(2)}`

function weightsLine(w: ReturnType<typeof resolveWeights>): string {
  const v = w.varietyDimensions
  return (
    `overlap ${w.overlap}, favourite ${w.favourite}, effort ${w.effort}, ` +
    `recently cooked ${w.recentlyCooked}, variety ${w.variety}, overlap cap ${w.overlapCap}, ` +
    `gap days ${w.gapDays}, reason threshold ${w.reasonThreshold}; ` +
    `variety dimensions protein ${v.protein}, carb ${v.carb}, cuisine ${v.cuisine}, method ${v.method}`
  )
}

export function renderReport(input: ReportInput, result: SuggestResult): string {
  const weights = resolveWeights(input.weights)
  const labels: Labels = { names: input.names ?? {}, referenceDate: input.context.referenceDate }
  const lines: string[] = [
    `Suggest report for plan ${input.request.planId} (reference date ${labels.referenceDate})`,
    `Library: ${input.context.recipes.length} recipes; plan items: ${input.context.planRecipeIds.length}; pending: ${input.request.pending.length}; skipped: ${input.request.skipped.length}`,
    '',
  ]
  for (const g of result.groups) {
    lines.push(`Group ${g.groupIndex}: asked ${g.asked}, ${g.available} candidates available`)
  }
  lines.push('')
  result.suggestions.forEach((s, i) => {
    lines.push(
      `Pick ${i + 1}: ${nameOf(labels, s.recipeId)} (${s.recipeId}, group ${s.groupIndex}) - score ${s.score.toFixed(2)}`,
      '  Card:',
      ...cardReasons(s, weights.reasonThreshold).map((r) => `    ${describeReason(r, labels)}`),
      '  All reasons:',
      ...(s.reasons.length === 0 ? ['    (none)'] : []),
      ...detailReasons(s).map(
        (r) => `    ${signed(r.contribution)} ${r.kind}: ${describeReason(r, labels)}`,
      ),
      '',
    )
  })
  lines.push(`Weights: ${weightsLine(weights)}`)
  return lines.join('\n')
}

/** The built-in input for `--demo`: a request for 7 dinners over the synthetic 60 recipe library. */
export function demoInput(): ReportInput {
  const lib = syntheticLibrary(60)
  return {
    request: { planId: 'demo-plan', groups: [{ count: 7 }], pending: [], skipped: [] },
    context: {
      recipes: lib.recipes,
      ancestors: lib.ancestors,
      alwaysHave: lib.alwaysHave,
      planRecipeIds: ['r003'],
      referenceDate: '2026-10-13',
      pool: [lib.recipes.map((r) => r.id)],
    },
    names: lib.names,
  }
}

export type Args = { file?: string; weights?: string; demo: boolean }

export function parseArgs(argv: string[]): Args {
  const args: Args = { demo: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!
    if (a === '--demo') args.demo = true
    else if (a === '--weights') {
      const v = argv[++i]
      if (v === undefined) throw new Error('--weights needs a JSON object or a path to a JSON file')
      args.weights = v
    } else if (a.startsWith('--')) throw new Error(`Unknown flag ${a}`)
    else args.file = a
  }
  return args
}

function parseWeights(text: string): WeightOverrides {
  const source = text.trim().startsWith('{') ? text : readFileSync(text, 'utf8')
  return JSON.parse(source) as WeightOverrides
}

/** Parse the JSON input text, run suggest, return the report. `weightsFlag` beats the file. */
export function runReport(json: string, weightsFlag?: string): string {
  const parsed = JSON.parse(json) as Partial<ReportInput> | null
  if (parsed === null || typeof parsed !== 'object' || !parsed.request || !parsed.context) {
    throw new Error('Input JSON must hold { request, context, weights? }')
  }
  const input: ReportInput = {
    request: parsed.request,
    context: parsed.context,
    weights: weightsFlag === undefined ? parsed.weights : parseWeights(weightsFlag),
    names: parsed.names,
  }
  return renderReport(input, suggest(input.request, input.context, input.weights))
}

function main(argv: string[]): void {
  const args = parseArgs(argv)
  if (args.demo) {
    const input = demoInput()
    if (args.weights !== undefined) input.weights = parseWeights(args.weights)
    console.log(renderReport(input, suggest(input.request, input.context, input.weights)))
    return
  }
  if (args.file === undefined) {
    console.error('Usage: suggest-report <input.json> [--weights <json|file>] | --demo')
    process.exitCode = 2
    return
  }
  console.log(runReport(readFileSync(args.file, 'utf8'), args.weights))
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exitCode = 1
  }
}
