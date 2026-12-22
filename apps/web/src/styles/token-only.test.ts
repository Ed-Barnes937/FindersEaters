// @vitest-environment node
// A restyle is a token change only: no stylesheet outside the token file hard-codes
// a colour, a size, a duration, an angle or a transform amount. Full-viewport
// heights (100dvh) are layout and a zero duration is no motion, not design.
import { globSync, readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

const LITERAL =
  /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(|(?<![\w.])\d*\.?\d+(?:px|rem|em|vh|vw|dvh|svh|lvh|ms|s|deg|turn)\b|\b(?:scale|rotate|skew|matrix)[a-z0-9]*\(\s*-?\.?\d[^)]*\)/gi
const ALLOWED = new Set(['100dvh', '0ms', '0s'])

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

it('finds a hard-coded duration, angle or transform amount', () => {
  expect(
    hardCoded('a { transition: opacity 150ms, color .2s; transform: scale(1.05) rotate(45deg) }'),
  ).toEqual(['150ms', '.2s', 'scale(1.05)', 'rotate(45deg)'])
})

it('lets token-built and unitless layout values through', () => {
  expect(
    hardCoded(`a {
      transform: scale(var(--press-scale)) translateY(var(--drawer-swipe-movement-y, 0));
      margin-inline: calc(-1 * var(--space-2));
      opacity: calc(1 - var(--drawer-swipe-progress, 0));
      flex: 1 1 auto;
      z-index: var(--layer-sheet);
      transition-duration: 0ms;
      height: 100dvh;
    }
    .items, .h1s { animation-name: settle }`),
  ).toEqual([])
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
