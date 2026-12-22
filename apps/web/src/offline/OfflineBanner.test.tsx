// The offline indicator (#33): a banner under the screen's header while the
// phone is offline, a brief back-online moment on reconnect, and a polite
// live region so a screen reader hears each change (docs/spec/design-brief.md
// 3 and 8, docs/design-handoff/BRIEF.md "Offline").
import { onlineManager } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ANNOUNCE_DELAY_MS, BACK_ONLINE_MS, OfflineBanner } from './OfflineBanner.tsx'

beforeEach(() => {
  vi.useFakeTimers()
  onlineManager.setOnline(true)
})
afterEach(() => {
  vi.useRealTimers()
  onlineManager.setOnline(true)
})

function go(online: boolean) {
  act(() => onlineManager.setOnline(online))
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

/** The live region; it is in the page before anything changes, so changes are announced. */
function region() {
  return screen.getByRole('status')
}

it('shows nothing while online, but keeps the live region in the page', () => {
  render(<OfflineBanner />)
  expect(region().textContent).toBe('')
})

it('says the phone is offline when the connection drops', () => {
  render(<OfflineBanner />)
  go(false)
  expect(region().textContent).toBe("You're offline")
})

it('says it is back online for a moment on reconnect, then goes', () => {
  render(<OfflineBanner />)
  go(false)
  go(true)
  expect(region().textContent).toBe('Back online')

  advance(BACK_ONLINE_MS - 1)
  expect(region().textContent).toBe('Back online')
  advance(1)
  expect(region().textContent).toBe('')
})

it('announces offline on a screen opened offline: the words arrive in a region already in the page', () => {
  onlineManager.setOnline(false)
  render(<OfflineBanner />)
  expect(region().textContent).toBe('')
  advance(ANNOUNCE_DELAY_MS)
  expect(region().textContent).toBe("You're offline")
})

it('goes back to offline if the connection drops again during the moment, and stays', () => {
  render(<OfflineBanner />)
  go(false)
  go(true)
  advance(BACK_ONLINE_MS / 2)
  go(false)
  expect(region().textContent).toBe("You're offline")

  advance(BACK_ONLINE_MS * 2)
  expect(region().textContent).toBe("You're offline")
})

it('times a flapping connection from the last reconnect', () => {
  render(<OfflineBanner />)
  go(false)
  go(true)
  advance(BACK_ONLINE_MS - 100)
  go(false)
  go(true)
  advance(BACK_ONLINE_MS - 1)
  expect(region().textContent).toBe('Back online')
  advance(1)
  expect(region().textContent).toBe('')
})

it("says the screen's own words when it has them", () => {
  render(<OfflineBanner offline="Offline · 3 ticks saved on this phone" backOnline="Synced" />)
  go(false)
  expect(region().textContent).toBe('Offline · 3 ticks saved on this phone')
  go(true)
  expect(region().textContent).toBe('Synced')
})

it('keeps the moment brief', () => {
  expect(BACK_ONLINE_MS).toBeGreaterThanOrEqual(2000)
  expect(BACK_ONLINE_MS).toBeLessThanOrEqual(4000)
})
