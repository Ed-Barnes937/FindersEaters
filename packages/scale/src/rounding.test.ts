import { describe, expect, it } from 'vitest'
import { displayMeasure, factorLabel, formatKitchen, roundKitchen } from './rounding.ts'

describe('kitchen fractions (scaling.md section 4)', () => {
  it.each([
    [1.5, '1½'],
    [0.5, '½'],
    [2 / 3, '⅔'],
    [1 / 3, '⅓'],
    [0.75, '¾'],
    [0.25, '¼'],
    [4.5, '4½'],
    [3, '3'],
    [2.1, '2'],
    [2.9, '3'],
    [1.3, '1⅓'],
  ])('%d shows as %s', (value, text) => {
    expect(formatKitchen(roundKitchen(value))).toBe(text)
  })

  it('never goes below the smallest step', () => {
    expect(roundKitchen(0.01)).toBe(0.25)
    expect(roundKitchen(0.1)).toBe(0.25)
  })

  it('rounds a tie up', () => {
    expect(roundKitchen(0.375 + 0.0416666667)).toBeCloseTo(0.5)
    expect(roundKitchen(2.125)).toBe(2.25)
  })
})

describe('g and ml (scaling.md section 4, v0.1.md 17.1)', () => {
  it.each([
    [2.4, 'g', '2.5', 'g'],
    [2.2, 'g', '2', 'g'],
    [0.1, 'g', '0.5', 'g'],
    [12, 'g', '10', 'g'],
    [13, 'g', '15', 'g'],
    [123, 'g', '120', 'g'],
    [996, 'g', '1', 'kg'],
    [1234, 'g', '1.2', 'kg'],
    [1000, 'g', '1', 'kg'],
    [1000, 'ml', '1', 'l'],
    [450, 'ml', '450', 'ml'],
    [500, 'g', '500', 'g'],
  ])('%d %s shows %s %s', (value, unit, text, shownUnit) => {
    expect(displayMeasure([value], unit)).toEqual({ unit: shownUnit, texts: [text] })
  })

  it('steps kg and l down to g and ml below 1000', () => {
    expect(displayMeasure([500], 'g').unit).toBe('g')
  })

  it('shows a range in the unit the larger end needs', () => {
    expect(displayMeasure([800, 1200], 'g')).toEqual({ unit: 'kg', texts: ['0.8', '1.2'] })
  })

  it('leaves other units to the kitchen fractions', () => {
    expect(displayMeasure([1.5], 'tbsp')).toEqual({ unit: 'tbsp', texts: ['1½'] })
    expect(displayMeasure([0.3], 'oz')).toEqual({ unit: 'oz', texts: ['⅓'] })
  })
})

describe('factor label', () => {
  it.each([
    [2, '×2'],
    [0.5, '×½'],
    [1.5, '×1.5'],
    [0.75, '×¾'],
    [1 / 3, '×⅓'],
    [1.25, '×1.25'],
    [2.3333, '×2.33'],
    [0.6, '×0.6'],
  ])('%d is %s', (factor, label) => {
    expect(factorLabel(factor)).toBe(label)
  })
})
