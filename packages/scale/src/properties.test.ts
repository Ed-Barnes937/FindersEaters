import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { roundKitchen } from './rounding.ts'
import { scale, type ScaleRecipe } from './scale.ts'
import { line, type Spec } from './testing.ts'

const kb = { wholeOnly: (id: string) => id === 'egg', seasoning: () => false, packs: () => [] }

const units = [
  undefined,
  { text: 'tbsp', id: 'tbsp' },
  { text: 'g', id: 'g' },
  { text: 'ml', id: 'ml' },
  { text: 'cups', id: 'cup' },
  { text: 'tins', id: 'tin' },
] as const

/** A line "<n> <unit> stuff" with a random amount, optionally a range. */
const lineArb = fc
  .record({
    n: fc.integer({ min: 1, max: 40 }),
    spread: fc.integer({ min: 0, max: 3 }),
    unit: fc.constantFrom(...units),
    egg: fc.boolean(),
  })
  .map(({ n, spread, unit, egg }) => {
    const qty = spread ? `${n}-${n + spread}` : String(n)
    const text = `${qty}${unit ? ` ${unit.text}` : ''} stuff`
    const spec: Spec = { qty, min: n, max: n + spread, unit }
    // The text outside the quantity and unit spans: only what lies between them may survive.
    const outside = unit ? ['', ' ', ' stuff'] : ['', ' stuff']
    return { text, spec, outside, ingredient: egg && !unit ? 'egg' : null }
  })

const recipeArb = fc
  .array(lineArb, { minLength: 1, maxLength: 6 })
  .map((ls): ScaleRecipe & { outside: string[][] } => ({
    servings: 4,
    unitSystem: 'uk',
    text: ls.map((l) => l.text),
    lines: ls.map((l, i) => line(i, l.text, [l.spec])),
    ingredient: (i) => ls[i]!.ingredient,
    outside: ls.map((l) => l.outside),
  }))

const target = fc.integer({ min: 1, max: 40 })

describe('scale (properties)', () => {
  it('at factor 1 returns every original line unchanged', async () => {
    await fc.assert(
      fc.property(recipeArb, (r) => {
        for (const t of [null, 4]) {
          expect(scale(r, t, kb).lines.map((l) => l.text)).toEqual(r.text)
        }
      }),
    )
  })

  it('is deterministic and never throws for a positive target', async () => {
    await fc.assert(
      fc.property(recipeArb, target, (r, t) => {
        expect(scale(r, t, kb)).toEqual(scale(r, t, kb))
      }),
    )
  })

  it('keeps the line text other than the quantity and unit spans', async () => {
    const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    await fc.assert(
      fc.property(recipeArb, target, (r, t) => {
        scale(r, t, kb).lines.forEach((l, i) => {
          // Everything outside the spans is as written; each span became one unspaced word.
          const outside = r.outside[i]!.map(escape).join('\\S+')
          expect(l.text).toMatch(new RegExp(`^${outside}$`))
        })
      }),
    )
  })

  it('scales the amount linearly: scaled max is the written max times the factor (no whole-only lines)', async () => {
    await fc.assert(
      fc.property(recipeArb, target, (r, t) => {
        const out = scale(r, t, kb)
        out.lines.forEach((l, i) => {
          const q = r.lines[i]!.parts[0]!.quantity.value!
          const egg = r.ingredient?.(i, 0) === 'egg'
          if (!egg) expect(l.parts[0]!.amount!.max).toBeCloseTo(q.max * out.factor, 9)
        })
      }),
    )
  })

  it('scaling up then back down returns the original amounts (exact amounts, no whole-only lines)', async () => {
    await fc.assert(
      fc.property(recipeArb, target, (r, t) => {
        const up = scale(r, t, kb)
        // Feed the exact scaled amounts back in as a recipe written for t servings.
        const upRecipe: ScaleRecipe = {
          ...r,
          servings: t,
          lines: r.lines.map((l, i) => ({
            ...l,
            parts: l.parts.map((p) => ({
              ...p,
              quantity: {
                source: 'rule' as const,
                value: {
                  ...p.quantity.value!,
                  min: up.lines[i]!.parts[0]!.amount!.min,
                  max: up.lines[i]!.parts[0]!.amount!.max,
                },
              },
            })),
          })),
        }
        const back = scale(upRecipe, 4, kb)
        back.lines.forEach((l, i) => {
          if (r.ingredient?.(i, 0) === 'egg') return
          const q = r.lines[i]!.parts[0]!.quantity.value!
          expect(l.parts[0]!.amount!.min).toBeCloseTo(q.min, 9)
          expect(l.parts[0]!.amount!.max).toBeCloseTo(q.max, 9)
        })
      }),
    )
  })

  it('is monotonic: a bigger target never shows a smaller use amount', async () => {
    await fc.assert(
      fc.property(recipeArb, target, target, (r, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        const small = scale(r, lo, kb)
        const big = scale(r, hi, kb)
        small.lines.forEach((l, i) => {
          expect(big.lines[i]!.parts[0]!.use!.amount).toBeGreaterThanOrEqual(
            l.parts[0]!.use!.amount,
          )
        })
      }),
    )
  })

  it('whole-only counts are always whole and at least 1', async () => {
    await fc.assert(
      fc.property(recipeArb, target, (r, t) => {
        const out = scale(r, t, kb)
        out.lines.forEach((l, i) => {
          if (r.ingredient?.(i, 0) !== 'egg') return
          const a = l.parts[0]!.amount!
          expect(Number.isInteger(a.min) && Number.isInteger(a.max)).toBe(true)
          expect(a.min).toBeGreaterThanOrEqual(1)
        })
      }),
    )
  })
})

describe('roundKitchen (properties)', () => {
  it('is idempotent, at least ¼ and within ⅙ of the input once above ¼', async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0, max: 100, noNaN: true }), (v) => {
        const r = roundKitchen(v)
        expect(roundKitchen(r)).toBeCloseTo(r, 9)
        expect(r).toBeGreaterThanOrEqual(0.25)
        if (v >= 0.25) expect(Math.abs(r - v)).toBeLessThanOrEqual(1 / 8 + 1e-9)
      }),
    )
  })
})
