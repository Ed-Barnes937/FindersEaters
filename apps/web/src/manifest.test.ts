// @vitest-environment node
// The web manifest and the page head make the app installable on Android
// Chrome and iPhone Safari (docs/spec/v0.1.md section 4, #33). Colours come
// from the design tokens (docs/design-reference/tokens.css), not from a second
// copy that can drift, and every icon they name is in `public` at the size and
// type they declare.
import { readFileSync } from 'node:fs'

import { expect, it } from 'vitest'

import { manifest } from '../manifest.ts'
import { readIcon } from '../png.ts'

const tokens = readFileSync(
  new URL('../../../docs/design-reference/tokens.css', import.meta.url),
  'utf8',
)
const light = tokens.slice(0, tokens.indexOf('@media'))
const token = (name: string) => new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`).exec(light)?.[1]

const publicFile = (src: string) => readFileSync(new URL(`../public${src}`, import.meta.url))
const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

/** The `<link>` tags of index.html with the given rel, as attribute maps. */
function links(rel: string): Record<string, string>[] {
  return [...indexHtml.matchAll(/<link\b([^>]*)>/g)]
    .map(([, attrs]) =>
      Object.fromEntries([...attrs!.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, k, v]) => [k!, v!])),
    )
    .filter((attrs) => attrs.rel === rel)
}

it('installs as a standalone app coloured from the tokens', () => {
  expect(manifest.display).toBe('standalone')
  expect(manifest.background_color?.toLowerCase()).toBe(token('color-bg')?.toLowerCase())
  expect(manifest.theme_color?.toLowerCase()).toBe(token('color-bg')?.toLowerCase())
  expect(manifest.start_url).toBe('/')
  expect(manifest.scope).toBe('/')
})

it('names the app and gives it a stable identity', () => {
  expect(manifest.name).toBe('Finders Eaters')
  expect(manifest.short_name).toBe('Finders Eaters')
  expect(manifest.id).toBe('/')
})

it('has 192 and 512 px icons for any context and a maskable 512', () => {
  const icons = manifest.icons ?? []
  const purposes = (i: (typeof icons)[number]) =>
    typeof i.purpose === 'string' ? i.purpose.split(' ') : (i.purpose ?? ['any'])
  const any = icons.filter((i) => purposes(i).includes('any'))
  expect(any.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
  const maskable = icons.filter((i) => purposes(i).includes('maskable'))
  expect(maskable.map((i) => i.sizes)).toContain('512x512')
})

it('ships every manifest icon at the size and type it declares', () => {
  for (const icon of manifest.icons ?? []) {
    const file = readIcon(publicFile(icon.src))
    expect(`${file.type} ${file.width}x${file.height}`, icon.src).toBe(`${icon.type} ${icon.sizes}`)
  }
})

it('fills maskable icons edge to edge, so a launcher mask never shows a gap', () => {
  for (const icon of (manifest.icons ?? []).filter((i) => i.purpose === 'maskable')) {
    expect(readIcon(publicFile(icon.src)).opaque, icon.src).toBe(true)
  }
})

it('links an opaque 180 px apple-touch-icon for the iPhone home screen', () => {
  const [touch, ...rest] = links('apple-touch-icon')
  expect(rest).toEqual([])
  const file = readIcon(publicFile(touch!.href!))
  expect(file).toMatchObject({ type: 'image/png', width: 180, height: 180, opaque: true })
})

it('links an SVG favicon with a 32 px fallback, each the type it declares', () => {
  const icons = links('icon')
  expect(icons).toHaveLength(2)
  const svg = icons.find((l) => l.type === 'image/svg+xml')!
  expect(publicFile(svg.href!).toString('utf8')).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"/)
  // No type on the ICO link: browsers disagree on its name, and all read it.
  const ico = icons.find((l) => l.href === '/favicon.ico')!
  expect(ico).toEqual({ rel: 'icon', href: '/favicon.ico', sizes: '32x32' })
  expect(readIcon(publicFile(ico.href!))).toMatchObject({
    type: 'image/x-icon',
    width: 32,
    height: 32,
  })
})

it('names the app on the iPhone home screen as the manifest does', () => {
  expect(indexHtml).toContain('<meta name="apple-mobile-web-app-title" content="Finders Eaters" />')
})
