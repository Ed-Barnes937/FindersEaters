// Facts of the committed own layer as they land on the built artifact (inheritance applied).
// Needs `pnpm kb build` first, as CI does before the tests; elsewhere it skips when there is
// no artifact, and CI never skips it.
import { existsSync, readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { decodeArtifact, type Artifact } from './artifact.ts'
import { snapshotFromArtifact, type KbSnapshot } from './snapshot/snapshot.ts'
import { defaults } from './paths.ts'

const present = existsSync(defaults.artifact)

describe.skipIf(!present && !process.env.CI)('the own layer on the built artifact', () => {
  // describe.skipIf still runs this body, so the file is read in beforeAll, which a skip
  // never reaches. In CI a missing artifact makes the read throw, failing the suite.
  let artifact: Artifact
  let snapshot: KbSnapshot
  beforeAll(() => {
    artifact = decodeArtifact(readFileSync(defaults.artifact))
    snapshot = snapshotFromArtifact(artifact)
  })
  const id = (slug: string) => {
    const found = snapshot.bySlug(slug)
    if (!found) throw new Error(`no ingredient ${slug}`)
    return found.id
  }
  const resolved = (name: string) => {
    const hit = snapshot.lookupName(name)[0]
    if (!hit) throw new Error(`${name} does not resolve`)
    return hit.ingredient
  }

  it('marks the common whole and ground spices as seasoning', () => {
    // docs/spec/scaling.md section 6: "ground and whole spices".
    for (const slug of [
      'cumin',
      'cumin-seeds',
      'ground-cumin',
      'coriander-seed',
      'ground-coriander',
      'fennel-seed',
      'aniseed',
      'celery-seed',
      'dill-seed',
      'sumac',
      'garlic-powder',
      'onion-powder',
    ]) {
      expect(snapshot.seasoning(id(slug)), slug).toBe(true)
    }
  })

  it('leaves no ingredient in the Spices aisle unflagged except fresh herbs and listed exceptions', () => {
    // Fresh herbs are not seasoning (scaling.md section 6 flags dried herbs only).
    const exceptions = new Set([
      'curing-salt', // a preserving agent, not scaled by taste
      'nitrite-curing-salt',
      'cold-pressed-hemp-oil', // OFF files these oils and teas under herb or hemp
      'perilla-oil',
      'hemp-flour',
      'herbal-tea',
    ])
    const unflagged = artifact.ingredients
      .filter((i) => !i.retired)
      .map((i) => i.id)
      .filter((i) => snapshot.aisle(i) === 'spices-and-seasonings' && !snapshot.seasoning(i))
      .filter((i) => !snapshot.isA(i, id('herb')) && !exceptions.has(snapshot.ingredient(i).slug))
      .map((i) => snapshot.ingredient(i).slug)
    expect(unflagged).toEqual([])
  })

  it('shops the name coriander in Fruit & veg, where the pack is', () => {
    const coriander = resolved('coriander')
    expect(snapshot.aisle(coriander)).toBe('fruit-and-veg')
    expect(snapshot.packs(coriander).map((p) => p.noun)).toContain('pack')
  })

  it('puts soy milk with the other plant milks and dried fruit in Cupboard', () => {
    expect(snapshot.aisle(id('soy-milk'))).toBe('dairy-and-eggs')
    expect(snapshot.aisle(id('sultana'))).toBe('cupboard')
    expect(snapshot.aisle(id('prune'))).toBe('cupboard')
  })

  it('does not round non-counted forms of egg and chilli to whole units', () => {
    for (const slug of ['lumpfish-egg', 'tuna-egg', 'red-pepper-seed-oil', 'egg-powder']) {
      expect(snapshot.wholeOnly(id(slug)), slug).toBe(false)
    }
    expect(snapshot.wholeOnly(id('egg'))).toBe(true)
  })
})
