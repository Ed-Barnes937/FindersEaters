import { describe, expect, it } from 'vitest'
import { EngineOutput, run } from './index.ts'
import { sourceOf, testDeps } from './testing.ts'

// Stage 4, Extract: quantity and unit by rule (docs/spec/engine-pipeline.md
// section 3). Clef is down here, so what is decided was decided by rule.
async function partOf(line: string) {
  const output = await run(sourceOf([line]), [], testDeps())
  expect(EngineOutput.parse(output)).toEqual(output)
  return output.lines[0]!.parts[0]!
}

describe('extract: quantity and unit by rule', () => {
  it('splits "200g" into a quantity and a unit, each with its original span', async () => {
    const part = await partOf('200g basmati rice')

    expect(part.quantity).toEqual({
      source: 'rule',
      value: { text: '200', span: [0, 3], min: 200, max: 200, alternative: null, arithmetic: null },
    })
    expect(part.unit).toEqual({
      source: 'rule',
      value: { id: 'g', text: 'g', span: [3, 4], modifier: null, pack: null },
    })
  })
})
