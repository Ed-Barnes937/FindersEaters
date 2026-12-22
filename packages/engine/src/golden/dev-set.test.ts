import { describe, expect, it } from 'vitest'
import { run } from '../run.ts'
import { sourceOf, testDeps } from '../testing.ts'
import { linesOf, loadGolden, runGolden } from './index.ts'

// The dev set only: held-out lines are reported by the golden CI job, never asserted on here.
describe('the rule stages on the dev golden set', () => {
  it('normalise keeps every golden span, and no rule decides a role, structure, kind, extract field or unit system wrong', async () => {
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
      'extract.size',
      'extract.ingredient',
      'extract.prep',
      'extract.note',
      'extract.optional',
      'resolve.unit_system',
    ]) {
      expect(report.fields.find((f) => f.field === field)?.bySource.rule, field).toBeGreaterThan(0)
    }
  })

  // Expected amounts worked by hand from the unit facts (a US cup is 8 US fl oz, 236.59 ml).
  it.each([
    ['L01', 'mass', 200, 200],
    ['L02', 'mass', 400, 400],
    ['L13', 'volume', 236.59, 236.59],
    ['L17', 'volume', 250, 250],
    ['L29', 'mass', 800, 800],
    ['L42', 'mass', 1000, 1500],
  ])('canonicalises dev line %s from its golden source', async (id, dimension, min, max) => {
    const item = linesOf(loadGolden(), 'dev').find((line) => line.id === id)!
    const output = await run(sourceOf([item.line], { sourceDomain: item.source }), [], testDeps())

    expect(output.lines[0]!.parts[0]!.canonical).toEqual({
      source: 'derived',
      value: {
        dimension,
        unit: dimension === 'mass' ? 'g' : 'ml',
        min: expect.closeTo(min, 2) as unknown,
        max: expect.closeTo(max, 2) as unknown,
      },
    })
  })
})
