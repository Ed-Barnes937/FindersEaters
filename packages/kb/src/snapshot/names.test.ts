import { describe, expect, it } from 'vitest'
import { nameForms } from './names.ts'

describe('name forms: lowercase, accent-free, singular', () => {
  it.each([
    ['Onions', ['onions', 'onion']],
    ['Tomatoes', ['tomatoes', 'tomato']],
    ['Chillies', ['chillies', 'chilly', 'chilli']],
    ['Cherries', ['cherries', 'cherry', 'cherri']],
    ['Tomato PURÉE', ['tomato puree']],
    ['Red onions', ['red onions', 'red onion']],
    ['Peaches', ['peaches', 'peach']],
    ['Cloves', ['cloves', 'clove']],
    ['Leaves', ['leaves', 'leaf', 'leave']],
    ['Asparagus', ['asparagus']],
    ['Couscous', ['couscous']],
  ])('%s', (input, forms) => {
    expect(nameForms(input)).toEqual(forms)
  })
})
