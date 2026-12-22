// The committed own layer parses and every file is a known one; the full build
// against the pinned sources runs in CI (`kb build`), which needs the network.
import { describe, expect, it } from 'vitest'
import { AISLE_IDS } from './aisles.ts'
import { DIETARY_PROPERTY_NAMES } from './snapshot/snapshot.ts'
import { readFile } from 'node:fs/promises'
import { readOwnLayer } from './own.ts'
import { defaults } from './paths.ts'

describe('the committed own layer', () => {
  it('parses, and carries the two known UK clash expectations', async () => {
    const own = await readOwnLayer(defaults.own)
    expect(own.expectations.map((e) => `${e.name} -> ${e.slug}`)).toEqual(
      expect.arrayContaining(['tomato purée -> tomato-concentrate', 'cornflour -> corn-starch']),
    )
    expect(new Set(own.ingredients.map((i) => i.key)).size).toBe(own.ingredients.length)
  })

  it('uses only the nine aisles, at most once per ingredient', async () => {
    const own = await readOwnLayer(defaults.own)
    expect(own.aisles.filter((a) => !AISLE_IDS.includes(a.aisle))).toEqual([])
    const slugs = own.aisles.map((a) => a.ingredient)
    expect(slugs.filter((s, i) => slugs.indexOf(s) !== i)).toEqual([])
  })

  it('seeds the spec overrides: dried fruit, stocks and breadcrumbs to Cupboard, tofu to Dairy', async () => {
    const own = await readOwnLayer(defaults.own)
    const aisle = (s: string) => own.aisles.find((a) => a.ingredient === s)?.aisle
    expect(aisle('dried-fruit')).toBe('cupboard')
    expect(aisle('broth')).toBe('cupboard')
    expect(aisle('breadcrumbs')).toBe('cupboard')
    expect(aisle('tofu')).toBe('dairy-and-eggs')
    expect(aisle('puff-pastry')).toBe('frozen')
    expect(aisle('fruit')).toBe('fruit-and-veg')
  })

  it('gives each typical pack a noun and at most one pack per noun', async () => {
    const own = await readOwnLayer(defaults.own)
    const tomatoes = own.packs.find((p) => p.ingredient === 'chopped-tomato')
    expect(tomatoes).toMatchObject({ noun: 'tin', amount: 400, unit: 'g' })
    const keys = own.packs.map((p) => `${p.ingredient}/${p.noun}`)
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
  })

  it('suggests the spec always-have items', async () => {
    const own = await readOwnLayer(defaults.own)
    expect(own.alwaysHave).toEqual([
      'salt',
      'black-pepper',
      'olive-oil',
      'vegetable-oil',
      'plain-flour',
    ])
  })

  it('seeds whole_only and seasoning from the scaling spec lists, on branches', async () => {
    const own = await readOwnLayer(defaults.own)
    const flag = (flag: 'whole_only' | 'seasoning') =>
      own.scaling.filter((s) => s[flag] === true).map((s) => s.ingredient)
    // docs/spec/scaling.md section 6, written out here rather than read from the seed.
    expect(flag('whole_only')).toEqual(
      expect.arrayContaining([
        'egg',
        'bay-leaf',
        'cinnamon-stick',
        'star-anise',
        'cardamom-pod',
        'clove',
        'vanilla-pod',
        'stock-cube',
        'chili-pepper',
      ]),
    )
    expect(flag('seasoning')).toEqual(
      expect.arrayContaining([
        'salt',
        'pepper',
        'spice',
        'curry-paste',
        'chili-pepper',
        'fish-sauce',
        'soy-sauce',
        'worcestershire-sauce',
        'monosodium-glutamate',
      ]),
    )
    const slugs = own.scaling.map((s) => s.ingredient)
    expect(slugs.filter((s, i) => slugs.indexOf(s) !== i)).toEqual([])
  })

  it('names only ingredients that exist, in scaling and dietary', async () => {
    const own = await readOwnLayer(defaults.own)
    const known = new Set([
      ...(await readFile(new URL('../slugs.txt', import.meta.url), 'utf8')).split('\n'),
      ...own.ingredients.map((i) => i.slug),
    ])
    const used = [...own.scaling, ...own.dietary].map((x) => x.ingredient)
    expect(used.filter((s) => !known.has(s))).toEqual([])
  })

  it('gives every dietary property a valid tri-state, at most one entry per ingredient', async () => {
    const own = await readOwnLayer(defaults.own)
    const slugs = own.dietary.map((d) => d.ingredient)
    expect(slugs.filter((s, i) => slugs.indexOf(s) !== i)).toEqual([])
    const named = own.dietary.flatMap((d) => Object.keys(d.properties))
    expect(new Set(named)).toEqual(new Set(DIETARY_PROPERTY_NAMES))
  })

  it('seeds brand-variable and mixed items conservatively', async () => {
    const own = await readOwnLayer(defaults.own)
    const props = (slug: string) => own.dietary.find((d) => d.ingredient === slug)?.properties
    // Stock cubes and curry paste vary by brand: every property is explicitly unknown.
    for (const slug of ['stock-cube', 'curry-paste']) {
      expect(Object.values(props(slug)!)).toEqual(Array(7).fill('unknown'))
    }
    expect(props('worcestershire-sauce')).toMatchObject({ contains_fish_shellfish: 'yes' })
    expect(props('soy-sauce')).toMatchObject({ contains_gluten: 'yes' })
  })
})
