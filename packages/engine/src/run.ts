import type { KbSnapshot as Kb } from '@finders-eaters/kb/snapshot'
import type { ClefClient, ClefQuestion, ClefRequest } from './clef.ts'
import { engineVersion, type EngineConfig } from './config.ts'
import { asked, type Question } from './flags.ts'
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
  type Line,
  type Part,
  type Quantity,
  type Resolution,
  type Size,
  type TextField,
  type Unit,
  type UnitSystem,
} from './output.ts'
import { indexPins, type LinePins, type Pin } from './pins.ts'
import type { SourceDocument } from './source.ts'
import { kindByRule } from './stages/classify.ts'
import { canonicalOf, type CanonicalKb } from './stages/canonical.ts'
import { deriveDiet, type DietKb } from './stages/diet.ts'
import { measureByRule, type Reading } from './stages/extract.ts'
import {
  quantityFromLabels,
  sizeFromLabels,
  spanQuestion,
  textFromLabels,
  TokenLabel,
  tokenQuestion,
  unitFromLabels,
  wordTokens,
  type FromLabels,
  type LineToken,
} from './stages/extract-labels.ts'
import { wordsByRule, type Words } from './stages/extract-text.ts'
import {
  firstAmbiguousLine,
  systemOfDomain,
  systemOfOption,
  unitSystemOptions,
  type UnitSystemOption,
} from './stages/unit-system.ts'
import { normalise, type Normalised } from './stages/normalise.ts'
import { recipeLevel } from './stages/recipe-level.ts'
import {
  readMealFallback,
  readNoulAnswers,
  readTagAnswers,
  recipeLevelRequest,
  type NoulAnswers,
  type TagAnswers,
} from './stages/recipe-request.ts'
import {
  candidatesFor,
  NONE,
  resolutionOf,
  resolveByRule,
  UNRESOLVED,
  type Candidate,
  type ResolveKb,
} from './stages/resolve.ts'
import { roleByRule, splitPoints } from './stages/segment.ts'
import { decideChoiceTags, decideNoulTags, proteinGate, type ProteinKb } from './stages/tags.ts'
import { unitCannotMeasure, validate } from './stages/validate.ts'

/**
 * The engine's read-only port onto the food knowledge base snapshot
 * (`@finders-eaters/kb/snapshot`): what the stages read from it so far.
 */
export type KbSnapshot = Pick<Kb, 'kbVersion' | 'has'> &
  ResolveKb &
  CanonicalKb &
  DietKb &
  ProteinKb

/** The engine's three ports (docs/spec/engine-pipeline.md section 1). */
export interface EngineDeps {
  /**
   * Null only in tooling run before a KB artifact is built: stage 5 then
   * decides nothing (every resolution is unknown) and the KB version reads `none`.
   */
  kb: KbSnapshot | null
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
  /** A pinned ingredient: it skips stage 5's ladder. */
  ingredient: Settled<Resolution> | null
  /** Quantity and unit as the rules read them, and their size proposal, or null to leave them to Clef. */
  measure: Reading | null
  /** The optional mark as the rules read it, and their ingredient, prep and note proposals, or null. */
  words: Words | null
  /** Stage 5's candidates for Clef to pick from, when the line asks `resolve`. */
  candidates: Candidate[]
  /** Clef question ids this line still needs, in request order. */
  ask: LineQuestion[]
}

/** A line's Clef questions, by their v2 framing ids; `extract` is one question per word token. */
type LineQuestion = 'role' | 'compound' | 'kind' | 'extract' | 'resolve'

/** Clef's token labels for one line, in token order. */
interface TokenAnswers {
  tokens: LineToken[]
  decisions: ModelDecision<TokenLabel>[]
  /** The ingredient span pick: a span of the line, or `none`. */
  span: ModelDecision<string>
}

/** Clef's unit system answer, with its top option's probability for the assumed-UK flag. */
interface SystemAnswer {
  decided: ModelDecision<UnitSystemOption>
  probability: number
}

/** Every Clef answer to one run: per line, and the recipe-level request's unit system and tags. */
interface ClefAnswers {
  lines: LineAnswers[]
  unitSystem?: SystemAnswer
  /** Clef's answer to each single-valued tag dimension's Choice, not yet applied. */
  tags: TagAnswers
  /** Clef's answer to each multi-valued tag dimension's value Nouls, not yet applied. */
  nouls: NoulAnswers
  /** Clef's answer to the meal-type fallback Choice, used only when no meal value passes. */
  mealFallback?: ModelDecision<string>
}

/** Clef's decisions for one line, by question. */
type LineAnswers = Partial<{
  role: ModelDecision<Role>
  compound: ModelDecision<Split>
  kind: ModelDecision<LineKind>
  extract: TokenAnswers
  /** Clef's pick among the line's candidates, by option key. */
  resolve: ModelDecision<string>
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
  // Without a KB there is nothing to check a pinned ingredient against: it applies.
  const pinned = indexPins(input, pins, config.taxonomy, (id) => deps.kb?.has(id) ?? true)
  const drafts = input.ingredientLines.map((line, index) =>
    draftLine(line, index, pinned.lines[index]!, config, deps.kb),
  )
  // The recipe-level request (stage 6's unit system, stage 8's tags) needs only
  // the recipe as written, so it goes with the rest.
  const systemByRule = systemOfDomain(input.sourceDomain, config.rules.unitSystem)
  const ambiguousLine = systemByRule
    ? null
    : firstAmbiguousLine(
        input.ingredientLines.map((l) => l.text),
        config.rules.extract,
      )
  const recipeAsk =
    ambiguousLine === null ? null : { line: ambiguousLine, site: input.sourceDomain }
  const answers = await askClef(
    drafts,
    recipeLevelRequest(input, recipeAsk, config),
    deps.clef,
    config,
  )
  const flags: Question[] = []
  const unitSystem = decideUnitSystem(systemByRule, answers?.unitSystem, config, flags)
  const lines = drafts.map((draft) => {
    const decided = decideLine(draft, answers?.lines[draft.index] ?? {}, unitSystem.value)
    if (answers) flags.push(...decided.flags)
    return decided.line
  })
  // A partial run raises no line flags: the recipe shows "still being read" instead.
  if (answers) flags.push(...validate(lines), ...pinned.orphaned)
  const level = recipeLevel(input, pinned.recipe)
  flags.push(...level.flags)
  // Clef unavailable leaves every unpinned tag unknown (and raises no suggestion).
  const choiceTags = decideChoiceTags(answers?.tags, pinned.recipe.tags, config)
  const noulTags = decideNoulTags(
    answers ?? undefined,
    pinned.recipe.tags,
    config,
    proteinGate(lines, deps.kb),
  )
  flags.push(...choiceTags.flags, ...noulTags.flags)
  return {
    engineVersion: engineVersion(config),
    kbVersion: deps.kb?.kbVersion ?? 'none',
    runStatus: answers ? 'complete' : 'partial',
    lines,
    recipe: {
      title: level.title,
      servings: level.servings,
      totalTime: level.totalTime,
      unitSystem,
      tags: {
        diet: { source: 'derived', value: deriveDiet(lines, deps.kb) },
        ...choiceTags.tags,
        ...noulTags.tags,
      },
    },
    flags: flags.map((question) => asked(question, lines, input)),
  }

  function decideLine(
    draft: Draft,
    clef: LineAnswers,
    system: UnitSystem | null,
  ): { line: Line; flags: Question[] } {
    const lineFlags: Question[] = []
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
    const resolution = kind && measure ? resolve(kind, measure.ingredient) : null
    // Unquantified and not-an-ingredient lines skip stage 7, and so its plausibility check.
    const skipsCanonical = kind?.value === 'unquantified' || kind?.value === 'not_ingredient'
    return {
      line: {
        index: draft.index,
        normalised: draft.normalised.text,
        offsets: draft.normalised.offsets,
        role,
        split,
        parts:
          kind && measure && resolution
            ? [
                partOf(
                  0,
                  kind,
                  measure,
                  resolution,
                  skipsCanonical ? unknownDecision : canonicalFor(measure, resolution),
                ),
              ]
            : [],
      },
      flags: lineFlags,
    }

    /**
     * Stage 5: pin, then rule, then Clef's pick among the candidates. A
     * not-an-ingredient line has no ingredient, so it is never unresolved.
     * Without a span (Clef down) or a KB nothing is decided.
     */
    function resolve(
      kind: Decided<LineKind>,
      ingredient: Decided<TextField | null>,
    ): Part['resolution'] {
      if (draft.ingredient) return draft.ingredient
      if (kind.value === 'not_ingredient') return { source: 'rule', value: null }
      const { kb } = deps
      if (ingredient.source === null || !kb) return unknownDecision
      const span = ingredient.value?.text ?? null
      const byRule = resolveByRule(span, kb)
      if (byRule) return byRule
      // Clef was offered no candidates, yet its span has hits: the candidates come
      // from the line's word tokens and the span is the line's text, punctuation
      // and all ("half & half cream"). Unresolved: unknown beats wrong.
      if (!clef.resolve) return { source: 'rule', value: UNRESOLVED }
      const of = (key: string) => resolutionOf(key, draft.candidates, span, kb)
      const picked: ModelDecision<Resolution> = {
        source: 'model',
        value: of(clef.resolve.answer),
        answer: of(clef.resolve.answer),
        confidence: clef.resolve.confidence,
        alternatives: clef.resolve.alternatives.map((a) => ({
          value: of(a.value),
          probability: a.probability,
        })),
      }
      const mode = config.questions.resolveIngredient
      const flag = reviewFlag(picked, mode, target('ingredient'))
      if (!flag) return picked
      lineFlags.push(flag)
      // Review-first applies no pick: resolution is left unknown, the flag offers
      // it (docs/spec/engine-pipeline.md section 4). Below the gate the line
      // stays unresolved; the flag offers the top candidate.
      return mode.mode === 'review-first' ? unknownDecision : { ...picked, value: UNRESOLVED }
    }

    /**
     * Stage 7 and the stage 9 checks that read its result. A line with a
     * resolved ingredient gets its canonical amount, or an info flag when there
     * is no conversion path (a check flag when the unit cannot measure the
     * ingredient); an unresolved line, or one whose resolution is still open,
     * skips the stage. The amount is flagged when over the limits or zero.
     */
    function canonicalFor(measure: PartMeasure, resolution: Part['resolution']): Part['canonical'] {
      const quantity = measure.quantity.value
      const ingredient = resolution.value?.ingredientId ?? null
      const found =
        ingredient === null || measure.quantity.source === null
          ? null
          : canonicalOf(
              quantity,
              measure.unit.value,
              measure.size.value,
              system,
              ingredient,
              deps.kb,
            )
      if (found?.kind === 'no_conversion') {
        // Stage 9 asks about a unit that cannot measure the ingredient instead of noting it.
        const unit = measure.unit.value
        const mismatch =
          ingredient !== null &&
          deps.kb !== null &&
          unitCannotMeasure(unit, deps.kb.measures(ingredient).dimension)
        lineFlags.push(
          mismatch
            ? {
                target: target('unit'),
                code: 'unit_mismatch',
                severity: 'check',
                answer: unit,
                alternatives: [],
              }
            : {
                target: target('quantity'),
                code: 'no_conversion',
                severity: 'info',
                answer: quantity,
                alternatives: [],
              },
        )
      }
      const value = found?.kind === 'converted' ? found.value : null
      const { maxGrams, maxMillilitres, flagZero } = config.plausibility
      const limit = { g: maxGrams, ml: maxMillilitres, count: Infinity }
      const tooMuch = value && value.max > limit[value.unit]
      const zero = flagZero && quantity !== null && quantity.max === 0
      if (tooMuch || zero) {
        lineFlags.push({
          target: target('quantity'),
          code: 'implausible_amount',
          severity: 'check',
          answer: value ?? quantity,
          alternatives: [],
        })
      }
      return value ? { source: 'derived', value } : unknownDecision
    }

    /**
     * Every Extract field. The rules settle the numbers (quantity, unit) and
     * the optional mark. Size, ingredient, prep and note come from Clef's token
     * labels: where the rules proposed a reading, the labels confirm it, and it
     * is applied under the gate like any Clef decision (flagged when the labels
     * disagree). Without labels (Clef not asked or down) those four are unknown.
     */
    function extractMeasure(draft: Draft, labels: TokenAnswers | undefined): PartMeasure {
      const read = labels && fromLabels(labels)
      // In field order, so the flags are too.
      let quantity: Decided<Quantity | null> = unknownDecision
      let unit: Decided<Unit | null> = unknownDecision
      if (draft.measure) {
        quantity = { source: 'rule', value: draft.measure.quantity }
        unit = { source: 'rule', value: draft.measure.unit }
        if (draft.measure.quantity?.arithmetic) {
          lineFlags.push({
            target: target('quantity'),
            code: 'arithmetic_quantity',
            severity: 'info',
            answer: draft.measure.quantity,
            alternatives: [],
          })
        }
      } else if (read) {
        quantity = read.decide(read.quantity, 'quantity')
        unit = read.decide(read.unit, 'unit')
      }
      if (!read) {
        return {
          quantity,
          unit,
          size: unknownDecision,
          ingredient: unknownDecision,
          prep: unknownDecision,
          note: unknownDecision,
          optional: draft.words ? { source: 'rule', value: draft.words.optional } : unknownDecision,
        }
      }
      const { words } = draft
      const size = draft.measure
        ? read.confirm(draft.measure.size, read.size, 'size')
        : read.decide(read.size, 'size')
      const text = (field: 'ingredient' | 'prep' | 'note') =>
        words ? read.confirm(words[field], read[field], field) : read.decide(read[field], field)
      const ingredient = text('ingredient')
      // The span pick cross-checks the ingredient labels: a disagreement flags.
      const pick = labels.span.answer === 'none' ? null : labels.span.answer
      if (pick !== (read.ingredient.value?.text ?? null)) {
        lineFlags.push({
          target: target('ingredient'),
          code: 'extract_disagreement',
          severity: 'check',
          answer: labels.span.answer,
          alternatives: labels.span.alternatives.filter((a) => a.probability > 0),
        })
      }
      const prep = text('prep')
      const note = text('note')
      const optionalWords = config.rules.extract.optionalWords
      return {
        quantity,
        unit,
        size,
        ingredient,
        prep,
        note,
        // A note matching "optional" sets the mark: the rules', else from Clef's note label.
        optional: words
          ? { source: 'rule', value: words.optional }
          : {
              source: 'derived',
              value: (note.value?.text.toLowerCase().split(/[^\p{L}]+/u) ?? []).some((w) =>
                optionalWords.includes(w),
              ),
            },
      }
    }

    /**
     * Clef's token labels read as each Extract field, gated on the lowest token
     * confidence on the line. `decide` applies a field read from the labels;
     * `confirm` applies the rules' proposal, which the labels must agree with.
     */
    function fromLabels(labels: TokenAnswers) {
      const confidence = Math.min(...labels.decisions.map((d) => d.confidence))
      const values = labels.decisions.map((d) => d.value)
      const { tokens } = labels
      const line = draft.original
      const rules = config.rules.extract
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
      const confirm = <T extends TextField>(
        proposal: T | null,
        read: { value: T | null },
        field: string,
      ): Decided<T | null> => {
        const decided: ModelDecision<T | null> = {
          source: 'model',
          value: proposal,
          answer: read.value,
          confidence,
          alternatives: [],
        }
        // The labels disagree: the rules' reading stays, flagged with Clef's.
        if (!sameWords(proposal, read.value)) {
          lineFlags.push({
            target: target(field),
            code: 'extract_disagreement',
            severity: 'check',
            answer: read.value,
            alternatives: [],
          })
          return decided
        }
        const flag = reviewFlag(decided, config.questions.extract, target(field))
        if (flag) lineFlags.push(flag)
        return decided
      }
      return {
        decide,
        confirm,
        quantity: quantityFromLabels(line, tokens, values, rules),
        unit: unitFromLabels(line, tokens, values, rules),
        size: { value: sizeFromLabels(line, tokens, values, rules) },
        ingredient: { value: textFromLabels(line, tokens, values, 'ingredient') },
        prep: { value: textFromLabels(line, tokens, values, 'prep') },
        note: { value: textFromLabels(line, tokens, values, 'note') },
      }
    }
  }
}

/** Two readings of a field name the same words, case, spaces and punctuation aside ("(240ml)" and "240ml"). */
function sameWords(a: TextField | null, b: TextField | null): boolean {
  const words = (field: TextField | null) =>
    field && field.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  return words(a) === words(b)
}

interface PartWords {
  ingredient: Decided<TextField | null>
  prep: Decided<TextField | null>
  note: Decided<TextField | null>
  optional: Decided<boolean>
}

interface PartMeasure extends PartWords {
  quantity: Decided<Quantity | null>
  unit: Decided<Unit | null>
  size: Decided<Size | null>
}

/**
 * Stage 6's decision: the source-domain table, else Clef's answer for a
 * recipe that needs one. Below the gate, or when Clef says no system applies,
 * UK (the household default) is applied and flagged `unit_system_assumed`
 * with Clef's answers as the alternatives. Unknown when nothing needs it.
 */
function decideUnitSystem(
  byRule: UnitSystem | null,
  answer: SystemAnswer | undefined,
  config: EngineConfig,
  flags: Question[],
): Decided<UnitSystem> {
  if (byRule) return { source: 'rule', value: byRule }
  if (!answer) return unknownDecision
  const { decided, probability } = answer
  const { mode, gate } = config.questions.unitSystem
  const top = systemOfOption[decided.answer]
  // Options that share a system (UK imperial and a metric cup) add up.
  const byValue = new Map<UnitSystem, number>()
  for (const a of decided.alternatives) {
    const value = systemOfOption[a.value]
    if (value && value !== top) byValue.set(value, (byValue.get(value) ?? 0) + a.probability)
  }
  const alternatives = [...byValue].map(([value, probability]) => ({ value, probability }))
  const target = { scope: 'recipe', field: 'unitSystem' } as const
  const model = (value: UnitSystem) => ({
    source: 'model' as const,
    value,
    answer: top ?? value,
    confidence: decided.confidence,
    alternatives,
  })
  if (top && (mode === 'review-first' || decided.confidence >= gate)) {
    const result = model(top)
    const flag = reviewFlag(result, { mode, gate }, target)
    if (flag) flags.push(flag)
    return result
  }
  const assumed = model('uk')
  flags.push({
    target,
    code: 'unit_system_assumed',
    severity: 'check',
    answer: 'uk',
    // UK is the answer here, so it is never offered again as an alternative.
    alternatives: (top && top !== 'uk'
      ? [{ value: top, probability }, ...alternatives]
      : alternatives
    ).filter((a) => a.value !== 'uk'),
  })
  return assumed
}

function draftLine(
  line: SourceDocument['ingredientLines'][number],
  index: number,
  pins: LinePins,
  config: EngineConfig,
  kb: KbSnapshot | null,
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
  // Stage 5 has no rule that needs only the line; its rule reads the decided span (decideLine).
  const ingredient: Settled<Resolution> | null =
    pins.ingredient === undefined
      ? null
      : { source: 'correction', value: { kind: 'exact', ingredientId: pins.ingredient } }
  const measure = measureByRule(line.text, normalised, rules.extract)
  const words = measure && wordsByRule(line.text, normalised, measure, rules.extract)

  const mayBeIngredientLine = role === null || role.value === 'ingredient'
  const ask: LineQuestion[] = []
  if (!role) ask.push('role')
  if (mayBeIngredientLine && !split) ask.push('compound')
  if (mayBeIngredientLine && !kind) ask.push('kind')
  // Clef's token labels decide or confirm the words of every line that may be an ingredient.
  if (mayBeIngredientLine && kind?.value !== 'not_ingredient') ask.push('extract')
  // Stage 5's question joins the same request, so only a line asking Extract asks it.
  const candidates =
    ask.includes('extract') && !ingredient && kb ? resolveCandidates(line.text, words, kb) : []
  if (candidates.length > 0) ask.push('resolve')
  return {
    index,
    original: line.text,
    normalised,
    role,
    split,
    kind,
    ingredient,
    measure,
    words,
    candidates,
    ask,
  }
}

/**
 * Stage 5's candidates, built before Clef is asked. Where the rules read the
 * ingredient span, the decided span is theirs: a span the rule settles needs
 * no candidates. Otherwise Clef labels the span in the same request, so the
 * candidates come from every run of the line's words, which covers any span
 * it can pick.
 */
function resolveCandidates(text: string, words: Words | null, kb: KbSnapshot): Candidate[] {
  if (words) {
    const span = words.ingredient?.text ?? null
    if (span === null || resolveByRule(span, kb)) return []
    return candidatesFor(span, kb)
  }
  const tokens = [...wordTokens(text).values()]
  return tokens.length === 0 ? [] : candidatesFor(tokens.map((t) => t.text).join(' '), kb)
}

/**
 * One Clef request per line that still has questions, and the recipe-level
 * request, all in flight together.
 * Returns each line's decisions, or null when Clef failed or gave an unusable
 * answer: the run is then partial and every Clef-dependent decision unknown.
 */
async function askClef(
  drafts: Draft[],
  recipe: ClefRequest | null,
  clef: ClefClient,
  config: EngineConfig,
): Promise<ClefAnswers | null> {
  const { framing, confidenceFormula } = config
  const options = { role: Role.options, compound: Split.options, kind: LineKind.options }
  const send = async (request: ClefRequest): Promise<Record<string, unknown>> => {
    // A client that throws before returning a promise counts as unavailable too.
    try {
      return await clef.ask(request)
    } catch (error) {
      throw new UnusableAnswer('Clef is unavailable', { cause: error })
    }
  }
  /** The recipe-level request: stage 6's unit system when asked, and the tags. */
  const askRecipe = async (): Promise<Omit<ClefAnswers, 'lines'>> => {
    if (!recipe) return { tags: {}, nouls: {} }
    const raw = await send(recipe)
    const tags = readTagAnswers(raw, config)
    const nouls = readNoulAnswers(raw, config)
    const mealFallback = readMealFallback(raw, config)
    if (!('unit_system' in recipe.questions)) return { tags, nouls, mealFallback }
    const decided = modelDecision(raw.unit_system, unitSystemOptions, confidenceFormula)
    const answer = raw.unit_system as { probabilities: Record<string, number> }
    return {
      tags,
      nouls,
      mealFallback,
      unitSystem: { decided, probability: answer.probabilities[decided.answer] ?? 0 },
    }
  }
  try {
    const [recipeAnswers, lines] = await Promise.all([askRecipe(), askLines()])
    return { lines, ...recipeAnswers }
  } catch (error) {
    // Clef down or an answer the engine cannot use: partial. Anything else is a bug.
    if (error instanceof UnusableAnswer) return null
    throw error
  }

  function askLines(): Promise<LineAnswers[]> {
    return Promise.all(
      drafts.map(async (draft) => {
        if (draft.ask.length === 0) return {}
        const questions: Record<string, ClefQuestion> = {}
        const tokens = wordTokens(draft.original)
        const spanPick = spanQuestion(framing.questions.ingredientSpan, draft.original, [
          ...tokens.values(),
        ])
        for (const id of draft.ask) {
          if (id === 'resolve') continue
          if (id !== 'extract') questions[id] = choiceQuestion(framing.questions[id])
          else {
            for (const [tokenId, token] of tokens) {
              questions[tokenId] = tokenQuestion(framing.questions.token, draft.original, token)
            }
            if (tokens.size > 0) questions.ingredient_span = spanPick.question
          }
        }
        if (draft.ask.includes('resolve')) {
          const template = framing.questions.resolve
          questions.resolve = {
            type: 'choice',
            instructions: template.instructions,
            criteria: {
              ...Object.fromEntries(draft.candidates.map((c) => [c.key, c.name])),
              ...template.criteria,
            },
          }
        }
        // The v2 framing's state is the line as captured (the spike sent the raw line).
        const request: ClefRequest = { state: { line: draft.original }, questions }
        const raw = await send(request)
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
                span: modelDecision(raw.ingredient_span, spanPick.options, confidenceFormula),
              }
              break
            case 'resolve':
              answers.resolve = modelDecision(
                raw[id],
                [...draft.candidates.map((c) => c.key), NONE],
                confidenceFormula,
              )
              break
          }
        }
        return answers
      }),
    )
  }
}

function partOf(
  index: number,
  kind: Part['kind'],
  measure: PartMeasure,
  resolution: Part['resolution'],
  canonical: Part['canonical'],
): Part {
  return { index, kind, ...measure, resolution, canonical }
}
