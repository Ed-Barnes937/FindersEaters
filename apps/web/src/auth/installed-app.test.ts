// On iPhone the Home Screen app and Safari do not share a sign-in, so the
// sign-in screen says so when it is open in the browser (docs/spec/auth.md
// section 3).
import { expect, it } from 'vitest'

import { inIosBrowserNotInstalledApp } from './installed-app.ts'

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
const IPAD_DESKTOP_MODE =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15'
const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

const notStandalone = () => false
const standaloneDisplay = () => true

it('is true in iPhone Safari', () => {
  expect(
    inIosBrowserNotInstalledApp(
      { userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false },
      notStandalone,
    ),
  ).toBe(true)
})

it('is true on an iPad that asks for desktop sites', () => {
  expect(
    inIosBrowserNotInstalledApp(
      { userAgent: IPAD_DESKTOP_MODE, maxTouchPoints: 5, standalone: false },
      notStandalone,
    ),
  ).toBe(true)
})

it('is false in the installed app', () => {
  expect(
    inIosBrowserNotInstalledApp(
      { userAgent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: true },
      standaloneDisplay,
    ),
  ).toBe(false)
})

it('is false on a Mac, and on Android where the browser shares the sign-in', () => {
  expect(
    inIosBrowserNotInstalledApp({ userAgent: IPAD_DESKTOP_MODE, maxTouchPoints: 0 }, notStandalone),
  ).toBe(false)
  expect(
    inIosBrowserNotInstalledApp({ userAgent: ANDROID_CHROME, maxTouchPoints: 5 }, notStandalone),
  ).toBe(false)
})
