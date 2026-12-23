import { describe, expect, it } from 'vitest'
import { run } from '../run.ts'
import { sourceOf, testDeps, testKb } from '../testing.ts'
import { goldenClef } from './golden-clef.ts'
import { linesOf, loadGolden, runGolden } from './index.ts'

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
    const deps = testDeps({ clef: goldenClef(linesOf(golden, 'dev')) })
    const report = await runGolden(golden, 'dev', deps)

    expect(report.runs.partial).toBe(0)
    expect(report.misses).toEqual([])
    for (const field of EXTRACT_FIELDS) {
      const score = report.fields.find((f) => f.field === field)
      expect(score?.n, field).toBeGreaterThan(0)
      expect(score?.correct, field).toBe(score?.n)
    }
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
        testDeps({ kb, clef: goldenClef([item]) }),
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
