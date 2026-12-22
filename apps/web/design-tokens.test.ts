// @vitest-environment node
// The web app keeps one token file (src/styles/tokens.css). It carries the design
// reference (docs/design-reference/tokens.css) unchanged, and the build-time places
// that cannot read CSS custom properties (manifest, theme-color) read it too.
import { readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

import { readTokens, themeColours } from './design-tokens.ts'

const reference = readFileSync(
  new URL('../../docs/design-reference/tokens.css', import.meta.url),
  'utf8',
)

it('carries every design reference token unchanged, in light, dark and reduced motion', () => {
  const ref = readTokens(reference)
  const app = readTokens()
  expect(Object.keys(ref.light).length).toBeGreaterThan(40)
  expect(app.light).toMatchObject(ref.light)
  expect(app.dark).toMatchObject(ref.dark)
  expect(app.reducedMotion).toMatchObject(ref.reducedMotion)
})

it('gives the theme colours of each scheme from the background token', () => {
  // docs/design-reference/README.md: warm paper #F6F3EE light, #161513 dark.
  expect(themeColours()).toEqual({ light: '#F6F3EE', dark: '#161513' })
})
