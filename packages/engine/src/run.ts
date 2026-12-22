import type { ClefClient, ClefQuestion, ClefRequest } from './clef.ts'
import { engineVersion, type EngineConfig } from './config.ts'
import {
  choiceQuestion,
  modelDecision,
  reviewFlag,
  unknownDecision,
  UnusableAnswer,
  type Decided,
  type ModelDecision,
  type Settled,
} from './ladder.ts'
import {
  LineKind,
  Role,
  Split,
  type EngineOutput,
  type Flag,
  type Line,
  type Part,
  type Quantity,
  type Unit,
} from './output.ts'
import { indexPins, type LinePins, type Pin } from './pins.ts'
import type { SourceDocument } from './source.ts'
import { kindByRule } from './stages/classify.ts'
import { measureByRule, type Extracted } from './stages/extract.ts'
import {
  quantityFromLabels,
  TokenLabel,
  tokenQuestion,
  unitFromLabels,
  wordTokens,
  type FromLabels,
  type LineToken,
} from './stages/extract-labels.ts'
import { normalise, type Normalised } from './stages/normalise.ts'
import { roleByRule, splitPoints } from './stages/segment.ts'

/** A read-only snapshot of the food knowledge base. Lookups arrive with #38. */
export interface KbSnapshot {
  version: string
}

/** The engine's three ports (docs/spec/engine-pipeline.md section 1). */
export interface EngineDeps {
  kb: KbSnapshot
  clef: ClefClient
  config: EngineConfig
}

/** What the pin and rule rungs settled for one line, before Clef. */
interface Draft {
  index: number
  original: string
  normalised: Normalised
  role: Settled<Role> | null
  split: Settled<Split> | null
  kind: Settled<LineKind> | null
  /** Quantity and unit as the rules read them, or null to leave them to Clef. */
  measure: Extracted | null
  /** Clef question ids this line still needs, in request order. */
  ask: LineQuestion[]
}

/** A line's Clef questions, by their v2 framing ids; `extract` is one question per word token. */
type LineQuestion = 'role' | 'compound' | 'kind' | 'extract'

/** Clef's token labels for one line, in token order. */
interface TokenAnswers {
  tokens: LineToken[]
  decisions: ModelDecision<TokenLabel>[]
}

/** Clef's decisions for one line, by question. */
type LineAnswers = Partial<{
  role: ModelDecision<Role>
  compound: ModelDecision<Split>
  kind: ModelDecision<LineKind>
  extract: TokenAnswers
}>

/**
 * The engine: original text in, engine output out. Pure apart from the Clef
 * port it is handed; it does no I/O of its own.
 */
export async function run(
  input: SourceDocument,
  pins: Pin[],
  deps: EngineDeps,
): Promise<EngineOutput> {
  const { config } = deps
  const pinned = indexPins(input, pins)
  const drafts = input.ingredientLines.map((line, index) =>
    draftLine(line, index, pinned.lines[index]!, config),
  )
  const answers = await askClef(drafts, deps.clef, config)
  const flags: Flag[] = []
  const lines = drafts.map((draft) => {
    const decided = decideLine(draft, answers?.[draft.index] ?? {})
    if (answers) flags.push(...decided.flags)
    return decided.line
  })
  // A partial run raises no line flags: the recipe shows "still being read" instead.
  if (answers) flags.push(...pinned.orphaned)
  return {
    engineVersion: engineVersion(config),
    kbVersion: deps.kb.version,
    runStatus: answers ? 'complete' : 'partial',
    lines,
    recipe: {
      title: unknownDecision,
      yield: unknownDecision,
      totalTime: unknownDecision,
      unitSystem: unknownDecision,
      tags: unknownDecision,
    },
    flags,
  }

  function decideLine(draft: Draft, clef: LineAnswers): { line: Line; flags: Flag[] } {
    const lineFlags: Flag[] = []
    const target = (field: string) =>
      ({ scope: 'line', lineIndex: draft.index, partIndex: 0, field }) as const
    const fromClef = <T>(
      decided: ModelDecision<T> | undefined,
      mode: keyof EngineConfig['questions'],
      field: string,
    ): Decided<T> => {
      if (!decided) return unknownDecision
      const flag = reviewFlag(decided, config.questions[mode], target(field))
      if (flag) lineFlags.push(flag)
      return decided
    }

    const role = draft.role ?? fromClef(clef.role, 'segmentRole', 'role')
    const isIngredientLine = role.value === null || role.value === 'ingredient'
    const split = isIngredientLine
      ? (draft.split ?? fromClef(clef.compound, 'segmentStructure', 'split'))
      : null
    const kind = isIngredientLine
      ? (draft.kind ?? fromClef(clef.kind, 'classifyKind', 'kind'))
      : null
    const measure = kind ? extractMeasure(draft, clef.extract) : null
    return {
      line: {
        index: draft.index,
        normalised: draft.normalised.text,
        offsets: draft.normalised.offsets,
        role,
        split,
        parts: kind && measure ? [partOf(0, kind, measure)] : [],
      },
      flags: lineFlags,
    }

    /** Quantity and unit: the rules' reading, else Clef's token labels, else unknown. */
    function extractMeasure(draft: Draft, labels: TokenAnswers | undefined): PartMeasure {
      if (draft.measure) {
        const { quantity, unit } = draft.measure
        if (quantity?.arithmetic) {
          lineFlags.push({
            target: target('quantity'),
            code: 'arithmetic_quantity',
            severity: 'info',
            answer: quantity,
            alternatives: [],
          })
        }
        return {
          quantity: { source: 'rule', value: quantity },
          unit: { source: 'rule', value: unit },
        }
      }
      if (!labels) return { quantity: unknownDecision, unit: unknownDecision }
      // Extract gates on the lowest token confidence on the line.
      const confidence = Math.min(...labels.decisions.map((d) => d.confidence))
      const values = labels.decisions.map((d) => d.value)
      const { rules } = config
      const decide = <T>(read: FromLabels<T>, field: string): Decided<T | null> => {
        const value = 'failed' in read ? null : read.value
        const decided: ModelDecision<T | null> = {
          source: 'model',
          value,
          answer: value,
          confidence,
          alternatives: [],
        }
        if ('failed' in read) {
          // A failed label check: the label is kept as the flag's answer, the value unknown.
          lineFlags.push({
            target: target(field),
            code: 'extract_disagreement',
            severity: 'check',
            answer: read.failed,
            alternatives: [],
          })
          return decided
        }
        const flag = reviewFlag(decided, config.questions.extract, target(field))
        if (flag) lineFlags.push(flag)
        return decided
      }
      return {
        quantity: decide(
          quantityFromLabels(draft.original, labels.tokens, values, rules.extract),
          'quantity',
        ),
        unit: decide(unitFromLabels(draft.original, labels.tokens, values, rules.extract), 'unit'),
      }
    }
  }
}

interface PartMeasure {
  quantity: Decided<Quantity | null>
  unit: Decided<Unit | null>
}

function draftLine(
  line: SourceDocument['ingredientLines'][number],
  index: number,
  pins: LinePins,
  config: EngineConfig,
): Draft {
  const { rules } = config
  const normalised = normalise(line.text)
  // Pin, then rule: a rung runs only if the one above left the value open.
  const settle = <T>(pin: T | undefined, rule: () => T | null): Settled<T> | null => {
    if (pin !== undefined) return { source: 'correction', value: pin }
    const value = rule()
    return value === null ? null : { source: 'rule', value }
  }

  const role = settle(pins.role, () => roleByRule(line, normalised.text, rules.segment))
  const split = settle<Split>(pins.split, () =>
    splitPoints(normalised.text, rules.segment).length === 0 ? 'single' : null,
  )
  const kind = settle(pins.kind.get(0), () => kindByRule(normalised.text, rules.classify))
  const measure = measureByRule(line.text, normalised, rules.extract)

  const mayBeIngredientLine = role === null || role.value === 'ingredient'
  const ask: LineQuestion[] = []
  if (!role) ask.push('role')
  if (mayBeIngredientLine && !split) ask.push('compound')
  if (mayBeIngredientLine && !kind) ask.push('kind')
  if (mayBeIngredientLine && kind?.value !== 'not_ingredient' && !measure) ask.push('extract')
  return { index, original: line.text, normalised, role, split, kind, measure, ask }
}

/**
 * One Clef request per line that still has questions, all in flight together.
 * Returns each line's decisions, or null when Clef failed or gave an unusable
 * answer: the run is then partial and every Clef-dependent decision unknown.
 */
async function askClef(
  drafts: Draft[],
  clef: ClefClient,
  config: EngineConfig,
): Promise<LineAnswers[] | null> {
  const { framing, confidenceFormula } = config
  const options = { role: Role.options, compound: Split.options, kind: LineKind.options }
  try {
    return await Promise.all(
      drafts.map(async (draft) => {
        if (draft.ask.length === 0) return {}
        const questions: Record<string, ClefQuestion> = {}
        const tokens = wordTokens(draft.original)
        for (const id of draft.ask) {
          if (id !== 'extract') questions[id] = choiceQuestion(framing.questions[id])
          else {
            for (const [tokenId, token] of tokens) {
              questions[tokenId] = tokenQuestion(framing.questions.token, draft.original, token)
            }
          }
        }
        // The v2 framing's state is the line as captured (the spike sent the raw line).
        const request: ClefRequest = { state: { line: draft.original }, questions }
        // A client that throws before returning a promise counts as unavailable too.
        let raw: Record<string, unknown>
        try {
          raw = await clef.ask(request)
        } catch (error) {
          throw new UnusableAnswer('Clef is unavailable', { cause: error })
        }
        const answers: LineAnswers = {}
        for (const id of draft.ask) {
          // Each id is typed by its own options; the switch keeps that link.
          switch (id) {
            case 'role':
              answers.role = modelDecision(raw[id], options.role, confidenceFormula)
              break
            case 'compound':
              answers.compound = modelDecision(raw[id], options.compound, confidenceFormula)
              break
            case 'kind':
              answers.kind = modelDecision(raw[id], options.kind, confidenceFormula)
              break
            case 'extract':
              // A line with no word token has nothing to label.
              if (tokens.size === 0) break
              answers.extract = {
                tokens: [...tokens.values()],
                decisions: [...tokens.keys()].map((tokenId) =>
                  modelDecision(raw[tokenId], TokenLabel, confidenceFormula),
                ),
              }
              break
          }
        }
        return answers
      }),
    )
  } catch (error) {
    // Clef down or an answer the engine cannot use: partial. Anything else is a bug.
    if (error instanceof UnusableAnswer) return null
    throw error
  }
}

/** A part with the stages after extract's quantity and unit still stubs: every later field unknown. */
function partOf(index: number, kind: Part['kind'], measure: PartMeasure): Part {
  return {
    index,
    kind,
    quantity: measure.quantity,
    unit: measure.unit,
    size: unknownDecision,
    ingredient: unknownDecision,
    prep: unknownDecision,
    note: unknownDecision,
    optional: unknownDecision,
    resolution: unknownDecision,
    canonical: unknownDecision,
  }
}
