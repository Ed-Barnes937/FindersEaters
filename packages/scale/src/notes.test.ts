import { describe, expect, it } from 'vitest'
import { scale, type ScaleKb, type ScaleRecipe } from './scale.ts'
import { line, plain, type Spec } from './testing.ts'

// A knowledge base with the flags and pack sizes on a few ids, as the real one inherits them.
const kb: ScaleKb = {
  wholeOnly: (id) => id === 'egg',
  seasoning: (id) => ['garam-masala', 'salt'].includes(id),
  packs: (id) =>
    id === 'chopped-tomatoes' ? [{ noun: 'tin', amount: 400, unit: 'g', quality: 'source' }] : [],
}

interface L {
  text: string
  specs?: Spec[]
  ingredient?: string
}

function recipe(servings: number | null, lines: L[]): ScaleRecipe {
  return {
    servings,
    unitSystem: 'uk',
    text: lines.map((l) => l.text),
    lines: lines.map((l, i) => (l.specs ? line(i, l.text, l.specs) : plain(i))),
    ingredient: (lineIndex) => lines[lineIndex]?.ingredient ?? null,
  }
}

const notesOf = (r: ReturnType<typeof scale>, i = 0) => r.lines[i]!.parts.flatMap((p) => p.notes)

const tin = (qty: string, min: number, extra: Partial<Spec> = {}): Spec => ({
  qty,
  min,
  unit: { text: 'tin', id: 'tin' },
  ...extra,
})

describe('part pack note (scaling.md section 6)', () => {
  const tomatoes = (text = '1 tin chopped tomatoes'): L => ({
    text,
    specs: [tin('1', 1)],
    ingredient: 'chopped-tomatoes',
  })

  it('says to keep the rest and shows the weight from the KB pack size', () => {
    const r = scale(recipe(4, [tomatoes()]), 2, kb)
    expect(r.lines[0]!.text).toBe('½ tin (200 g) chopped tomatoes')
    expect(notesOf(r)).toEqual([{ kind: 'part_pack', text: 'Part tin - keep the rest' }])
  })

  it('uses the stated pack size inside the line, as the prototype shows', () => {
    const sachet: Spec = {
      qty: '1',
      min: 1,
      unit: { text: 'sachet', id: 'sachet' },
      pack: { qty: '7g', min: 7, unit: 'g' },
    }
    const r = scale(
      recipe(4, [{ text: '1 x 7g sachet fast-action yeast', specs: [sachet] }]),
      6,
      kb,
    )
    expect(r.lines[0]!.text).toBe('1½ x 7g sachets (10 g) fast-action yeast')
    expect(notesOf(r)).toEqual([{ kind: 'part_pack', text: 'Part pack - keep the rest' }])
  })

  it('adds the weight to a pack unit that is a can, naming the unit', () => {
    const can: Spec = { qty: '1', min: 1, unit: { text: 'can', id: 'can' } }
    const r = scale(
      recipe(4, [{ text: '1 can chopped tomatoes', specs: [can], ingredient: 'chopped-tomatoes' }]),
      2,
      kb,
    )
    expect(notesOf(r)[0]?.text).toBe('Part can - keep the rest')
    expect(r.lines[0]!.text).toBe('½ can chopped tomatoes')
  })

  it('shows no weight when the pack size is unknown, and works for an unresolved line', () => {
    const r = scale(recipe(4, [{ text: '1 tin beans', specs: [tin('1', 1)] }]), 2, kb)
    expect(r.lines[0]!.text).toBe('½ tin beans')
    expect(notesOf(r)).toEqual([{ kind: 'part_pack', text: 'Part tin - keep the rest' }])
  })

  it('is absent when the scaled count is whole', () => {
    expect(notesOf(scale(recipe(4, [tomatoes()]), 8, kb))).toEqual([])
    expect(scale(recipe(4, [tomatoes()]), 8, kb).lines[0]!.text).toBe('2 tins chopped tomatoes')
  })

  it('is absent at factor 1 and for a line that is not in a pack unit', () => {
    const r1 = scale(recipe(4, [tomatoes()]), null, kb)
    expect(notesOf(r1)).toEqual([])
    expect(r1.lines[0]!.text).toBe('1 tin chopped tomatoes')
    const onion: L = {
      text: '1 onion',
      specs: [{ qty: '1', min: 1 }],
      ingredient: 'onion',
    }
    expect(notesOf(scale(recipe(4, [onion]), 2, kb))).toEqual([])
  })
})

describe('seasoning note (scaling.md section 6)', () => {
  const masala: L = {
    text: '2 tsp garam masala',
    specs: [{ qty: '2', min: 2, unit: { text: 'tsp', id: 'tsp' } }],
    ingredient: 'garam-masala',
  }
  const note = { kind: 'seasoning', text: 'Strong flavour - start with less and add to taste' }

  it('is added above a factor of 1.5, with the amount scaled linearly', () => {
    const r = scale(recipe(4, [masala]), 8, kb)
    expect(notesOf(r)).toEqual([note])
    expect(r.lines[0]!.text).toBe('4 tsp garam masala')
  })

  it('is absent at exactly 1.5, below it and when scaling down', () => {
    expect(notesOf(scale(recipe(4, [masala]), 6, kb))).toEqual([])
    expect(notesOf(scale(recipe(4, [masala]), 2, kb))).toEqual([])
    expect(notesOf(scale(recipe(100, [masala]), 151, kb))).toEqual([note])
  })

  it('is absent for an ingredient that is not a seasoning or an unresolved line', () => {
    const flour = { ...masala, ingredient: 'flour' }
    expect(notesOf(scale(recipe(4, [flour]), 8, kb))).toEqual([])
    expect(notesOf(scale(recipe(4, [{ ...masala, ingredient: undefined }]), 8, kb))).toEqual([])
  })

  it('is absent when the line has no quantity', () => {
    const r = scale(recipe(4, [{ text: 'salt, to taste', specs: [], ingredient: 'salt' }]), 8, kb)
    expect(notesOf(r)).toEqual([])
  })
})

describe('one note per part', () => {
  it('shows the whole-only note and not the seasoning note', () => {
    const both: ScaleKb = { ...kb, wholeOnly: () => true, seasoning: () => true }
    const half = scale(
      recipe(4, [{ text: '3 cloves', specs: [{ qty: '3', min: 3 }], ingredient: 'clove' }]),
      10,
      both,
    )
    expect(notesOf(half)).toEqual([{ kind: 'whole_only', text: 'Rounded from 7½' }])
  })

  it('shows the part pack note before the seasoning note', () => {
    const both: ScaleKb = { ...kb, seasoning: () => true }
    const r = scale(
      recipe(2, [{ text: '1 tin curry paste', specs: [tin('1', 1)], ingredient: 'paste' }]),
      3,
      both,
    )
    expect(notesOf(r).map((n) => n.kind)).toEqual(['part_pack'])
  })
})

describe('times-and-sizes note (recipe level)', () => {
  const lines = [
    { text: '2 tsp garam masala', specs: [{ qty: '2', min: 2, unit: { text: 'tsp', id: 'tsp' } }] },
  ]

  it('is shown at any factor other than 1, with the factor label', () => {
    expect(scale(recipe(4, lines), 8, kb).note).toEqual({
      kind: 'times_and_sizes',
      text: 'Scaled ×2. Cooking times and tin or pan sizes are as written - check the method.',
    })
    expect(scale(recipe(4, lines), 2, kb).note?.text).toBe(
      'Scaled ×½. Cooking times and tin or pan sizes are as written - check the method.',
    )
    expect(scale(recipe(4, lines), 6, kb).note?.text).toMatch(/^Scaled ×1\.5\. /)
  })

  it('is absent at factor 1, as written and for unknown servings', () => {
    expect(scale(recipe(4, lines), null, kb).note).toBeNull()
    expect(scale(recipe(4, lines), 4, kb).note).toBeNull()
    expect(scale(recipe(null, lines), 8, kb).note).toBeNull()
  })
})
