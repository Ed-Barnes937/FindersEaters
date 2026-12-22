import { describe, expect, it } from 'vitest'
import { nameForms } from './names.ts'

describe('name forms: lowercase, accent-free, singular', () => {
  it.each([
    ['Onions', ['onions', 'onion']],
    ['Tomatoes', ['tomatoes', 'tomato']],
    ['Chillies', ['chillies', 'chilly', 'chilli', 'chillie']],
    ['Cherries', ['cherries', 'cherry', 'cherri', 'cherrie']],
    ['Tomato PURÉE', ['tomato puree']],
    ['Red onions', ['red onions', 'red onion']],
    ['Peaches', ['peaches', 'peach', 'peache']],
    ['Cloves', ['cloves', 'clove']],
    ['Leaves', ['leaves', 'leaf', 'leave']],
    ['Cookies', ['cookies', 'cooky', 'cooki', 'cookie']],
    ['Brioches', ['brioches', 'brioch', 'brioche']],
    ['Pot-pies', ['pot-pies', 'pot-py', 'pot-pi', 'pot-pie']],
    ['Asparagus', ['asparagus']],
    ['Couscous', ['couscous']],
  ])('%s', (input, forms) => {
    expect(nameForms(input)).toEqual(forms)
  })
})
