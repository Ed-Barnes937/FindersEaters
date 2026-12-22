import { describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import { defaultConfig } from '../config.ts'
import { run } from '../run.ts'
import { sourceOf } from '../testing.ts'
import { createReplayClient } from './cassette.ts'

// Small hand-built cassettes (answers chosen by hand, not recorded from Clef).
const root = fileURLToPath(new URL('../../fixtures/cassettes', import.meta.url))
const clef = createReplayClient({
  root,
  framingVersion: defaultConfig.framing.version,
  modelId: defaultConfig.model.id,
  answerFingerprint: defaultConfig.model.answerFingerprint,
})
const deps = { kb: { version: 'kb-test' }, clef, config: defaultConfig }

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
})
