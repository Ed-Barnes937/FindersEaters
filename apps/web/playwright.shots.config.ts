// Screenshots for the visual gate of a UI ticket, judged by eye, not asserted:
// `pnpm shots` with SHOTS_DIR set to where the PNGs go. The same production
// server as the end-to-end run, at the 390 px viewport, in Chromium and
// WebKit. CI does not run it: its files are `*.shots.ts`, which the
// end-to-end config does not match.
import { defineConfig, devices } from '@playwright/test'

import e2e from './playwright.config.ts'

const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true }

export default defineConfig({
  ...e2e,
  testDir: 'e2e/shots',
  testMatch: '**/*.shots.ts',
  reporter: 'list',
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...phone, isMobile: true } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], ...phone, isMobile: true } },
  ],
})
