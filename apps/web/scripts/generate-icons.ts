// Regenerates the app icons from the tokens: `pnpm icons` in apps/web. Writes
// the SVG sources (app-icons.ts) and renders each bitmap from them in headless
// Chromium (Playwright's, already a dev dependency), then encodes it here with
// no metadata chunks. The same Chromium version gives the same pixels; another
// version may anti-alias the edges slightly differently. Commit what it writes.
import { writeFileSync } from 'node:fs'

import { chromium } from '@playwright/test'

import { BITMAPS, iconSources } from '../app-icons.ts'
import { readTokens } from '../design-tokens.ts'
import { encodeIco, encodePng } from '../png.ts'

const publicDir = new URL('../public/', import.meta.url)
const sources = iconSources(readTokens())

for (const [path, svg] of Object.entries(sources)) {
  writeFileSync(new URL(path, publicDir), svg)
  console.log(`wrote public/${path}`)
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const bitmap of BITMAPS) {
    const svg = sources[bitmap.source]
    if (!svg) throw new Error(`no source ${bitmap.source}`)
    const rgba = await page.evaluate(
      async ({ svg, size }) => {
        const image = new Image()
        image.src = `data:image/svg+xml;base64,${btoa(svg)}`
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const context = canvas.getContext('2d')
        if (!context) throw new Error('no 2d canvas')
        context.drawImage(image, 0, 0, size, size)
        return Array.from(context.getImageData(0, 0, size, size).data)
      },
      { svg, size: bitmap.size },
    )
    const png = encodePng(bitmap.size, bitmap.size, Uint8Array.from(rgba))
    writeFileSync(new URL(bitmap.path, publicDir), bitmap.format === 'ico' ? encodeIco(png) : png)
    console.log(`wrote public/${bitmap.path}`)
  }
} finally {
  await browser.close()
}
