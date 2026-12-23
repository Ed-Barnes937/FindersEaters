import { unitFact, type Unit as KbUnit, type UnitSystem } from '@finders-eaters/kb/snapshot'
import type { EngineConfig } from '../config.ts'
import { tokenise } from './extract-quantity.ts'
import { unitAt } from './extract-unit.ts'
import { normalise } from './normalise.ts'

/**
 * Stage 6, the recipe's unit system (docs/spec/engine-pipeline.md section 3):
 * from the source-domain table, else Clef for an unknown domain whose recipe
 * uses a unit the systems disagree on. The unit facts come from the knowledge
 * base, so which units are ambiguous is read from them, not listed twice.
 */

const KB_UNITS: readonly KbUnit[] = [
  'g',
  'kg',
  'oz',
  'lb',
  'ml',
  'l',
  'tsp',
  'tbsp',
  'cup',
  'fl_oz',
  'pint',
]
const SYSTEMS: readonly UnitSystem[] = ['uk', 'us', 'au']

/** A unit id the knowledge base has unit facts for (mass and volume units). */
export const isKbUnit = (id: string): id is KbUnit => (KB_UNITS as readonly string[]).includes(id)

/** A unit whose size differs between the UK, US and Australian systems (tbsp, cup, fl oz, pint). */
export function dependsOnSystem(id: string): boolean {
  if (!isKbUnit(id)) return false
  return new Set(SYSTEMS.map((system) => unitFact(id, system).base)).size > 1
}

/**
 * The unit system the source-domain table gives a domain: a country suffix
 * decides first ("bbc.co.uk", "taste.com.au"), then the registrable domain or
 * any parent of the host ("cooking.nytimes.com" is "nytimes.com"). Null for
 * manual entry and unknown domains.
 */
export function systemOfDomain(
  domain: string | null,
  table: EngineConfig['rules']['unitSystem'],
): UnitSystem | null {
  if (!domain) return null
  const host = domain
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split(/[/?#:]/)[0]!
    .replace(/\.$/, '')
  const suffixes = Object.keys(table.countrySuffixes).sort(
    (a, b) => b.split('.').length - a.split('.').length,
  )
  for (const suffix of suffixes) {
    if (host === suffix || host.endsWith(`.${suffix}`)) return table.countrySuffixes[suffix]!
  }
  const labels = host.split('.')
  for (let from = 0; from <= labels.length - 2; from += 1) {
    const system = table.domains[labels.slice(from).join('.')]
    if (system) return system
  }
  return null
}

/** Units the v2 question asks about by name ("the cup or pint measures"), so they tell most. */
const TELLING_UNITS: readonly string[] = ['cup', 'pint']

/**
 * The line to ask about: the first that writes a cup or a pint, else the first
 * that writes any unit the systems disagree on, else null.
 */
export function firstAmbiguousLine(
  lines: string[],
  rules: EngineConfig['rules']['extract'],
): string | null {
  const unitsOf = (line: string) => {
    const tokens = tokenise(normalise(line).text)
    return tokens.flatMap((_, i) => unitAt(tokens, i, rules)?.id ?? [])
  }
  const units = lines.map(unitsOf)
  const first = (test: (id: string) => boolean) => {
    const at = units.findIndex((ids) => ids.some(test))
    return at < 0 ? null : lines[at]!
  }
  return first((id) => TELLING_UNITS.includes(id)) ?? first(dependsOnSystem)
}

/** The v2 unit system options, as the recipe's unit system; `not_applicable` is none. */
export const unitSystemOptions = [
  'us_customary',
  'uk_imperial',
  'metric_cup',
  'not_applicable',
] as const
export type UnitSystemOption = (typeof unitSystemOptions)[number]
/**
 * A metric cup is a 250 ml cup with a 15 ml tablespoon, which is the UK
 * system's unit facts. Only an Australian source (the source-domain table,
 * never Clef's answer) gets the 20 ml tablespoon, so no Clef answer maps to `au`.
 */
export const systemOfOption: Record<UnitSystemOption, UnitSystem | null> = {
  us_customary: 'us',
  uk_imperial: 'uk',
  metric_cup: 'uk',
  not_applicable: null,
}
