// The CI shape of the golden-set report (docs/spec/v0.1.md section 17.2,
// decision D16): the PR job reports the dev set only, and the held-out set
// runs on a manual workflow. The workflow files are read as text, comments
// stripped, because the engine package has no YAML parser.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function workflow(name: string): string {
  const url = new URL(`../../../../.github/workflows/${name}`, import.meta.url)
  return readFileSync(fileURLToPath(url), 'utf8')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')
}

describe('golden.yml (PR job)', () => {
  const text = workflow('golden.yml')

  it('never touches the held-out set', () => {
    expect(text).not.toMatch(/heldout|held-out/i)
    expect(text).not.toContain('--set all')
    expect(text).not.toContain('allow-heldout')
  })

  it('runs the dev set and keeps the report artifact', () => {
    expect(text).toContain('golden --set dev')
    expect(text).toContain('name: golden-report')
  })
})

describe('golden-heldout.yml (manual)', () => {
  const text = workflow('golden-heldout.yml')

  it('triggers only on workflow_dispatch', () => {
    const on = text.slice(text.indexOf('\non:'), text.indexOf('\npermissions:'))
    expect(on).toContain('workflow_dispatch')
    expect(on).not.toMatch(/pull_request|push|schedule|workflow_run/)
  })

  it('has read-only contents permission', () => {
    expect(text).toMatch(/permissions:\n {2}contents: read\n/)
  })

  it('runs the held-out set and uploads the report artifact', () => {
    expect(text).toContain('golden --set heldout --allow-heldout --json')
    expect(text).toContain('actions/upload-artifact@')
    expect(text).toContain('name: golden-heldout-report')
  })

  it('prints only the CLI output to the summary', () => {
    expect(text).toContain('tee -a "$GITHUB_STEP_SUMMARY"')
    expect(text).not.toMatch(/cat .*golden-heldout|jq /)
  })
})
