// @vitest-environment node
// The app icons are made from the tokens (decision D4), so a restyle is a token
// change and a rerun of `pnpm icons`. These tests fail when the checked-in
// icons no longer match the tokens, and check the art against the rules each
// platform sets for it.
import { readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

import { iconSources } from './app-icons.ts'
import { readTokens } from './design-tokens.ts'
import { readIcon } from './png.ts'

const file = (path: string) => readFileSync(new URL(`./public/${path}`, import.meta.url))

// The icons draw the light scheme's accent and background, so after a token
// change and `pnpm icons` these tests still pass.
const tokens = readTokens().light
const ACCENT = tokens['color-accent']?.toUpperCase()
const PAPER = tokens['color-bg']?.toUpperCase()

it('keeps the checked-in SVG sources in step with the tokens', () => {
  for (const [path, svg] of Object.entries(iconSources(readTokens()))) {
    expect(file(path).toString('utf8'), `${path} is stale: run pnpm icons`).toBe(svg)
  }
})

it('draws a paper-coloured mark on the accent colour, in every bitmap', () => {
  for (const path of [
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/icon-maskable-512.png',
    'icons/apple-touch-icon-180.png',
    'favicon.ico',
  ]) {
    const icon = readIcon(file(path))
    const centre = Math.floor(icon.width / 2)
    // Between the edge and the mark: the plate's rim sits a third of the way in.
    const field = Math.floor(icon.width * 0.15)
    expect(icon.colourAt(centre, field), `${path} field`).toBe(ACCENT)
    expect(icon.colourAt(centre, Math.floor(icon.width * 0.3)), `${path} mark`).toBe(PAPER)
  }
})

it('keeps the maskable mark inside the safe zone, the central circle of 80 percent', () => {
  const icon = readIcon(file('icons/icon-maskable-512.png'))
  const radius = 0.4 * icon.width
  const outside: string[] = []
  for (let y = 0; y < icon.height; y++) {
    for (let x = 0; x < icon.width; x++) {
      const inSafeZone = Math.hypot(x + 0.5 - icon.width / 2, y + 0.5 - icon.height / 2) < radius
      if (!inSafeZone && icon.colourAt(x, y) !== ACCENT) outside.push(`${x},${y}`)
    }
  }
  expect(outside).toEqual([])
})
