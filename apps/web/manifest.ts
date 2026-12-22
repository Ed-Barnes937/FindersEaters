// The web app manifest (docs/spec/v0.1.md section 4). Colours are the light
// `--color-bg` read from the app's token file at build time (a manifest has no
// dark variant). The icons are drawn from the tokens too: app-icons.ts, and
// `pnpm icons` to regenerate them.
import type { ManifestOptions } from 'vite-plugin-pwa'

import { themeColours } from './design-tokens.ts'

const BG = themeColours().light

export const manifest: Partial<ManifestOptions> = {
  // The start URL resolved against the origin: installs keep their identity if
  // start_url ever changes.
  id: '/',
  name: 'Finders Eaters',
  short_name: 'Finders Eaters',
  lang: 'en-GB',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: BG,
  theme_color: BG,
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    {
      src: '/icons/icon-maskable-512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
}
