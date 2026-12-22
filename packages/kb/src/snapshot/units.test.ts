import { describe, expect, it } from 'vitest'
import { convertUnit, unitFact, type Unit, type UnitSystem } from './units.ts'

// Expected values are worked from the definitions of each unit, not from the
// table under test (docs/spec/v0.1.md section 17.1, food-knowledge-base.md
// section 6: 5 ml teaspoon, 15 ml tablespoon, 20 ml Australian tablespoon).
describe('unit facts', () => {
  const cases: [Unit, UnitSystem, 'mass' | 'volume', number][] = [
    ['g', 'uk', 'mass', 1],
    ['kg', 'uk', 'mass', 1000],
    ['oz', 'uk', 'mass', 28.349523125],
    ['oz', 'us', 'mass', 28.349523125],
    ['lb', 'uk', 'mass', 453.59237],
    ['ml', 'uk', 'volume', 1],
    ['l', 'uk', 'volume', 1000],
    ['tsp', 'uk', 'volume', 5],
    ['tsp', 'us', 'volume', 5],
    ['tsp', 'au', 'volume', 5],
    ['tbsp', 'uk', 'volume', 15],
    ['tbsp', 'us', 'volume', 15],
    ['tbsp', 'au', 'volume', 20],
    ['cup', 'uk', 'volume', 250],
    ['cup', 'au', 'volume', 250],
    ['cup', 'us', 'volume', 236.5882365],
    ['fl_oz', 'uk', 'volume', 28.4130625],
    ['fl_oz', 'au', 'volume', 28.4130625],
    ['fl_oz', 'us', 'volume', 29.5735295625],
    ['pint', 'uk', 'volume', 568.26125],
    ['pint', 'au', 'volume', 568.26125],
    ['pint', 'us', 'volume', 473.176473],
  ]
  it.each(cases)('%s in %s is %s, %d of the base unit', (unit, system, dimension, base) => {
    const fact = unitFact(unit, system)
    expect(fact.dimension).toBe(dimension)
    expect(fact.base).toBeCloseTo(base, 6)
  })
})

describe('same-dimension conversion needs no ingredient', () => {
  it('converts between units of one dimension', () => {
    expect(convertUnit(2, 'kg', 'g', 'uk')).toBe(2000)
    expect(convertUnit(1500, 'ml', 'l', 'uk')).toBe(1.5)
    expect(convertUnit(3, 'tsp', 'tbsp', 'uk')).toBe(1)
    expect(convertUnit(1, 'tbsp', 'ml', 'au')).toBe(20)
    expect(convertUnit(1, 'pint', 'cup', 'uk')).toBeCloseTo(2.27304, 4)
    expect(convertUnit(1, 'pint', 'fl_oz', 'us')).toBeCloseTo(16, 6)
    expect(convertUnit(16, 'oz', 'lb', 'us')).toBeCloseTo(1, 6)
  })
  it('refuses across dimensions', () => {
    expect(convertUnit(1, 'cup', 'g', 'uk')).toBeNull()
  })
})
