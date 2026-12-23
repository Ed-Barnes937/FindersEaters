import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getFileInfo } from 'prettier'
import { defaultConfig } from '../config.ts'
import { run } from '../run.ts'
import { sourceOf, testKb } from '../testing.ts'
import { createReplayClient } from './cassette.ts'
import { defaultCassetteRoot } from './record.ts'

// Small hand-built cassettes (answers chosen by hand, not recorded from Clef).
const root = fileURLToPath(new URL('../../fixtures/cassettes', import.meta.url))
const clef = createReplayClient({
  root,
  framingVersion: defaultConfig.framing.version,
  modelId: defaultConfig.model.id,
  answerFingerprint: defaultConfig.model.answerFingerprint,
})
const deps = { kb: testKb([]), clef, config: defaultConfig }

describe('the fixture cassettes', () => {
  it('replay through run() into a complete run with the engine own confidence', async () => {
    const output = await run(sourceOf(['Marinade', 'Salt and pepper']), [], deps)
    expect(output.runStatus).toBe('complete')
    const [marinade, salt] = output.lines
    expect(marinade!.role).toMatchObject({ source: 'model', value: 'note' })
    // role over 3 options at p_max 0.98: (0.98 - 1/3) / (2/3) = 0.97
    expect(salt!.role).toMatchObject({ source: 'model', value: 'ingredient', confidence: 0.97 })
  })

  it('make a line without a cassette fail, which run() reports as a partial run', async () => {
    const output = await run(sourceOf(['Marinade', 'A line nobody recorded']), [], deps)
    expect(output.runStatus).toBe('partial')
  })

  it('replay a resolution pick asked in the line request, as parent with the engine own confidence', async () => {
    const paprika = '00000000-0000-4000-8000-000000000003'
    const kb = testKb([{ id: paprika, slug: 'paprika', names: ['Paprika'] }])
    const output = await run(sourceOf(['1 tsp smoked paprika']), [], { ...deps, kb })
    expect(output.runStatus).toBe('complete')
    // resolve over 2 options (paprika, none) at p_max 0.95: (0.95 - 1/2) / (1/2) = 0.9
    expect(output.lines[0]!.parts[0]!.resolution).toMatchObject({
      source: 'model',
      value: { kind: 'parent', ingredientId: paprika },
      confidence: expect.closeTo(0.9, 5) as number,
    })
  })
})

describe('cassette files', () => {
  const ignorePath = fileURLToPath(new URL('../../../../.prettierignore', import.meta.url))

  it('are left alone by prettier, where the recorder writes them and where the fixtures live', async () => {
    for (const dir of [defaultCassetteRoot, root]) {
      const file = join(dir, 'v2', 'model', 'unbaselined', 'abc.json')
      expect(await getFileInfo(file, { ignorePath }), dir).toMatchObject({ ignored: true })
    }
  })

  it('in the fixtures are byte for byte what the recorder writes', () => {
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.json'))
      .map((f) => readFileSync(join(root, f), 'utf8'))
    expect(files.length).toBeGreaterThan(0)
    for (const text of files) expect(text).toBe(`${JSON.stringify(JSON.parse(text), null, 2)}\n`)
  })
})
