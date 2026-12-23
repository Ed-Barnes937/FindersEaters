import {
  EngineOutput,
  type DecisionSource,
  type Resolution,
  type ResolutionKind,
} from '../output.ts'
import { run, type EngineDeps, type KbSnapshot } from '../run.ts'
import { UnusableAnswer, noulDecision, unknownDecision } from '../ladder.ts'
import { noulId, readTagAnswers, recipeLevelRequest } from '../stages/recipe-request.ts'
import {
  NOUL_DIMENSIONS,
  decideChoiceTags,
  type ChoiceDimension,
  type NoulDimension,
} from '../stages/tags.ts'
import type { SourceDocument } from '../source.ts'
import { systemOfDomain } from '../stages/unit-system.ts'
import { normalise, originalSpan } from '../stages/normalise.ts'
import { engineVersion, type EngineConfig } from '../config.ts'
import {
  linesOf,
  recipesOf,
  type GoldenLine,
  type GoldenRecipe,
  type GoldenSet,
  type GoldenSetName,
} from './golden-set.ts'

/**
 * The golden-set harness: runs the engine over one set's lines and scores each
 * stage's fields against the labels. It reports; it decides nothing. Dev mode
 * (`set: 'dev'`) never hands a held-out line to the engine, so the canary (#66)
 * can reuse it to send only dev requests live.
 */

export interface FieldScore {
  field: string
  n: number
  correct: number
  wrong: number
  /** No rung decided it: Clef was not asked or not available, or the stage is a stub. */
  unknown: number
  /** False for a coverage row: the golden set has no label for it, so nothing is right or wrong. */
  graded: boolean
  /** How the decided (right or wrong) values were decided. */
  bySource: Partial<Record<DecisionSource, number>>
  /**
   * The model's decisions at or above the stage's gate (engine configuration),
   * and how many of them were right: the numbers the pass rule's acc@gate and
   * the canary's re-baseline read.
   */
  atGate: { n: number; correct: number }
  /** `resolve.ingredient` only: how the decided lines resolved. */
  byKind?: Partial<Record<ResolutionKind, number>>
}

export interface Miss {
  id: string
  field: string
  expected: unknown
  got: unknown
  source: DecisionSource
}

export interface GoldenReport {
  set: GoldenSetName
  lines: number
  /** Recipes run for their tags, one recipe-level request each. */
  recipes: number
  engine: {
    version: string
    modelId: string
    answerFingerprint: string | null
    confidenceFormula: string
    framingVersion: string
  }
  runs: { complete: number; partial: number }
  fields: FieldScore[]
  /** Each wrong answer, for dev only: held-out misses are counted, never listed, so nothing is tuned on them. */
  misses: Miss[] | null
}

const FIELDS = [
  'normalise.spans',
  'segment.role',
  'segment.structure',
  'classify.kind',
  'extract.quantity',
  'extract.unit',
  'extract.size',
  'extract.ingredient',
  'extract.prep',
  'extract.note',
  'extract.optional',
  'resolve.ingredient',
  'resolve.unit_system',
  'canonicalise.measure',
  'tag.cuisine',
  'tag.method',
  'tag.effort',
] as const
/** One value of a multi-valued tag dimension, scored on its own Noul: `tag.<dimension>.<value>`. */
type TagValueField = `tag.${NoulDimension}.${string}`
type Field = (typeof FIELDS)[number] | TagValueField
/** Fields with no golden label to grade against. */
const COVERAGE_ONLY: readonly Field[] = ['canonicalise.measure']

/** Which configured Clef question decides each field, for its gate. */
const FIELD_QUESTION: Partial<Record<Field, keyof EngineConfig['questions']>> = {
  'segment.role': 'segmentRole',
  'segment.structure': 'segmentStructure',
  'classify.kind': 'classifyKind',
  'extract.quantity': 'extract',
  'extract.unit': 'extract',
  'extract.size': 'extract',
  'extract.ingredient': 'extract',
  'extract.prep': 'extract',
  'extract.note': 'extract',
  'resolve.ingredient': 'resolveIngredient',
  'resolve.unit_system': 'unitSystem',
}

/** The tag fields, by the single-valued dimension they score. */
const TAG_FIELDS: Record<ChoiceDimension, Field> = {
  cuisine: 'tag.cuisine',
  method: 'tag.method',
  effort: 'tag.effort',
}

interface TagValue {
  dim: NoulDimension
  slug: string
  field: TagValueField
}

/** The per-value tag fields, one for each value the taxonomy gives a multi-valued dimension. */
function tagValuesOf(config: EngineConfig): TagValue[] {
  return NOUL_DIMENSIONS.flatMap((dim) =>
    Object.keys(config.taxonomy.dimensions[dim]?.values ?? {}).map((slug) => ({
      dim,
      slug,
      field: `tag.${dim}.${slug}` as const,
    })),
  )
}

/**
 * The gate a field's model answers are counted at: its question's, its tag
 * dimension's, or its tag value's.
 */
function gateOf(field: Field, config: EngineConfig, values: readonly TagValue[]): number | null {
  const question = FIELD_QUESTION[field]
  if (question) return config.questions[question].gate
  const value = values.find((v) => v.field === field)
  if (value) return config.tagValueGates[value.dim]?.[value.slug] ?? null
  const dim = (Object.keys(TAG_FIELDS) as ChoiceDimension[]).find((d) => TAG_FIELDS[d] === field)
  return dim ? (config.tagModes[dim]?.gate ?? null) : null
}

type Got = { source: DecisionSource | null; value: unknown; confidence?: number }

/**
 * The configuration a golden line runs under. Each golden line runs as a
 * one-line recipe, so it is not tagged: a taxonomy with no dimensions leaves
 * the recipe-level request to the unit system alone, in the spike's own state,
 * and spends no canary requests on tags. Recipe tags are scored on the golden
 * recipes.
 */
export function goldenLineConfig(config: EngineConfig): EngineConfig {
  return { ...config, taxonomy: { ...config.taxonomy, dimensions: {} } }
}

export async function runGolden(
  golden: GoldenSet,
  set: GoldenSetName,
  deps: EngineDeps,
): Promise<GoldenReport> {
  const lines = linesOf(golden, set)
  const tagValues = tagValuesOf(deps.config)
  const scores = new Map<Field, FieldScore>(
    [...FIELDS, ...tagValues.map((v) => v.field)].map((field) => [
      field,
      {
        field,
        n: 0,
        correct: 0,
        wrong: 0,
        unknown: 0,
        graded: !COVERAGE_ONLY.includes(field),
        bySource: {},
        atGate: { n: 0, correct: 0 },
      },
    ]),
  )
  const misses: Miss[] = []
  const runs = { complete: 0, partial: 0 }

  const record = (item: { id: string }, field: Field, got: Got, expected: unknown, ok: boolean) => {
    const score = scores.get(field)!
    score.n += 1
    if (got.source === null) {
      score.unknown += 1
      return
    }
    score.bySource[got.source] = (score.bySource[got.source] ?? 0) + 1
    if (!score.graded) return
    const gate = gateOf(field, deps.config, tagValues)
    if (
      got.source === 'model' &&
      gate !== null &&
      got.confidence !== undefined &&
      got.confidence >= gate
    ) {
      score.atGate.n += 1
      if (ok) score.atGate.correct += 1
    }
    if (ok) {
      score.correct += 1
      return
    }
    score.wrong += 1
    misses.push({ id: item.id, field, expected, got: got.value, source: got.source })
  }

  const lineDeps = { ...deps, config: goldenLineConfig(deps.config) }
  const outputs = await Promise.all(lines.map((item) => run(sourceFor(item), [], lineDeps)))
  lines.forEach((item, i) => {
    const output = EngineOutput.parse(outputs[i])
    runs[output.runStatus] += 1
    const line = output.lines[0]!
    const part = line.parts[0]

    if (item.fields) {
      const lost = Object.values(item.fields).find(
        (span) => span !== null && !survivesNormalise(item.line, line, span),
      )
      record(
        item,
        'normalise.spans',
        { source: 'rule', value: line.normalised },
        lost,
        lost === undefined,
      )
    }

    const role: Got = line.role
    record(item, 'segment.role', role, item.role, role.value === item.role)
    if (item.role !== 'ingredient') return

    if (item.compound) {
      const split: Got = line.split ?? { source: null, value: null }
      record(item, 'segment.structure', split, item.compound, split.value === item.compound)
    }
    const kind: Got = part?.kind ?? { source: null, value: null }
    if (item.kind) record(item, 'classify.kind', kind, item.kind, kind.value === item.kind)

    if (item.fields && item.compound === 'single' && item.kind !== 'not_ingredient') {
      for (const [name, expected] of Object.entries(item.fields)) {
        const decided: Got = part
          ? part[name as keyof typeof item.fields]
          : { source: null, value: null }
        const got: Got = { ...decided, value: spanText(decided.value) }
        record(item, `extract.${name}` as Field, got, expected, spanMatches(got.value, expected))
      }
      // The golden set has no optional label: a labelled note matching "optional" is the mark.
      const optional = [item.fields.note]
        .flat()
        .some((note) => note?.toLowerCase().includes('optional'))
      const got: Got = part?.optional ?? { source: null, value: null }
      record(item, 'extract.optional', got, optional, got.value === optional)
    }
    // Stage 7 runs on quantified lines only; the golden set has no canonical label to grade against.
    if (item.kind === 'quantified' && item.compound === 'single') {
      const got: Got = part?.canonical ?? { source: null, value: null }
      record(item, 'canonicalise.measure', got, null, true)
    }
    // Stage 5 runs on every line with an ingredient (not-an-ingredient lines have none);
    // it is graded where the line has a resolve label, and its kinds counted on all of them.
    if (item.compound === 'single' && item.kind !== 'not_ingredient') {
      const resolution = part?.resolution ?? { source: null, value: null }
      if (item.resolve) {
        const ok = resolvedAsLabelled(resolution.value, item.resolve, deps.kb)
        if (ok !== null) record(item, 'resolve.ingredient', resolution, item.resolve.expected, ok)
      }
      if (resolution.value) {
        const byKind = (scores.get('resolve.ingredient')!.byKind ??= {})
        byKind[resolution.value.kind] = (byKind[resolution.value.kind] ?? 0) + 1
      }
    }
    if (item.unit_system) {
      const got: Got = output.recipe.unitSystem
      // A metric cup is Australian only when the source is (D16).
      const australian =
        item.unit_system === 'metric_cup' &&
        systemOfDomain(sourceFor(item).sourceDomain, deps.config.rules.unitSystem) === 'au'
      const expected = australian ? 'au' : (GOLDEN_SYSTEMS[item.unit_system] ?? item.unit_system)
      record(item, 'resolve.unit_system', got, item.unit_system, got.value === expected)
    }
  })

  // Each recipe is scored on one recipe-level request with the tag questions
  // only, in the spike's state (the golden recipes carry no source site, so
  // `run` would add a unit system question the spike never sent); its lines
  // are not asked again, since the golden lines cover them. A tag is graded on
  // Clef's answer, applied or only suggested, as the spike graded it.
  const recipes = recipesOf(golden, set)
  const answered = await Promise.all(recipes.map((recipe) => recipeAnswers(recipe, deps)))
  recipes.forEach((recipe, i) => {
    const raw = answered[i] ?? null
    const tags = raw && choiceTags(raw, deps.config)
    runs[tags ? 'complete' : 'partial'] += 1
    for (const [dim, field] of Object.entries(TAG_FIELDS) as [ChoiceDimension, Field][]) {
      const decided = tags?.[dim] ?? unknownDecision
      const expected = recipe.expected_v01[dim]
      if (decided.source !== 'model') {
        record(recipe, field, decided, expected, false)
        continue
      }
      const got = { source: decided.source, value: decided.answer, confidence: decided.confidence }
      record(recipe, field, got, expected, [expected].flat().includes(decided.answer))
    }
    // Each value of a multi-valued dimension is graded on Clef's raw Noul answer,
    // before its gate or the protein check; an optional value is right either way.
    for (const { dim, slug, field } of tagValues) {
      const labelled = recipe.expected_v01[dim]
      if (!Array.isArray(labelled)) continue // no label to grade against
      const expected = labelled.includes(slug)
      const decided = raw && noulOf(raw, dim, slug, deps.config)
      if (!decided) {
        record(recipe, field, unknownDecision, expected, false)
        continue
      }
      const optional = recipe.expected_v01.optional?.[dim]?.includes(slug) ?? false
      const got = { source: decided.source, value: decided.answer, confidence: decided.confidence }
      record(recipe, field, got, expected, optional || decided.answer === expected)
    }
  })

  const { config } = deps
  return {
    set,
    lines: lines.length,
    recipes: recipes.length,
    engine: {
      version: engineVersion(config),
      modelId: config.model.id,
      answerFingerprint: config.model.answerFingerprint,
      confidenceFormula: config.confidenceFormula,
      framingVersion: config.framing.version,
    },
    runs,
    fields: [...scores.values()],
    misses: set === 'dev' ? misses : null,
  }
}

/**
 * A resolution against a golden resolve label. The label names the spike's
 * candidate keys, so each expected key is read through its description's
 * best-ranked entries in the KB name index. Right: one of those entries
 * (exact or parent), or unresolved for a `none` label. Null when the label
 * cannot be graded: no KB, or no KB entry under the labelled description.
 */
function resolvedAsLabelled(
  got: Resolution | null,
  label: NonNullable<GoldenLine['resolve']>,
  kb: KbSnapshot | null,
): boolean | null {
  if (!kb) return null
  const expected = [label.expected].flat()
  if (expected.includes('none')) return got?.kind === 'unresolved'
  const entries = expected.flatMap((key) => {
    const hits = kb.lookupName(label.candidates[key] ?? key)
    return hits.filter((hit) => hit.rank === hits[0]!.rank).map((hit) => hit.ingredient)
  })
  if (entries.length === 0) return null
  return got?.ingredientId != null && entries.includes(got.ingredientId)
}

/** The golden set's unit system labels (the spike's options) as the engine's unit systems. */
const GOLDEN_SYSTEMS: Record<string, string> = {
  uk_imperial: 'uk',
  us_customary: 'us',
  metric_cup: 'uk',
}

/** Clef's raw answers to a golden recipe's one recipe-level request, or null when Clef is unavailable. */
async function recipeAnswers(
  recipe: GoldenRecipe,
  deps: EngineDeps,
): Promise<Record<string, unknown> | null> {
  const input: SourceDocument = {
    title: recipe.title,
    ingredientLines: recipe.ingredients.map((text) => ({ text })),
    method: [{ text: recipe.method_summary }],
    yield: null,
    times: {},
    sourceDomain: null,
  }
  const request = recipeLevelRequest(input, null, deps.config)
  if (!request) return null
  try {
    return await deps.clef.ask(request)
  } catch {
    return null // Clef unavailable
  }
}

/** The Choice tags from Clef's answers, or null when they are unusable (the run would be partial). */
function choiceTags(raw: Record<string, unknown>, config: EngineConfig) {
  return usable(() => decideChoiceTags(readTagAnswers(raw, config), new Map(), config).tags)
}

/** Clef's answer to one value's Noul, or null when it is missing or malformed. */
function noulOf(
  raw: Record<string, unknown>,
  dim: NoulDimension,
  slug: string,
  config: EngineConfig,
) {
  return usable(() => noulDecision(raw[noulId(dim, slug)], config.confidenceFormula))
}

function usable<T>(read: () => T): T | null {
  try {
    return read()
  } catch (error) {
    // An answer the engine cannot use; anything else is a bug.
    if (error instanceof UnusableAnswer) return null
    throw error
  }
}

/** Each golden line runs as a one-line source document, as the spike measured lines. */
function sourceFor(item: GoldenLine) {
  return {
    title: item.id,
    ingredientLines: [{ text: item.line }],
    method: [],
    yield: null,
    times: {},
    sourceDomain: item.source.includes('.') ? item.source : null,
  }
}

/**
 * A golden span survives normalise when its normalised form is in the
 * normalised line and maps back through the offset map to original text that
 * normalises to the same thing. A list of spans survives if any one does.
 */
function survivesNormalise(
  original: string,
  line: EngineOutput['lines'][number],
  span: string | (string | null)[],
): boolean {
  const options = [span].flat().filter((option) => option !== null)
  const haystack = line.normalised.toLowerCase()
  return options.some((option) => {
    const needle = normalise(option).text.toLowerCase()
    if (!needle) return false
    for (
      let start = haystack.indexOf(needle);
      start >= 0;
      start = haystack.indexOf(needle, start + 1)
    ) {
      const back = originalSpan(original, line, start, start + needle.length)
      if (normalise(back).text.toLowerCase() === needle) return true
    }
    return false
  })
}

/** The text a field read from the line: a quantity or unit keeps it as `text`. */
function spanText(value: unknown): unknown {
  return value !== null && typeof value === 'object' && 'text' in value ? value.text : value
}

/** Golden span equality, as the spike graded it: case and punctuation ignored. */
function spanMatches(got: unknown, expected: string | (string | null)[] | null): boolean {
  const norm = (s: unknown) =>
    typeof s === 'string' ? s.toLowerCase().replace(/[^\p{L}\p{N}½¼¾⅓⅔⅛⅜⅝⅞]/gu, '') || null : null
  return [expected].flat().some((option) => norm(option) === norm(got))
}

export function formatReport(report: GoldenReport): string {
  const { engine } = report
  const out = [
    `## Golden set: ${report.set} (${report.lines} lines, ${report.recipes} recipes)`,
    '',
    `Engine \`${engine.version}\`, model \`${engine.modelId}\`, answer fingerprint ${
      engine.answerFingerprint ? `\`${engine.answerFingerprint}\`` : 'not baselined'
    }, confidence formula \`${engine.confidenceFormula}\`, framing \`${engine.framingVersion}\`. ` +
      `Runs: ${report.runs.complete} complete, ${report.runs.partial} partial.`,
    '',
    '| Field | n | right | wrong | unknown | accuracy | rule | model | correction | derived |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...report.fields.map((f) => {
      const graded = (value: string | number) => (f.graded ? value : '-')
      const accuracy = f.n ? (f.correct / f.n).toFixed(2) : '-'
      return `| ${f.field} | ${f.n} | ${graded(f.correct)} | ${graded(f.wrong)} | ${f.unknown} | ${graded(
        accuracy,
      )} | ${f.bySource.rule ?? 0} | ${f.bySource.model ?? 0} | ${f.bySource.correction ?? 0} | ${
        f.bySource.derived ?? 0
      } |`
    }),
  ]
  const kinds = report.fields.find((f) => f.field === 'resolve.ingredient')?.byKind
  if (kinds) {
    const count = (kind: ResolutionKind) => kinds[kind] ?? 0
    out.push(
      '',
      `Resolution kinds: ${count('exact')} exact, ${count('parent')} parent, ${count('unresolved')} unresolved.`,
    )
  }
  if (report.misses?.length) {
    out.push(
      '',
      '### Misses',
      '',
      '| Line | Field | Expected | Got | Source |',
      '|---|---|---|---|---|',
    )
    for (const m of report.misses) {
      out.push(
        `| ${m.id} | ${m.field} | ${JSON.stringify(m.expected)} | ${JSON.stringify(m.got)} | ${m.source} |`,
      )
    }
  }
  return `${out.join('\n')}\n`
}
