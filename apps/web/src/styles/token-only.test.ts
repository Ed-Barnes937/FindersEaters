// @vitest-environment node
// A restyle is a token change only: no stylesheet outside the token file hard-codes
// a colour or a size. Full-viewport heights (100dvh) are layout, not design.
import { globSync, readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

const LITERAL =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(|\b\d*\.?\d+(?:px|rem|em|vh|vw|dvh|svh|lvh)\b/gi
const ALLOWED = new Set(['100dvh'])

function hardCoded(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  return [...code.matchAll(LITERAL)].map((m) => m[0]).filter((v) => !ALLOWED.has(v))
}

it('finds a hard-coded colour or size', () => {
  expect(hardCoded('a { color: #fff; padding: 12px 1.5rem; background: rgb(0 0 0) }')).toEqual([
    '#fff',
    '12px',
    '1.5rem',
    'rgb(',
  ])
})

it('keeps every stylesheet but the token file to tokens', () => {
  const sheets = globSync('src/**/*.{css,scss}', { cwd: new URL('../..', import.meta.url) }).filter(
    (f) => !f.endsWith('styles/tokens.css'),
  )
  expect(sheets.length).toBeGreaterThan(5)
  const offenders = sheets
    .map((f): [string, string[]] => [
      f,
      hardCoded(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')),
    ])
    .filter(([, found]) => found.length > 0)
  expect(offenders).toEqual([])
})
