// Windows of the app tell each other who is signed in (decision D16, #129):
// BroadcastChannel where the browser has it, storage events where it does not.
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  openAccountChannel,
  type AccountChannel,
  type AccountMessage,
  type ChannelEnvironment,
} from './account-channel.ts'

/**
 * One origin's localStorage as browsers share it between windows: a change
 * fires a `storage` event in every other window of the origin, never in the
 * one that made it.
 */
function fakeOrigin() {
  const items = new Map<string, string>()
  const windows: EventTarget[] = []
  return {
    items,
    openWindow(): ChannelEnvironment['window'] {
      const target = new EventTarget()
      windows.push(target)
      const announce = (key: string, newValue: string | null) => {
        for (const other of windows) {
          if (other === target) continue
          setTimeout(() => other.dispatchEvent(new StorageEvent('storage', { key, newValue })), 0)
        }
      }
      const localStorage = {
        // As in browsers, writing the value a key already holds fires nothing.
        setItem(key: string, value: string) {
          if (items.get(key) === value) return
          items.set(key, value)
          announce(key, value)
        },
        removeItem(key: string) {
          if (!items.has(key)) return
          items.delete(key)
          announce(key, null)
        },
      }
      return Object.assign(target, { localStorage })
    },
  }
}

const opened: AccountChannel[] = []
afterEach(() => {
  opened.splice(0).forEach((channel) => channel.close())
})

/** A window's end of the channel, with what it has heard. */
function windowOn(name: string, env: ChannelEnvironment) {
  const channel = openAccountChannel(name, env)
  opened.push(channel)
  const heard: AccountMessage[] = []
  channel.subscribe((message) => heard.push(message))
  return { channel, heard }
}

const transports: [string, () => () => ChannelEnvironment][] = [
  ['BroadcastChannel', () => () => ({ BroadcastChannel, window: fakeOrigin().openWindow() })],
  [
    'storage events (no BroadcastChannel, as on an older iPhone)',
    () => {
      const origin = fakeOrigin()
      return () => ({ BroadcastChannel: undefined, window: origin.openWindow() })
    },
  ],
]

describe.each(transports)('the account channel over %s', (_, sameOrigin) => {
  it('tells every other window who signed in, and not the window that said it', async () => {
    const openWindow = sameOrigin()
    const a = windowOn('fe-1', openWindow())
    const b = windowOn('fe-1', openWindow())
    const c = windowOn('fe-1', openWindow())

    a.channel.post({ type: 'signed-in', userId: 'bob' })

    await vi.waitFor(() => expect(b.heard).toEqual([{ type: 'signed-in', userId: 'bob' }]))
    await vi.waitFor(() => expect(c.heard).toEqual([{ type: 'signed-in', userId: 'bob' }]))
    // A later message reaches the first window, so its own would have by now.
    b.channel.post({ type: 'signed-out' })
    await vi.waitFor(() => expect(a.heard).toEqual([{ type: 'signed-out' }]))
  })

  it('passes on the same message twice, and a sign-out', async () => {
    const openWindow = sameOrigin()
    const a = windowOn('fe-2', openWindow())
    const b = windowOn('fe-2', openWindow())

    a.channel.post({ type: 'signed-in', userId: 'bob' })
    a.channel.post({ type: 'signed-in', userId: 'bob' })
    a.channel.post({ type: 'signed-out' })

    await vi.waitFor(() =>
      expect(b.heard).toEqual([
        { type: 'signed-in', userId: 'bob' },
        { type: 'signed-in', userId: 'bob' },
        { type: 'signed-out' },
      ]),
    )
  })

  it('keeps apart channels of different names', async () => {
    const openWindow = sameOrigin()
    const a = windowOn('fe-3', openWindow())
    const other = windowOn('fe-3-other', openWindow())
    const otherPoster = windowOn('fe-3-other', openWindow())

    a.channel.post({ type: 'signed-out' })
    otherPoster.channel.post({ type: 'signed-in', userId: 'carol' })

    await vi.waitFor(() => expect(other.heard).toEqual([{ type: 'signed-in', userId: 'carol' }]))
  })

  it('stops telling a listener once it unsubscribes, or once its window closes the channel', async () => {
    const openWindow = sameOrigin()
    const a = windowOn('fe-4', openWindow())
    const b = openAccountChannel('fe-4', openWindow())
    opened.push(b)
    const heard: AccountMessage[] = []
    const unsubscribe = b.subscribe((message) => heard.push(message))
    const stillListening: AccountMessage[] = []
    b.subscribe((message) => stillListening.push(message))
    const c = windowOn('fe-4', openWindow())
    const d = windowOn('fe-4', openWindow()) // opened after c, so told after it

    unsubscribe()
    c.channel.close()
    a.channel.post({ type: 'signed-out' })

    // The same message reached the window's other listener and a later window.
    await vi.waitFor(() => expect(stillListening).toEqual([{ type: 'signed-out' }]))
    await vi.waitFor(() => expect(d.heard).toEqual([{ type: 'signed-out' }]))
    expect(heard).toEqual([])
    expect(c.heard).toEqual([])
  })
})

describe('over BroadcastChannel', () => {
  it('does not throw where the channel refuses a message (closed under it)', () => {
    class ClosedChannel extends BroadcastChannel {
      override postMessage(): void {
        throw new DOMException('BroadcastChannel is closed.', 'InvalidStateError')
      }
    }
    const a = openAccountChannel('fe-8', {
      BroadcastChannel: ClosedChannel,
      window: fakeOrigin().openWindow(),
    })
    opened.push(a)

    expect(() => a.post({ type: 'signed-out' })).not.toThrow()
  })
})

describe('the storage-event fallback', () => {
  it('leaves nothing in localStorage', async () => {
    const origin = fakeOrigin()
    const a = windowOn('fe-5', { window: origin.openWindow() })
    const b = windowOn('fe-5', { window: origin.openWindow() })

    a.channel.post({ type: 'signed-in', userId: 'bob' })

    await vi.waitFor(() => expect(b.heard).toHaveLength(1))
    expect(origin.items.size).toBe(0)
  })

  it('ignores storage events for other keys and values it cannot read', async () => {
    const origin = fakeOrigin()
    const b = windowOn('fe-6', { window: origin.openWindow() })
    const other = origin.openWindow()

    other.localStorage.setItem('something-else', JSON.stringify({ type: 'signed-out' }))
    other.localStorage.setItem('fe-6', 'not json')
    other.localStorage.setItem('fe-6', JSON.stringify({ type: 'sign-in', userId: 'bob' }))
    other.localStorage.setItem('fe-6', JSON.stringify({ type: 'signed-in', userId: 42 }))
    other.localStorage.setItem('fe-6', JSON.stringify({ type: 'signed-out' })) // told after the rest

    await vi.waitFor(() => expect(b.heard).toEqual([{ type: 'signed-out' }]))
  })

  it('passes on the same message twice even where storage cannot remove the key', async () => {
    const origin = fakeOrigin()
    const stuck = origin.openWindow()
    stuck.localStorage.removeItem = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    }
    const a = windowOn('fe-9', { window: stuck })
    const b = windowOn('fe-9', { window: origin.openWindow() })

    a.channel.post({ type: 'signed-in', userId: 'bob' })
    a.channel.post({ type: 'signed-in', userId: 'bob' })

    await vi.waitFor(() =>
      expect(b.heard).toEqual([
        { type: 'signed-in', userId: 'bob' },
        { type: 'signed-in', userId: 'bob' },
      ]),
    )
  })

  it('does not throw where storage refuses writes (Safari private mode, storage full)', () => {
    const window = Object.assign(new EventTarget(), {
      localStorage: {
        setItem() {
          throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
        },
        removeItem() {},
      },
    })
    const a = openAccountChannel('fe-7', { window })
    opened.push(a)

    expect(() => a.post({ type: 'signed-out' })).not.toThrow()
  })
})
