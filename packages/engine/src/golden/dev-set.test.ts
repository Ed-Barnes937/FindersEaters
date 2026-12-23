import { describe, expect, it } from 'vitest'
import { run } from '../run.ts'
import { defaultConfig } from '../config.ts'
import { sourceOf, testDeps, testKb } from '../testing.ts'
import { goldenClef } from './golden-clef.ts'
import { goldenLineConfig, linesOf, loadGolden, recipesOf, runGolden } from './index.ts'

// Golden lines run as one-line recipes, untagged, as the harness runs them.
const config = goldenLineConfig(defaultConfig)

const EXTRACT_FIELDS = [
  'extract.quantity',
  'extract.unit',
  'extract.size',
  'extract.ingredient',
  'extract.prep',
  'extract.note',
  'extract.optional',
]

// The dev set only: held-out lines are reported by the manual golden-heldout workflow, never asserted on here.
describe('the rule stages on the dev golden set', () => {
  it('normalise keeps every golden span, and no rule decides a role, structure, kind, extract number or unit system wrong', async () => {
    const report = await runGolden(loadGolden(), 'dev', testDeps())

    const spans = report.fields.find((f) => f.field === 'normalise.spans')
    expect(spans?.n).toBeGreaterThan(0)
    expect(spans?.correct).toBe(spans?.n)

    const ruleMisses = report.misses?.filter((m) => m.source === 'rule')
    expect(ruleMisses).toEqual([])
    for (const field of [
      'segment.role',
      'segment.structure',
      'classify.kind',
      'extract.quantity',
      'extract.unit',
      'extract.optional',
      'resolve.unit_system',
    ]) {
      expect(report.fields.find((f) => f.field === field)?.bySource.rule, field).toBeGreaterThan(0)
    }
  })

  // Every rule reading Clef's labels do not confirm keeps the rules' value, so a
  // wrong rule reading would show here as a wrong field (flagged, not silent).
  it('gets every Extract field right on every dev line when Clef answers as the labels say', async () => {
    const golden = loadGolden()
    const deps = testDeps({ clef: goldenClef(linesOf(golden, 'dev'), recipesOf(golden, 'dev')) })
    const report = await runGolden(golden, 'dev', deps)

    expect(report.runs.partial).toBe(0)
    expect(report.misses).toEqual([])
    // The dev recipes' one recipe-level request each, answered as the tag labels say.
    for (const field of ['tag.cuisine', 'tag.method', 'tag.effort']) {
      expect(
        report.fields.find((f) => f.field === field),
        field,
      ).toMatchObject({ n: 3, correct: 3 })
    }
    for (const field of EXTRACT_FIELDS) {
      const score = report.fields.find((f) => f.field === field)
      expect(score?.n, field).toBeGreaterThan(0)
      expect(score?.correct, field).toBe(score?.n)
    }
  })

  // #131's acceptance, kept by the Clef rung: the rule leaves partial-span hits
  // and ambiguous names open, and Clef's pick (or none) settles every one.
  it('leaves no span-bearing ingredient line of a complete run with an unknown resolution', async () => {
    const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    const kb = testKb([
      { id: id(1), slug: 'flour', names: ['Flour'] },
      { id: id(2), slug: 'plain-flour', names: ['Plain flour'], parents: [id(1)] },
      { id: id(3), slug: 'onion', names: ['Onion'] },
      { id: id(4), slug: 'brown-onion', names: ['Onion'], parents: [id(3)] },
      { id: id(5), slug: 'cream', names: ['Cream'] },
      { id: id(6), slug: 'tomato', names: ['Tomatoes'] },
      { id: id(7), slug: 'butter', names: ['Butter'] },
      { id: id(8), slug: 'sugar', names: ['Sugar'] },
    ])
    const golden = loadGolden()
    const lines = linesOf(golden, 'dev').filter((l) => l.role === 'ingredient')
    const clef = goldenClef(lines)
    let byClef = 0
    for (const item of lines) {
      const output = await run(sourceOf([item.line]), [], testDeps({ kb, clef, config }))
      expect(output.runStatus, item.id).toBe('complete')
      for (const part of output.lines[0]!.parts) {
        if (part.ingredient.source === null || part.kind.value === 'not_ingredient') continue
        expect(part.resolution.source, item.id).not.toBeNull()
        if (part.resolution.source === 'model') byClef += 1
      }
    }
    // The Clef rung did run: partial hits such as "all-purpose flour" and "heavy cream".
    expect(byClef).toBeGreaterThan(0)
  })

  // Expected amounts worked by hand from the unit facts (a US cup is 8 US fl oz, 236.59 ml).
  // Each line's labelled ingredient is the one KB ingredient, measured in the line's dimension.
  it.each([
    ['L01', 'mass', 200, 200],
    ['L02', 'mass', 400, 400],
    ['L13', 'volume', 236.59, 236.59],
    ['L17', 'volume', 250, 250],
    ['L29', 'mass', 800, 800],
    ['L42', 'mass', 1000, 1500],
  ] as const)(
    'canonicalises dev line %s from its golden source',
    async (id, dimension, min, max) => {
      const item = linesOf(loadGolden(), 'dev').find((line) => line.id === id)!
      const span = item.fields?.ingredient
      const name = Array.isArray(span) ? span.find((s) => s !== null) : span
      const kb = testKb([
        {
          id: '00000000-0000-4000-8000-000000000001',
          slug: 'labelled',
          names: [name!],
          measures: { dimension },
        },
      ])
      const output = await run(
        sourceOf([item.line], { sourceDomain: item.source }),
        [],
        testDeps({ kb, clef: goldenClef([item]), config }),
      )

      expect(output.lines[0]!.parts[0]!.canonical).toEqual({
        source: 'derived',
        value: {
          dimension,
          unit: dimension === 'mass' ? 'g' : 'ml',
          min: expect.closeTo(min, 2) as unknown,
          max: expect.closeTo(max, 2) as unknown,
        },
      })
    },
  )
})
