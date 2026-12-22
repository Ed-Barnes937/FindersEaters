import { describe, expect, it } from 'vitest'
import { formatGapReport, gapReport } from './gaps.ts'
import { goldenSubjects } from './golden.ts'
import { snapshotFromArtifact } from './snapshot/snapshot.ts'
import { buildArtifact } from './build.ts'
import { fixtureInputs } from './testing/fixtures.ts'

const snapshot = snapshotFromArtifact(buildArtifact(fixtureInputs()))

describe('gapReport', () => {
  it('splits exact, parent, accepted and unresolved, sorted by name', () => {
    const report = gapReport(
      snapshot,
      [
        { origin: 'golden L2', names: ['zzz crisps'] },
        { origin: 'golden L1', names: ['onion', 'spicy red onion'] },
        { origin: 'golden L3', names: ['qqq'] },
        { origin: 'golden L4', names: ['onion'] },
      ],
      [{ name: 'zzz crisps', reason: 'a product' }],
    )
    expect(report.results.map((r) => [r.name, r.resolution])).toEqual([
      ['onion', 'exact'],
      ['qqq', 'unresolved'],
      ['zzz crisps', 'accepted'],
    ])
    expect(report.counts).toEqual({ exact: 1, parent: 0, accepted: 1, unresolved: 1 })
    expect(report.results[0]?.origins).toEqual(['golden L1', 'golden L4'])
  })

  it('is the same whatever order the subjects come in', () => {
    const subjects = [
      { origin: 'a', names: ['qqq'] },
      { origin: 'b', names: ['onion'] },
      { origin: 'c', names: ['aaa'] },
    ]
    const forward = formatGapReport(gapReport(snapshot, subjects, []))
    const backward = formatGapReport(gapReport(snapshot, [...subjects].reverse(), []))
    expect(backward).toEqual(forward)
    expect(forward).toEqual([
      'kb gaps: 3 ingredients: 1 exact, 0 parent, 0 accepted gaps, 2 unresolved',
      'unresolved: aaa (c)',
      'unresolved: qqq (a)',
    ])
  })

  it('lists each parent resolution with its slug and origins, sorted, after the counts', () => {
    const subjects = [
      { origin: 'golden L9', names: ['zesty onion'] },
      { origin: 'golden L3', names: ['sweet onion'] },
      { origin: 'golden L5', names: ['sweet onion'] },
      { origin: 'golden L1', names: ['onion'] },
    ]
    const lines = formatGapReport(gapReport(snapshot, subjects, []))
    expect(lines).toEqual([
      'kb gaps: 3 ingredients: 1 exact, 2 parent, 0 accepted gaps, 0 unresolved',
      'parent: sweet onion -> onion (golden L3, golden L5)',
      'parent: zesty onion -> onion (golden L9)',
    ])
    expect(formatGapReport(gapReport(snapshot, [...subjects].reverse(), []))).toEqual(lines)
  })

  it('warns about accepted entries that now resolve or match nothing', () => {
    const report = gapReport(
      snapshot,
      [{ origin: 'a', names: ['onion'] }],
      [
        { name: 'onion', reason: 'old' },
        { name: 'gone', reason: 'old' },
      ],
    )
    expect(report.staleAccepted).toEqual([
      'gone: on the accepted list but no longer in the sources',
      'onion: on the accepted list but now resolves to onion',
    ])
  })
})

describe('goldenSubjects', () => {
  it('reads dev ingredient lines only and never looks at held-out ones', () => {
    const heldOut = { id: 'L45', set: 'heldout', role: 'ingredient' }
    Object.defineProperty(heldOut, 'fields', {
      get(): never {
        throw new Error('held-out line was read')
      },
    })
    const subjects = goldenSubjects({
      lines: [
        {
          id: 'L1',
          role: 'ingredient',
          kind: 'quantified',
          fields: { ingredient: ['ground cumin', 'cumin'] },
        },
        {
          id: 'L2',
          set: 'dev',
          role: 'ingredient',
          kind: 'quantified',
          fields: { ingredient: 'salt' },
        },
        { id: 'L3', role: 'ingredient', kind: 'not_ingredient', fields: { ingredient: 'water' } },
        { id: 'L4', role: 'header', fields: { ingredient: null } },
        { id: 'L5', role: 'ingredient', kind: 'unquantified', fields: { ingredient: null } },
        heldOut,
      ],
    })
    expect(subjects).toEqual([
      { origin: 'golden L1', names: ['ground cumin', 'cumin'] },
      { origin: 'golden L2', names: ['salt'] },
    ])
  })
})
