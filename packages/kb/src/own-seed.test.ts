// The committed own layer parses and every file is a known one; the full build
// against the pinned sources runs in CI (`kb build`), which needs the network.
import { describe, expect, it } from 'vitest'
import { AISLE_IDS } from './aisles.ts'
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
})
