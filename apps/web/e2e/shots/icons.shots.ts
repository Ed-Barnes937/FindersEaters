// The app icons (#33) as the running app serves them, on the app's own light
// and dark backgrounds: the favicon at tab sizes, the 192 and 512 manifest
// icons, the maskable icon with its safe zone and under a circle mask, and the
// apple-touch-icon under iOS's rounded corners. A browser tab is not in a page
// screenshot, so the favicon is shown on the sheet instead.
// Files: icons-sheet-<theme>-<engine>.png.
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

const dir = process.env.SHOTS_DIR ?? 'test-results/shots'

/** [label, src, css size, extra style] */
const tiles: [string, string, number, string][] = [
  ['favicon.ico 16', '/favicon.ico', 16, ''],
  ['favicon.ico 32', '/favicon.ico', 32, ''],
  ['icon.svg 32', '/icons/icon.svg', 32, ''],
  ['any 192', '/icons/icon-192.png', 96, ''],
  ['apple-touch 180, iOS corners', '/icons/apple-touch-icon-180.png', 90, 'border-radius: 22.5%'],
  ['any 512', '/icons/icon-512.png', 128, ''],
  ['maskable 512, safe zone', '/icons/icon-maskable-512.png', 128, 'safe-zone'],
  ['maskable 512, circle mask', '/icons/icon-maskable-512.png', 128, 'border-radius: 50%'],
]

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme })

    test('icon sheet', async ({ page, browserName }) => {
      await page.goto('/sign-in')
      await expect(page.getByRole('heading', { level: 1, name: 'Finders Eaters' })).toBeVisible()
      // The sheet covers the app page, so the app's token stylesheet colours it.
      await page.evaluate((tiles) => {
        const sheet = document.createElement('div')
        sheet.style.cssText =
          'position:fixed;inset:0;overflow:auto;display:flex;flex-wrap:wrap;gap:24px;' +
          'align-items:flex-end;padding:24px;background:var(--color-bg);color:var(--color-text);' +
          'font:14px/1.3 system-ui'
        for (const [label, src, size, style] of tiles) {
          const tile = document.createElement('figure')
          tile.style.cssText = 'margin:0;display:grid;gap:6px;justify-items:start'
          const frame = document.createElement('div')
          frame.style.cssText = `position:relative;width:${size}px;height:${size}px`
          const img = document.createElement('img')
          img.src = src
          img.width = size
          img.height = size
          img.style.cssText = `display:block;${style === 'safe-zone' ? '' : style}`
          frame.append(img)
          if (style === 'safe-zone') {
            const zone = document.createElement('div')
            zone.style.cssText =
              'position:absolute;inset:10%;border-radius:50%;border:2px dashed var(--color-focus)'
            frame.append(zone)
          }
          const caption = document.createElement('figcaption')
          caption.textContent = label
          tile.append(frame, caption)
          sheet.append(tile)
        }
        document.body.append(sheet)
      }, tiles)
      await expect
        .poll(() =>
          page.evaluate(() =>
            [...document.images].every((img) => img.complete && img.naturalWidth > 0),
          ),
        )
        .toBe(true)
      await page.screenshot({
        path: join(dir, `icons-sheet-${theme}-${browserName}.png`),
        animations: 'disabled',
      })
    })
  })
}
