import { describe, expect, it } from 'vitest'
import type { ClefClient } from '../clef.ts'
import { testKb } from '../testing.ts'
import { GoldenSet, type GoldenSetName } from './golden-set.ts'
import { runGolden, type GoldenReport } from './harness.ts'
import { goldenReport, type GoldenReportIo } from './report-cli.ts'

const fixture = GoldenSet.parse({
  lines: [
    { id: 'D1', line: 'Marinade', source: 't', role: 'note' },
    { id: 'H1', line: 'Heldout line one', source: 't', role: 'note', set: 'heldout' },
  ],
  recipes: [],
})

function harness() {
  const out: string[] = []
  const err: string[] = []
  const ran: GoldenSetName[] = []
  const io: GoldenReportIo = {
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
  }
  const overrides = {
    load: () => fixture,
    run: (_golden: GoldenSet, set: GoldenSetName) => {
      ran.push(set)
      return Promise.resolve({ set } as unknown as GoldenReport)
    },
    format: (report: GoldenReport) => `report for ${report.set}\n`,
    loadKb: () => null,
  }
  return { out, err, ran, io, overrides }
}

describe('golden report CLI', () => {
  it('with no flags runs the dev set only and never touches held-out', async () => {
    const h = harness()
    expect(await goldenReport([], h.io, h.overrides)).toBe(0)
    expect(h.ran).toEqual(['dev'])
    expect(h.out.join('')).not.toMatch(/held-out set/)
    expect(h.err).toEqual([])
  })

  it('refuses --set heldout without --allow-heldout and runs nothing', async () => {
    const h = harness()
    expect(await goldenReport(['--set', 'heldout'], h.io, h.overrides)).toBe(2)
    expect(h.ran).toEqual([])
    expect(h.err.join('')).toMatch(/--allow-heldout/)
  })

  it('refuses --set all without --allow-heldout and runs nothing', async () => {
    const h = harness()
    expect(await goldenReport(['--set', 'all'], h.io, h.overrides)).toBe(2)
    expect(h.ran).toEqual([])
  })

  it('runs held-out with --allow-heldout and warns in one line', async () => {
    const h = harness()
    expect(await goldenReport(['--set', 'heldout', '--allow-heldout'], h.io, h.overrides)).toBe(0)
    expect(h.ran).toEqual(['heldout'])
    const warnings = h.err.join('').trim().split('\n')
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/held-out set/)
  })

  it('runs dev then held-out for --set all --allow-heldout', async () => {
    const h = harness()
    expect(await goldenReport(['--set', 'all', '--allow-heldout'], h.io, h.overrides)).toBe(0)
    expect(h.ran).toEqual(['dev', 'heldout'])
    expect(h.err.join('')).toMatch(/held-out set/)
  })

  it('runs dev only for --set dev, with no warning', async () => {
    const h = harness()
    expect(await goldenReport(['--set', 'dev'], h.io, h.overrides)).toBe(0)
    expect(h.ran).toEqual(['dev'])
    expect(h.err).toEqual([])
  })

  it('rejects an unknown set', async () => {
    const h = harness()
    expect(await goldenReport(['--set', 'nope'], h.io, h.overrides)).toBe(2)
    expect(h.ran).toEqual([])
  })

  it('resolves against the KB artifact and names its version', async () => {
    const h = harness()
    const kb = testKb([], 'kb-2026-12-23')
    let used: unknown
    const run = (golden: GoldenSet, set: GoldenSetName, deps: Parameters<typeof runGolden>[2]) => {
      used = deps.kb
      return h.overrides.run(golden, set)
    }
    expect(await goldenReport([], h.io, { ...h.overrides, loadKb: () => kb, run })).toBe(0)
    expect(used).toBe(kb)
    expect(h.out.join('')).toContain('KB: kb-2026-12-23.')
  })

  it('says so when there is no KB artifact, and then no span is in the name index', async () => {
    const h = harness()
    let used: Parameters<typeof runGolden>[2]['kb'] | undefined
    const run = (golden: GoldenSet, set: GoldenSetName, deps: Parameters<typeof runGolden>[2]) => {
      used = deps.kb
      return h.overrides.run(golden, set)
    }
    expect(await goldenReport([], h.io, { ...h.overrides, run })).toBe(0)
    expect(used?.lookupName('salt')).toEqual([])
    expect(h.out.join('')).toContain(
      'KB: none (no artifact; build one with `pnpm --filter @finders-eaters/kb kb build`).',
    )
  })

  it('never hands a held-out line to the engine on a bare run', async () => {
    const h = harness()
    const asked: string[] = []
    const recording: ClefClient = {
      ask: (request) => {
        asked.push(JSON.stringify(request))
        return Promise.reject(new Error('Clef unavailable'))
      },
    }
    const overrides = {
      load: () => fixture,
      loadKb: () => null,
      run: (golden: GoldenSet, set: GoldenSetName, deps: Parameters<typeof runGolden>[2]) =>
        runGolden(golden, set, { ...deps, clef: recording }),
    }
    expect(await goldenReport([], h.io, overrides)).toBe(0)
    expect(asked.join('\n')).toContain('Marinade')
    expect(asked.join('\n')).not.toContain('Heldout line one')
    expect(h.out.join('')).not.toContain('Heldout line one')
  })
})
