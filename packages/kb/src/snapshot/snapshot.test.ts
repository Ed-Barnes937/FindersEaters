import { describe, expect, it } from 'vitest'
import { buildArtifact } from '../build.ts'
import { encodeArtifact } from '../artifact.ts'
import { fixtureInputs, ownFiles } from '../testing/fixtures.ts'
import { snapshotFromArtifact, snapshotFromBytes } from './snapshot.ts'

const own = {
  ...ownFiles,
  'ingredients.yaml': `${ownFiles['ingredients.yaml']}
- key: chilli-flakes
  slug: chilli-flakes
  name: Chilli flakes
  parents: [vegetable]
- key: lentils
  slug: lentils
  name: Lentils
- key: brussels-sprouts
  slug: brussels-sprouts
  name: Brussels sprouts
`,
  'scaling.yaml': `
- ingredient: onion
  whole_only: true
- ingredient: onion-powder
  whole_only: false
  seasoning: true
- ingredient: chicken
  seasoning: true
- ingredient: chicken-breast
  seasoning: false
`,
  'dietary.yaml': `${ownFiles['dietary.yaml']}
- ingredient: chicken-stock
  properties:
    contains_gluten: 'no'
`,
}
const artifact = buildArtifact(fixtureInputs(own))
const kb = snapshotFromArtifact(artifact)
const id = (slug: string) => kb.bySlug(slug)!.id

describe('loading', () => {
  it('loads from the artifact bytes with no database', () => {
    const fromBytes = snapshotFromBytes(encodeArtifact(artifact))
    expect(fromBytes.kbVersion).toBe(artifact.kbVersion)
    expect(fromBytes.bySlug('onion')?.displayName).toBe('Onion')
  })
})

describe('name index', () => {
  const slugs = (text: string) => kb.lookupName(text).map((c) => kb.ingredient(c.ingredient).slug)

  it('resolves plurals, case and accents', () => {
    expect(slugs('Onions')).toEqual(['onion'])
    expect(slugs('RED ONIONS')).toEqual(['red-onion'])
    expect(slugs('Tomato   purée')).toContain('tomato-concentrate')
  })
  it('ranks own-layer en-gb names ahead of OFF names for the same text', () => {
    // OFF calls tomato puree "tomato puree" on its own entry; the own layer claims it for the UK.
    const found = kb.lookupName('tomato puree')
    expect(kb.ingredient(found[0]!.ingredient).slug).toBe('tomato-concentrate')
    expect(found[0]).toMatchObject({ source: 'own', lang: 'en-gb' })
    expect(found.map((c) => kb.ingredient(c.ingredient).slug)).toContain('tomato-puree')
  })
  it('resolves synonyms (own-layer names other than the display name)', () => {
    expect(slugs('yellow onions')).toEqual(['onion'])
    expect(slugs('tomato paste')).toContain('tomato-concentrate')
    expect(slugs('bulb onion')).toEqual(['onion'])
  })
  it('prefers the exact form to a singularised one', () => {
    expect(kb.lookupName('onion powder')[0]!.form).toBe('exact')
    expect(kb.lookupName('yellow onions')[0]!.form).toBe('singular')
  })
  it('finds a plural stored name from its singular query, after exact matches', () => {
    expect(slugs('lentil')).toEqual(['lentils'])
    expect(kb.lookupName('lentil')[0]!.form).toBe('singular')
    expect(slugs('brussels sprout')).toEqual(['brussels-sprouts'])
    expect(slugs('lentils')).toEqual(['lentils'])
    expect(kb.lookupName('lentils')[0]!.form).toBe('exact')
  })
  it('finds nothing for unknown text', () => {
    expect(kb.lookupName('unobtainium')).toEqual([])
    expect(kb.lookupName('   ')).toEqual([])
  })
  it('follows replaced_by from a retired ingredient to the live one', () => {
    const a = structuredClone(artifact)
    const old = a.ingredients.find((i) => i.slug === 'onion')!
    const target = a.ingredients.find((i) => i.slug === 'red-onion')!
    old.retired = true
    old.replacedBy = target.id
    expect(snapshotFromArtifact(a).live(old.id).slug).toBe('red-onion')
  })
  it('knows the ids it holds, retired ones included', () => {
    const a = structuredClone(artifact)
    const old = a.ingredients.find((i) => i.slug === 'onion')!
    old.retired = true
    const snapshot = snapshotFromArtifact(a)
    expect(snapshot.has(old.id)).toBe(true)
    expect(snapshot.has('00000000-0000-4000-8000-000000000999')).toBe(false)
  })
  it('looks up slugs and old slug aliases', () => {
    const a = structuredClone(artifact)
    a.ingredients.find((i) => i.slug === 'onion')!.slugAliases.push('bulb')
    expect(snapshotFromArtifact(a).bySlug('bulb')?.slug).toBe('onion')
    expect(kb.bySlug('nope')).toBeUndefined()
  })
})

describe('ancestors', () => {
  it('follows only "is a" edges, nearest first, self first', () => {
    const slugsOf = kb.ancestors(id('red-onion')).map((a) => kb.ingredient(a).slug)
    expect(slugsOf).toEqual(['red-onion', 'onion', 'vegetable'])
  })
  it('does not follow made-from edges', () => {
    const slugsOf = kb.ancestors(id('chicken-stock')).map((a) => kb.ingredient(a).slug)
    expect(slugsOf).not.toContain('chicken')
  })
  it('answers is-a questions', () => {
    expect(kb.isA(id('cheddar'), id('cheese'))).toBe(true)
    expect(kb.isA(id('cheese'), id('cheddar'))).toBe(false)
  })
  it('agrees with ancestors() for every pair of ingredients', () => {
    const ids = artifact.ingredients.map((i) => i.id)
    for (const a of ids) {
      const chain = new Set(kb.ancestors(a))
      for (const b of ids) expect(kb.isA(a, b), `${a} isA ${b}`).toBe(chain.has(b))
    }
  })
})

describe('protein branches', () => {
  it('gives the branch nodes of a protein, and none for a protein the KB has no branch for', () => {
    expect(kb.proteinBranches('chicken')).toEqual([id('chicken')])
    expect(kb.proteinBranches('beef')).toEqual([])
  })
})

describe('measures, packs and aisles', () => {
  it('gives the canonical measure, item weights and density', () => {
    const onion = kb.measures(id('onion'))
    expect(onion).toMatchObject({ dimension: 'count', itemName: 'onion' })
    expect(onion.itemWeights.find((w) => w.isDefault)).toMatchObject({ grams: 150 })
    expect(kb.measures(id('chicken-breast')).density).toMatchObject({ gramsPerMl: 1.05 })
  })
  it('defaults to mass with no conversions when the ingredient has no data', () => {
    expect(kb.measures(id('bicarbonate-of-soda'))).toEqual({
      dimension: 'mass',
      itemName: null,
      defaultSize: null,
      setBy: null,
      itemWeights: [],
      density: undefined,
    })
  })
  it('gives the typical pack', () => {
    expect(kb.packs(id('tomato-concentrate'))).toMatchObject([
      { noun: 'tube', amount: 200, unit: 'g' },
    ])
  })
  it('inherits an aisle from the nearest ancestor with one, own value winning', () => {
    expect(kb.aisle(id('red-onion'))).toBe('fruit-and-veg')
    expect(kb.aisle(id('chicken-stock'))).toBe('cupboard')
    expect(kb.aisle(id('cheddar'))).toBe('dairy-and-eggs')
  })
})

describe('scaling properties', () => {
  it('inherits whole_only down "is a", the nearer explicit value winning', () => {
    expect(kb.wholeOnly(id('onion'))).toBe(true)
    expect(kb.wholeOnly(id('red-onion'))).toBe(true)
    expect(kb.wholeOnly(id('onion-powder'))).toBe(false)
  })
  it('inherits seasoning the same way, and an explicit false beats an ancestor', () => {
    expect(kb.seasoning(id('chicken'))).toBe(true)
    expect(kb.seasoning(id('chicken-breast'))).toBe(false)
    expect(kb.seasoning(id('onion-powder'))).toBe(true)
  })
  it('reads missing as false', () => {
    expect(kb.wholeOnly(id('cheddar'))).toBe(false)
    expect(kb.seasoning(id('cheddar'))).toBe(false)
    expect(kb.seasoning(id('red-onion'))).toBe(false)
  })
})

describe('dietary properties', () => {
  it('uses the nearest explicit value', () => {
    expect(kb.dietary(id('chicken')).contains_meat_poultry).toBe('yes')
    expect(kb.dietary(id('onion')).contains_meat_poultry).toBe('no')
  })
  it('inherits down "is a" and "made from" edges', () => {
    expect(kb.dietary(id('chicken-breast')).contains_meat_poultry).toBe('yes')
    expect(kb.dietary(id('chicken-stock')).contains_meat_poultry).toBe('yes')
    expect(kb.dietary(id('red-onion')).contains_gluten).toBe('no')
  })
  it('lets a nearer explicit value beat an inherited yes', () => {
    expect(kb.dietary(id('chicken-stock')).contains_gluten).toBe('no')
  })
  it('lets a yes up any chain beat a no up another', () => {
    // chicken-stock is made from chicken (yes) and is_a of chicken as well; onion powder
    // is made from onion (no) so it stays no.
    expect(kb.dietary(id('onion-powder')).contains_meat_poultry).toBe('no')
    const a = structuredClone(artifact)
    const stock = a.ingredients.find((i) => i.slug === 'onion-powder')!
    a.edges.push({
      child: stock.id,
      parent: a.ingredients.find((i) => i.slug === 'chicken')!.id,
      kind: 'made_from',
      source: 'own',
    })
    expect(snapshotFromArtifact(a).dietary(stock.id).contains_meat_poultry).toBe('yes')
  })
  it('is unknown with nothing to inherit', () => {
    expect(kb.dietary(id('bicarbonate-of-soda')).contains_milk).toBe('unknown')
    expect(Object.keys(kb.dietary(id('onion'))).sort()).toEqual([
      'contains_egg',
      'contains_fish_shellfish',
      'contains_gluten',
      'contains_meat_poultry',
      'contains_milk',
      'contains_other_animal_product',
      'contains_tree_nuts_or_peanuts',
    ])
  })
})
