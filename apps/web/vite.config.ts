import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

import { themeColours } from './design-tokens.ts'
import { manifest } from './manifest.ts'

/** The theme-color meta tags, one per scheme, from the app's token file. */
function themeColorMeta(): Plugin {
  const colours = themeColours()
  return {
    name: 'finders-eaters:theme-color',
    transformIndexHtml: () =>
      (['light', 'dark'] as const).map((scheme) => ({
        tag: 'meta',
        attrs: {
          name: 'theme-color',
          content: colours[scheme],
          media: `(prefers-color-scheme: ${scheme})`,
        },
        injectTo: 'head',
      })),
  }
}

export default defineConfig({
  plugins: [
    react(),
    themeColorMeta(),
    // Hand-written worker (src/sw/sw.ts) with the precache list injected; the
    // page registers it itself (src/offline/register-service-worker.ts).
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'sw.ts',
      injectRegister: false,
      manifest,
      manifestFilename: 'manifest.webmanifest',
      injectManifest: { globPatterns: ['**/*.{js,css,html,png,svg,ico,webmanifest,woff2}'] },
    }),
  ],
  server: {
    // In dev, the API lives on the Fastify server.
    proxy: {
      '/api': 'http://localhost:8080',
      '/health': 'http://localhost:8080',
    },
  },
})
