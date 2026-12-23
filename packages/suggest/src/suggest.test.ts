import { describe, expect, it } from 'vitest'
import { context, recipe, request } from './testing.ts'
import { suggest } from './suggest.ts'
import { tieHash } from './hash.ts'
import { DEFAULT_WEIGHTS } from './weights.ts'
import type { LibraryRecipe } from './types.ts'

// Section 8 of docs/spec/suggestion-scoring.md: a library of 60 whose document frequencies
// match the example (fennel 2, garlic 40, pasta 15, parmesan 8).
function workedExampleLibrary(): LibraryRecipe[] {
  const anchor = recipe(
    'fennel-sausage-pasta',
    ['fennel', 'sausages', 'pasta', 'parmesan', 'creme-fraiche', 'garlic', 'olive-oil'],
    { tags: { cuisine: 'italian', protein: ['pork'], carb: ['pasta'], method: 'simmer' } },
  )
  const traybake = recipe('traybake', ['fennel', 'orange', 'chicken', 'potato', 'garlic'], {
    tags: {
      cuisine: 'british',
      protein: ['chicken'],
      carb: ['potato'],
      method: 'roast',
      effort: 'easy',
    },
    cookingDates: ['2026-08-18'],
  })
  const arrabbiata = recipe('arrabbiata', ['pasta', 'parmesan', 'garlic', 'tomato', 'olive-oil'], {
    tags: { cuisine: 'italian', carb: ['pasta'], method: 'simmer', effort: 'easy' },
    favourite: true,
    cookingDates: ['2026-10-03'],
  })
  const fillers: LibraryRecipe[] = []
  for (let k = 0; k < 57; k++) {
    const lines = [`filler-${k}`]
    if (k < 37) lines.push('garlic') // anchor, traybake, arrabbiata + 37 = 40
    if (k < 13) lines.push('pasta') // anchor, arrabbiata + 13 = 15
    if (k < 6) lines.push('parmesan') // anchor, arrabbiata + 6 = 8
    fillers.push(recipe(`filler-${k}`, lines))
  }
  return [anchor, traybake, arrabbiata, ...fillers]
}

describe('worked example (spec section 8)', () => {
  const library = workedExampleLibrary()
  const base = {
    planRecipeIds: ['fennel-sausage-pasta'],
    alwaysHave: ['olive-oil'],
    referenceDate: '2026-10-13',
  }

  it('has 60 recipes', () => {
    expect(library).toHaveLength(60)
  })

  it('the traybake wins with 0.85 against the arrabbiata at 0.82', () => {
    const both = suggest(
      request(),
      context(library, { ...base, pool: [['traybake', 'arrabbiata']] }),
    )
    expect(both.suggestions).toHaveLength(1)
    const traybake = both.suggestions[0]!
    expect(traybake.recipeId).toBe('traybake')
    expect(traybake.score).toBeCloseTo(0.85, 2)

    const alone = suggest(request(), context(library, { ...base, pool: [['arrabbiata']] }))
    const arrabbiata = alone.suggestions[0]!
    expect(arrabbiata.score).toBeCloseTo(0.82, 2)
    expect(traybake.score).toBeGreaterThan(arrabbiata.score)
  })

  it('carries the section 8 reasons', () => {
    const alone = suggest(request(), context(library, { ...base, pool: [['arrabbiata']] }))
    const byKind = Object.fromEntries(alone.suggestions[0]!.reasons.map((r) => [r.kind, r]))
    expect(byKind['overlap']!.contribution).toBeCloseTo(0.59, 2)
    expect(byKind['favourite']!.contribution).toBeCloseTo(0.6, 5)
    expect(byKind['effort']).toMatchObject({ value: 'easy' })
    expect(byKind['effort']!.contribution).toBeCloseTo(0.3, 5)
    expect(byKind['recently_cooked']).toMatchObject({ date: '2026-10-03' })
    expect(byKind['recently_cooked']!.contribution).toBeCloseTo(-0.32, 2)
    expect(byKind['variety']!.contribution).toBeCloseTo(-0.35, 5)
    expect(byKind['variety']).toMatchObject({
      shared: [
        { dimension: 'carb', value: 'pasta', count: 1 },
        { dimension: 'cuisine', value: 'italian', count: 1 },
        { dimension: 'method', value: 'simmer', count: 1 },
      ],
    })

    const tray = suggest(request(), context(library, { ...base, pool: [['traybake']] }))
    const t = Object.fromEntries(tray.suggestions[0]!.reasons.map((r) => [r.kind, r]))
    expect(t['overlap']).toMatchObject({
      shared: [
        { ingredientId: 'fennel', withRecipeId: 'fennel-sausage-pasta' },
        { ingredientId: 'garlic', withRecipeId: 'fennel-sausage-pasta' },
      ],
    })
    expect(t['recently_cooked']).toBeUndefined()
    expect(t['variety']).toBeUndefined()
    expect(t['favourite']).toBeUndefined()
  })

  it('without the recent cook the arrabbiata would win', () => {
    const lib = library.map((r) => (r.id === 'arrabbiata' ? { ...r, cookingDates: [] } : r))
    const res = suggest(request(), context(lib, { ...base, pool: [['traybake', 'arrabbiata']] }))
    expect(res.suggestions[0]!.recipeId).toBe('arrabbiata')
  })
})

describe('overlap', () => {
  it('shares a more general ancestor, weighted by the general one (cheddar matches cheese)', () => {
    const lib = [
      recipe('anchor', ['cheese', 'x1']),
      recipe('a', ['cheddar', 'x2']),
      recipe('b', ['red-leicester', 'x3']),
      recipe('c', ['y1']),
    ]
    const ctx = context(lib, {
      planRecipeIds: ['anchor'],
      ancestors: { cheddar: ['cheese'], 'red-leicester': ['cheese'] },
      pool: [['a', 'c']],
    })
    const res = suggest(request(), ctx)
    expect(res.suggestions[0]!.recipeId).toBe('a')
    expect(res.suggestions[0]!.reasons[0]).toMatchObject({
      kind: 'overlap',
      shared: [{ ingredientId: 'cheese', withRecipeId: 'anchor' }],
    })
    // cheddar does not match red leicester
    const sibling = context([recipe('anchor', ['cheddar']), recipe('b', ['red-leicester'])], {
      planRecipeIds: ['anchor'],
      ancestors: { cheddar: ['cheese'], 'red-leicester': ['cheese'] },
    })
    const r = suggest(request(), { ...sibling, pool: [['b']] })
    expect(r.suggestions[0]!.reasons).toEqual([])
  })

  it('counts each ingredient once however many plan recipes share it', () => {
    const lib = [
      recipe('p1', ['fennel', 'z1']),
      recipe('p2', ['fennel', 'z2']),
      recipe('c', ['fennel', 'z3']),
      ...Array.from({ length: 10 }, (_, i) => recipe(`f${i}`, [`q${i}`])),
    ]
    const one = suggest(request(), context(lib, { planRecipeIds: ['p1'], pool: [['c']] }))
    const two = suggest(request(), context(lib, { planRecipeIds: ['p1', 'p2'], pool: [['c']] }))
    expect(two.suggestions[0]!.score).toBeCloseTo(one.suggestions[0]!.score, 10)
  })

  it('never counts always-have ingredients', () => {
    const lib = [recipe('p', ['salt', 'u']), recipe('c', ['salt', 'v']), recipe('o', ['w'])]
    const res = suggest(
      request(),
      context(lib, { planRecipeIds: ['p'], alwaysHave: ['salt'], pool: [['c']] }),
    )
    expect(res.suggestions[0]!.reasons).toEqual([])
    expect(res.suggestions[0]!.score).toBe(0)
  })

  it('caps the signal at 1 however many distinctive ingredients are shared', () => {
    const shared = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7', 'i8']
    const lib = [
      recipe('p', shared),
      recipe('c', shared),
      ...Array.from({ length: 30 }, (_, i) => recipe(`f${i}`, [`q${i}`])),
    ]
    const res = suggest(request(), context(lib, { planRecipeIds: ['p'], pool: [['c']] }))
    const overlap = res.suggestions[0]!.reasons.find((r) => r.kind === 'overlap')!
    expect(overlap.contribution).toBeCloseTo(DEFAULT_WEIGHTS.overlap * 1, 10)
    expect(res.suggestions[0]!.score).toBeCloseTo(1, 10)
  })

  it('lentils carry-over: an undated anchor dal shares lentils with a new recipe', () => {
    const lib = [
      recipe('dal', ['lentils', 'onion', 'cumin']),
      recipe('lentil-soup', ['lentils', 'carrot', 'stock']),
      recipe('pizza', ['dough', 'mozzarella']),
      ...Array.from({ length: 10 }, (_, i) => recipe(`f${i}`, [`q${i}`])),
    ]
    const res = suggest(
      request({ planId: 'next-week' }),
      context(lib, { planRecipeIds: ['dal'], pool: [['lentil-soup', 'pizza']] }),
    )
    const top = res.suggestions[0]!
    expect(top.recipeId).toBe('lentil-soup')
    const overlap = top.reasons.find((r) => r.kind === 'overlap')!
    expect(overlap).toMatchObject({
      shared: [{ ingredientId: 'lentils', withRecipeId: 'dal' }],
    })
    expect(overlap.contribution).toBeGreaterThan(0)
  })
})

describe('other signals', () => {
  it('effort: easy +, hard -, medium and unknown 0', () => {
    const lib = [
      recipe('e', ['a'], { tags: { effort: 'easy' } }),
      recipe('h', ['b'], { tags: { effort: 'hard' } }),
      recipe('m', ['c'], { tags: { effort: 'medium' } }),
      recipe('u', ['d']),
    ]
    const scores = Object.fromEntries(
      lib.map((r) => [
        r.id,
        suggest(request(), context(lib, { pool: [[r.id]] })).suggestions[0]!.score,
      ]),
    )
    expect(scores).toEqual({ e: 0.3, h: -0.3, m: 0, u: 0 })
  })

  it('recently cooked looks either side of the reference date', () => {
    const lib = [
      recipe('past', ['a'], { cookingDates: ['2026-10-06'] }),
      recipe('next', ['b'], { cookingDates: ['2026-10-20', '2026-01-01'] }),
    ]
    const past = suggest(request(), context(lib, { pool: [['past']] })).suggestions[0]!
    const next = suggest(request(), context(lib, { pool: [['next']] })).suggestions[0]!
    expect(past.score).toBeCloseTo(-0.5 * (1 - 7 / 28), 10)
    expect(next.score).toBeCloseTo(-0.5 * (1 - 7 / 28), 10)
    expect(next.reasons[0]).toMatchObject({ kind: 'recently_cooked', date: '2026-10-20' })
  })

  it('variety: "none" and unknown never share; a second dish costs more', () => {
    const lib = [
      recipe('p1', ['a'], { tags: { carb: ['none'], cuisine: null } }),
      recipe('p2', ['b'], { tags: { carb: ['pasta'] } }),
      recipe('p3', ['c'], { tags: { carb: ['pasta'] } }),
      recipe('c1', ['d'], { tags: { carb: ['none'] } }),
      recipe('c2', ['e'], { tags: { carb: ['pasta'] } }),
    ]
    const none = suggest(request(), context(lib, { planRecipeIds: ['p1'], pool: [['c1']] }))
    expect(none.suggestions[0]!.score).toBe(0)
    const one = suggest(request(), context(lib, { planRecipeIds: ['p2'], pool: [['c2']] }))
    const two = suggest(request(), context(lib, { planRecipeIds: ['p2', 'p3'], pool: [['c2']] }))
    expect(one.suggestions[0]!.score).toBeCloseTo(-0.15, 10)
    expect(two.suggestions[0]!.score).toBeCloseTo(-0.225, 10)
  })

  it('weights can be overridden', () => {
    const lib = [recipe('e', ['a'], { tags: { effort: 'easy' }, favourite: true })]
    const res = suggest(request(), context(lib), { effort: 1, favourite: 0 })
    expect(res.suggestions[0]!.score).toBe(1)
  })
})

describe('selection', () => {
  it('picks set-aware: later picks vary against earlier ones', () => {
    const lib = [
      recipe('pasta1', ['a'], { favourite: true, tags: { carb: ['pasta'] } }),
      recipe('pasta2', ['b'], { tags: { carb: ['pasta'] } }),
      recipe('rice', ['c'], { tags: { carb: ['rice'] } }),
    ]
    const res = suggest(request({ groups: [{ count: 2 }] }), context(lib))
    expect(res.suggestions.map((s) => s.recipeId)).toEqual(['pasta1', 'rice'])
  })

  it('fills slots across groups in request order and never repeats a recipe', () => {
    const lib = [recipe('a', ['a']), recipe('b', ['b']), recipe('c', ['c'])]
    const res = suggest(
      request({ groups: [{ count: 2 }, { count: 1 }] }),
      context(lib, {
        pool: [
          ['a', 'b'],
          ['a', 'b', 'c'],
        ],
      }),
    )
    expect(res.suggestions.map((s) => s.groupIndex)).toEqual([0, 0, 1])
    expect(new Set(res.suggestions.map((s) => s.recipeId)).size).toBe(3)
    expect(res.suggestions[2]!.recipeId).toBe('c')
  })

  it('excludes plan items, pending and skipped from the pool', () => {
    const lib = ['a', 'b', 'c', 'd'].map((id) => recipe(id, [id]))
    const res = suggest(
      request({ pending: ['b'], skipped: ['c'], groups: [{ count: 4 }] }),
      context(lib, { planRecipeIds: ['a'] }),
    )
    expect(res.suggestions.map((s) => s.recipeId)).toEqual(['d'])
    expect(res.groups).toEqual([{ groupIndex: 0, asked: 4, available: 1 }])
  })

  it('skip re-picks exactly one slot with the others held fixed', () => {
    const lib = Array.from({ length: 8 }, (_, i) =>
      recipe(`r${i}`, [`i${i}`, 'shared'], { tags: { effort: i % 2 ? 'easy' : 'hard' } }),
    )
    const first = suggest(request({ groups: [{ count: 3 }] }), context(lib))
    const ids = first.suggestions.map((s) => s.recipeId)
    const skipMe = ids[1]!
    const again = suggest(request({ pending: ids, replace: skipMe, skipped: [] }), context(lib))
    expect(again.suggestions).toHaveLength(1)
    const replacement = again.suggestions[0]!.recipeId
    expect(ids).not.toContain(replacement)
    expect(replacement).not.toBe(skipMe)
  })

  it('skip scores against the plan plus every other pending suggestion', () => {
    const fillers = Array.from({ length: 10 }, (_, i) => recipe(`f${i}`, [`fi${i}`]))
    const lib = [
      recipe('pend', ['x']),
      recipe('gone', ['y']),
      recipe('cand-overlap', ['x']),
      ...Array.from({ length: 8 }, (_, i) => recipe(`cand-${i}`, [`c${i}`])),
      ...fillers,
    ]
    // Only the other pending recipe can make cand-overlap win; the plan is empty. Several plan
    // ids, so a missing pending-into-set line cannot pass on a lucky tie-break.
    for (const planId of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) {
      const res = suggest(
        request({ planId, pending: ['pend', 'gone'], replace: 'gone' }),
        context(lib),
      )
      expect(res.suggestions).toHaveLength(1)
      expect(res.suggestions[0]!.recipeId).toBe('cand-overlap')
      expect(['pend', 'gone']).not.toContain(res.suggestions[0]!.recipeId)
    }
  })

  it('breaks equal scores by ascending hash of plan id and recipe id', () => {
    const lib = [recipe('a', ['a']), recipe('b', ['b'])]
    const winners = new Set<string>()
    for (let i = 0; i < 12; i++) {
      const planId = `plan-${i}`
      const expected = tieHash(planId, 'a') < tieHash(planId, 'b') ? 'a' : 'b'
      const res = suggest(request({ planId, groups: [{ count: 2 }] }), context(lib))
      expect(res.suggestions.map((s) => s.recipeId)).toEqual(
        expected === 'a' ? ['a', 'b'] : ['b', 'a'],
      )
      winners.add(res.suggestions[0]!.recipeId)
    }
    // The plan id can change the order (guards against a test that never exercises the hash).
    expect(winners.size).toBe(2)
  })

  describe('skip in a multi-group request', () => {
    const lib = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => recipe(id, [id]))
    const pool = [
      ['a', 'b', 'c'],
      ['d', 'e', 'f'],
    ]

    it('re-picks from the group whose pool holds the replaced recipe', () => {
      const res = suggest(
        request({ groups: [{ count: 1 }, { count: 1 }], pending: ['a', 'd'], replace: 'd' }),
        context(lib, { pool }),
      )
      expect(res.suggestions).toHaveLength(1)
      expect(res.suggestions[0]!.groupIndex).toBe(1)
      expect(['e', 'f']).toContain(res.suggestions[0]!.recipeId)
    })

    it('throws when no group holds the replaced recipe', () => {
      expect(() => suggest(request({ replace: 'zzz' }), context(lib, { pool }))).toThrow(
        /no group/i,
      )
    })

    it('throws when several groups hold it, unless replaceGroup names one', () => {
      const both = [
        ['a', 'b', 'c'],
        ['a', 'e', 'f'],
      ]
      expect(() => suggest(request({ replace: 'a' }), context(lib, { pool: both }))).toThrow(
        /more than one|ambiguous/i,
      )
      const res = suggest(
        request({ replace: 'a', replaceGroup: 1, pending: ['a'] }),
        context(lib, { pool: both }),
      )
      expect(res.suggestions[0]!.groupIndex).toBe(1)
    })

    it('throws when replaceGroup does not hold the replaced recipe', () => {
      expect(() =>
        suggest(request({ replace: 'a', replaceGroup: 1 }), context(lib, { pool })),
      ).toThrow(/replaceGroup/)
    })
  })

  it('reports how many a group asked for and how many it had', () => {
    const lib = ['a', 'b', 'c'].map((id) => recipe(id, [id]))
    const res = suggest(request({ groups: [{ count: 5 }] }), context(lib))
    expect(res.suggestions).toHaveLength(3)
    expect(res.groups).toEqual([{ groupIndex: 0, asked: 5, available: 3 }])
  })
})

describe('cold start (spec section 7)', () => {
  it('empty library: no suggestions', () => {
    const res = suggest(request(), context([]))
    expect(res).toEqual({ suggestions: [], groups: [{ groupIndex: 0, asked: 1, available: 0 }] })
  })

  it('empty pool for every group: no suggestions', () => {
    const lib = [recipe('a', ['a'])]
    const res = suggest(
      request({ groups: [{ count: 2 }, { count: 1 }] }),
      context(lib, { pool: [[], []] }),
    )
    expect(res.suggestions).toEqual([])
  })

  it('no anchors: the first pick ranks on favourite, effort and recently cooked', () => {
    const lib = [
      recipe('plain', ['a']),
      recipe('fav', ['b'], { favourite: true }),
      recipe('recent', ['c'], { favourite: true, cookingDates: ['2026-10-12'] }),
    ]
    const res = suggest(request(), context(lib))
    expect(res.suggestions[0]!.recipeId).toBe('fav')
  })

  it('no plan history: recently cooked is absent everywhere', () => {
    const lib = [recipe('a', ['a']), recipe('b', ['b'])]
    const res = suggest(request({ groups: [{ count: 2 }] }), context(lib))
    for (const s of res.suggestions) {
      expect(s.reasons.some((r) => r.kind === 'recently_cooked')).toBe(false)
    }
  })

  it('very small library: distinctiveness still works, the pool runs out', () => {
    const lib = [recipe('p', ['x']), recipe('c', ['x']), recipe('o', ['y'])]
    const res = suggest(request({ groups: [{ count: 3 }] }), context(lib, { planRecipeIds: ['p'] }))
    expect(res.suggestions.map((s) => s.recipeId)).toEqual(['c', 'o'])
    expect(res.suggestions[0]!.score).toBeGreaterThan(0)
    expect(res.groups[0]).toEqual({ groupIndex: 0, asked: 3, available: 2 })
  })

  it('all unknown tags and no favourites: scores are 0, no reasons, ties fall to the hash', () => {
    const lib = ['a', 'b', 'c', 'd', 'e'].map((id) => recipe(id, [id]))
    const res = suggest(request({ groups: [{ count: 5 }] }), context(lib))
    expect(res.suggestions.every((s) => s.score === 0 && s.reasons.length === 0)).toBe(true)
    const other = suggest(request({ planId: 'plan-2', groups: [{ count: 5 }] }), context(lib))
    const rev = suggest(request({ groups: [{ count: 5 }] }), context([...lib].reverse()))
    expect(rev).toEqual(res)
    expect(other.suggestions.map((s) => s.recipeId).sort()).toEqual(['a', 'b', 'c', 'd', 'e'])
  })
})
