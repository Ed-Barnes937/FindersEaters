import { describe, expect, it } from 'vitest'
import { AISLES } from './aisles.ts'

describe('the aisle table', () => {
  it('is the nine aisles of the shopping list spec, in walk order', () => {
    // Written out from docs/spec/shopping-list.md section 9, not derived from the table.
    expect(AISLES.map((a) => a.name)).toEqual([
      'Fruit & veg',
      'Bakery',
      'Meat & fish',
      'Dairy & eggs',
      'Cupboard',
      'Spices & seasonings',
      'Oils, sauces & condiments',
      'Frozen',
      'Other',
    ])
  })
  it('has unique ids', () => {
    expect(new Set(AISLES.map((a) => a.id)).size).toBe(9)
  })
})
