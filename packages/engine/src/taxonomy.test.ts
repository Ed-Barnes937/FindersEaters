import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { TAXONOMY as QUERY_TAXONOMY } from '@finders-eaters/query'
import { describe, expect, it } from 'vitest'
import { defaultConfig, engineVersion, type EngineConfig } from './index.ts'

// The tag taxonomy is code-owned configuration, versioned as a whole and part of
// the engine version (docs/spec/tag-taxonomy.md, Versioning).

const SPEC = fileURLToPath(new URL('../../../docs/spec/tag-taxonomy.md', import.meta.url))
/** The dimensions Clef is asked about, in the spike's order; diet is derived, not asked. */
const ASKED = ['meal', 'cuisine', 'protein', 'carb', 'method', 'effort', 'equipment']

/**
 * The taxonomy as the spike reads it from the spec (`load_taxonomy_v01` in
 * docs/ideation/research/jev-spike/run_spike.py), line for line: the text Clef
 * is given and the text the golden set is graded against cannot drift apart.
 */
function parseSpec(text: string) {
  type Dim = { cardinality: string; question: string; values: Record<string, unknown> }
  const dims: Record<string, Dim> = {}
  let cur: Dim | null = null
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const heading = /^### .*\(`(\w+)`\): (single|multi)/.exec(line)
    if (heading) {
      cur = dims[heading[1]!] ??= { cardinality: heading[2]!, question: '', values: {} }
      continue
    }
    if (line.startsWith('## ')) cur = null
    if (!cur) continue
    if (line.startsWith('Question:') || line.startsWith('Rule:')) {
      const text = line
        .slice(line.indexOf(':') + 1)
        .trim()
        .replace(/^"([^"]*)"/, '$1')
      cur.question = `${cur.question} ${text}`.trim()
      continue
    }
    const value = /^\| `(\w+)` \| ([^|]+) \| (.+) \|$/.exec(line)
    if (value) {
      cur.values[value[1]!] = { label: value[2]!.trim(), definition: value[3]!.trim() }
    }
  }
  return Object.fromEntries(ASKED.map((d) => [d, dims[d]]))
}

describe('the tag taxonomy in engine configuration', () => {
  it('is the v01 taxonomy the spec defines, as the spike reads it', () => {
    expect(defaultConfig.taxonomy.version).toBe('v01')
    expect(defaultConfig.taxonomy.dimensions).toEqual(parseSpec(readFileSync(SPEC, 'utf8')))
  })

  it("agrees with the query module's copy on dimensions, cardinality, slugs and labels", () => {
    for (const [dim, spec] of Object.entries(defaultConfig.taxonomy.dimensions)) {
      const copy = QUERY_TAXONOMY[dim as keyof typeof QUERY_TAXONOMY]
      expect(copy, dim).toBeDefined()
      expect(copy.cardinality, dim).toBe(spec.cardinality)
      // The spec's table writes "-" as the label of cuisine `none`; the filter sheet says "None".
      const label = (slug: string, text: string) =>
        slug === 'none' && text === '-' ? 'None' : text
      expect(
        copy.values.map((v) => [v.slug, v.label]),
        dim,
      ).toEqual(Object.entries(spec.values).map(([slug, v]) => [slug, label(slug, v.label)]))
    }
  })

  it('is part of the engine version: changing a definition is a new version', () => {
    const changed: EngineConfig = structuredClone(defaultConfig)
    changed.taxonomy.dimensions.cuisine!.values.italian!.definition = 'Pizza.'
    expect(engineVersion(changed)).not.toBe(engineVersion(defaultConfig))
  })
})
