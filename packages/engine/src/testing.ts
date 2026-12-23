// Test helpers for the engine's own tests and the golden harness.
import { nameForms, snapshotFromArtifact, type Dietary } from '@finders-eaters/kb/snapshot'
import { defaultConfig } from './config.ts'
import type { ClefClient, ClefRequest } from './clef.ts'
import type { EngineDeps, KbSnapshot } from './run.ts'
import type { SourceDocument, SourceLine } from './source.ts'
import { TokenLabel, wordTokens } from './stages/extract-labels.ts'

/** A Clef that is always down: every Clef-dependent decision stays unknown. */
export const unavailableClef: ClefClient = {
  ask: () => Promise.reject(new Error('Clef unavailable')),
}

export function testDeps(overrides: Partial<EngineDeps> = {}): EngineDeps {
  return { kb: testKb([]), clef: unavailableClef, config: defaultConfig, ...overrides }
}

/** A name as `testKb` takes it: own en-gb (rank 0) unless a rank says otherwise (1 other own, 2 OFF). */
type TestName = string | { name: string; rank: 0 | 1 | 2 }

const nameOf = (n: TestName) => (typeof n === 'string' ? n : n.name)

const NAME_SOURCES = [
  { lang: 'en-gb', source: 'own' },
  { lang: 'en', source: 'own' },
  { lang: 'en', source: 'off' },
] as const

/**
 * An ingredient as `testKb` takes it. `parents` are its "is a" parents and
 * `madeFrom` its "made from" parents (by id); `dietary` its own dietary facts.
 * `measures` gives its canonical measure and conversions (item weights in
 * grams, the default first; a density in g/ml); `packs` its typical packs.
 * Without measures it is mass with none.
 */
export interface TestIngredient {
  id: string
  slug: string
  names: TestName[]
  parents?: string[]
  madeFrom?: string[]
  dietary?: Partial<Dietary>
  /** The main-protein tag value whose branch starts at this ingredient. */
  protein?: string
  measures?: {
    dimension: 'count' | 'volume' | 'mass'
    itemName?: string
    itemWeights?: { name: string; grams: number }[]
    gramsPerMl?: number
  }
  packs?: { noun: string; amount: number; unit: 'g' | 'ml' | 'count' }[]
}

/**
 * A real KB snapshot over a hand-made artifact holding only the given
 * ingredients, their names, "is a" and "made from" parents, dietary facts,
 * measures and packs.
 */
export function testKb(ingredients: TestIngredient[], kbVersion = 'kb-test'): KbSnapshot {
  const parentsOf = new Map(ingredients.map((i) => [i.id, i.parents ?? []]))
  const ancestorsOf = (id: string, seen = new Set<string>()): string[] =>
    (parentsOf.get(id) ?? []).flatMap((p) =>
      seen.has(p) ? [] : (seen.add(p), [p, ...ancestorsOf(p, seen)]),
    )
  const artifact: Parameters<typeof snapshotFromArtifact>[0] = {
    format: 1,
    kbVersion,
    sources: {
      off: {
        repo: 'test/off',
        commit: 'a'.repeat(40),
        path: 'off.txt',
        url: 'https://example.invalid/off',
        sha256: 'b'.repeat(64),
      },
      intake24: {
        repo: 'test/intake24',
        commit: 'c'.repeat(40),
        path: 'foods.xml',
        url: 'https://example.invalid/intake24',
        sha256: 'd'.repeat(64),
      },
      usda: { release: 'test', url: 'https://example.invalid/usda', sha256: 'e'.repeat(64) },
    },
    ingredients: ingredients.map(({ id, slug, names, measures }) => ({
      id,
      slug,
      slugAliases: [],
      offId: null,
      wikidataId: null,
      ciqualId: null,
      displayName: names[0] ? nameOf(names[0]) : slug,
      source: 'own',
      retired: false,
      replacedBy: null,
      canonical: measures
        ? {
            dimension: measures.dimension,
            itemName: measures.itemName ?? null,
            defaultSize: null,
            setBy: 'owner' as const,
          }
        : null,
    })),
    names: ingredients.flatMap(({ id, names }) =>
      names.map((n) => {
        const rank = typeof n === 'string' ? 0 : n.rank
        const name = nameOf(n)
        return {
          ingredient: id,
          name,
          normalised: nameForms(name)[0]!,
          rank,
          ...NAME_SOURCES[rank],
        }
      }),
    ),
    edges: ingredients.flatMap(({ id, parents = [], madeFrom = [] }) => [
      ...parents.map((parent) => ({
        child: id,
        parent,
        kind: 'is_a' as const,
        source: 'own' as const,
      })),
      ...madeFrom.map((parent) => ({
        child: id,
        parent,
        kind: 'made_from' as const,
        source: 'own' as const,
      })),
    ]),
    ancestors: ingredients.flatMap(({ id }) =>
      ancestorsOf(id).map((ancestor) => ({ node: id, ancestor })),
    ),
    properties: ingredients.flatMap(({ id, dietary = {} }) =>
      Object.entries(dietary).map(([property, value]) => ({
        ingredient: id,
        property,
        value,
        source: 'own' as const,
      })),
    ),
    itemWeights: ingredients.flatMap(({ id, measures }) =>
      (measures?.itemWeights ?? []).map((w, i) => ({
        ingredient: id,
        ...w,
        isDefault: i === 0,
        source: 'own' as const,
        quality: 'source' as const,
      })),
    ),
    densities: ingredients.flatMap(({ id, measures }) =>
      measures?.gramsPerMl === undefined
        ? []
        : [
            {
              ingredient: id,
              gramsPerMl: measures.gramsPerMl,
              source: 'own' as const,
              quality: 'source' as const,
            },
          ],
    ),
    packs: ingredients.flatMap(({ id, packs }) =>
      (packs ?? []).map((p) => ({
        ingredient: id,
        ...p,
        source: 'own' as const,
        quality: 'estimate' as const,
      })),
    ),
    aisles: [],
    scalingFlags: [],
    proteinBranches: ingredients.flatMap(({ id, protein }) =>
      protein === undefined ? [] : [{ protein, ingredient: id }],
    ),
    alwaysHaveSuggestions: [],
    expectations: [],
    audit: { candidates: [], madeFromCandidates: [] },
  }
  return snapshotFromArtifact(artifact)
}

export function sourceOf(
  lines: (string | SourceLine)[],
  overrides: Partial<SourceDocument> = {},
): SourceDocument {
  return {
    title: 'Test recipe',
    ingredientLines: lines.map((l) => (typeof l === 'string' ? { text: l } : l)),
    method: [],
    // Known servings, so a test about the lines sees no `servings_unknown` flag.
    yield: 'Serves 4',
    times: {},
    sourceDomain: null,
    ...overrides,
  }
}

type ExtractField = Exclude<TokenLabel, 'filler'>
/** A field's text in the line, null for none, or a list of acceptable answers (as the golden set writes them). */
type FieldText = string | (string | null)[] | null

/** A fake Clef's answer to one Choice: `choice` at probability `p`, the rest shared out. */
export function choiceAnswer(choice: string, options: readonly string[], p = 1) {
  const rest = options.length > 1 ? (1 - p) / (options.length - 1) : 0
  return {
    choice,
    probabilities: Object.fromEntries(options.map((o) => [o, o === choice ? p : rest])),
  }
}

/**
 * A fake Clef's answers to a recipe-level request's tags, at p 1: `none` for
 * each Choice and no for each Noul, except a yes to `meal__dinner` (so the
 * meal-type fallback, answered `dinner`, is not used).
 */
export function tagAnswers(request: ClefRequest): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(request.questions).flatMap(([id, q]): [string, unknown][] => {
      if (q.type === 'noul') return [[id, { noul: id === 'meal__dinner' ? 1 : 0 }]]
      if (id === 'meal_fallback') return [[id, choiceAnswer('dinner', Object.keys(q.criteria))]]
      return id in defaultConfig.taxonomy.dimensions
        ? [[id, choiceAnswer('none', Object.keys(q.criteria))]]
        : []
    }),
  )
}

/** A fake Clef that answers only the recipe-level tag questions; every line request fails. */
export const tagsOnlyClef: ClefClient = {
  ask: (request) =>
    'title' in request.state
      ? Promise.resolve(tagAnswers(request))
      : Promise.reject(new Error('Clef answers tags only')),
}

/**
 * A fake Clef's answers to one line's Extract questions: each word token
 * labelled with the field whose text holds it, filler otherwise, at
 * probability `p`; the span pick names the ingredient's tokens, or `none`.
 * Throws when a field's text is not a run of the line's word tokens.
 */
export function extractAnswers(
  line: string,
  fields: Partial<Record<ExtractField, FieldText>> = {},
  p = 1,
): Record<string, ReturnType<typeof choiceAnswer>> {
  const tokens = [...wordTokens(line)]
  const labels: TokenLabel[] = tokens.map(() => 'filler')
  const norm = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}½¼¾⅓⅔⅛⅜⅝⅞]/gu, '')
  const slice = (a: number, b: number) => line.slice(tokens[a]![1].start, tokens[b]![1].end)
  /** The first run of unlabelled tokens whose text is `text`, punctuation and case aside. */
  const runOf = (text: string): [number, number] | null => {
    for (let a = 0; a < tokens.length; a += 1) {
      for (let b = a; b < tokens.length && labels[b] === 'filler'; b += 1) {
        if (norm(slice(a, b)) === norm(text)) return [a, b]
      }
    }
    return null
  }
  let span = 'none'
  for (const field of ['quantity', 'unit', 'size', 'ingredient', 'prep', 'note'] as const) {
    const options = [fields[field] ?? null].flat()
    const texts = options.filter((o) => o !== null)
    if (texts.length === 0) continue
    const run = texts.map(runOf).find((r) => r !== null)
    if (!run) {
      if (options.includes(null)) continue
      throw new Error(`${field} "${texts.join('" or "')}" is not a run of word tokens in "${line}"`)
    }
    for (let i = run[0]; i <= run[1]; i += 1) labels[i] = field
    if (field === 'ingredient') span = slice(run[0], run[1])
  }
  return {
    ...Object.fromEntries(tokens.map(([id], i) => [id, choiceAnswer(labels[i]!, TokenLabel, p)])),
    ingredient_span: { choice: span, probabilities: { [span]: p } },
  }
}
