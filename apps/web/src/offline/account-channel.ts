// How the app's open windows tell each other who is signed in (decision D16,
// #129). They share one session cookie, so a sign-in or sign-out in one
// changes whose session every other window sends with. The offline queue
// listens, so a window never sends one account's queued change as another.
//
// BroadcastChannel where the browser has it; elsewhere (iPhones before iOS
// 15.4) a localStorage key that is written and removed at once, whose
// `storage` events reach the other windows of the origin. Neither transport
// tells the window that posted, and nothing is left stored.

export type AccountMessage =
  /** The server confirmed that this user is signed in on this device. */
  | { type: 'signed-in'; userId: string }
  /** This device signed out: no one is signed in. */
  | { type: 'signed-out' }

export interface AccountChannel {
  /** Tells every other window of the app; never this one. */
  post(message: AccountMessage): void
  subscribe(listener: (message: AccountMessage) => void): () => void
  close(): void
}

/** The browser as the channel uses it; tests pass their own. */
export interface ChannelEnvironment {
  BroadcastChannel?: typeof BroadcastChannel | undefined
  window: Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & {
    localStorage: Pick<Storage, 'setItem' | 'removeItem'>
  }
}

function browserEnvironment(): ChannelEnvironment {
  return {
    BroadcastChannel: typeof BroadcastChannel === 'function' ? BroadcastChannel : undefined,
    window,
  }
}

/** A message from another window, if it is one; anything else is ignored. */
function readMessage(data: unknown): AccountMessage | undefined {
  const m = data as { type?: unknown; userId?: unknown } | null
  if (m?.type === 'signed-out') return { type: 'signed-out' }
  if (m?.type === 'signed-in' && typeof m.userId === 'string') {
    return { type: 'signed-in', userId: m.userId }
  }
  return undefined
}

/**
 * Different for every message from any window. Not crypto.randomUUID: it
 * arrived with BroadcastChannel (iOS 15.4), so the fallback never has it.
 */
let sent = 0
const nonce = () => `${(sent += 1)}-${Math.random().toString(36).slice(2)}`

export function openAccountChannel(
  name: string,
  env: ChannelEnvironment = browserEnvironment(),
): AccountChannel {
  const listeners = new Set<(message: AccountMessage) => void>()
  const deliver = (data: unknown) => {
    const message = readMessage(data)
    if (message) listeners.forEach((listener) => listener(message))
  }
  const subscribe = (listener: (message: AccountMessage) => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }

  if (env.BroadcastChannel) {
    const channel = new env.BroadcastChannel(name)
    channel.addEventListener('message', (event) => deliver(event.data))
    return {
      // A channel closed under the window (or a message it cannot clone)
      // throws; the other windows then hear nothing, and this one carries on.
      post: (message) => {
        try {
          channel.postMessage(message)
        } catch (error) {
          console.warn('Could not tell the other windows:', error)
        }
      },
      subscribe,
      close: () => {
        listeners.clear()
        channel.close()
      },
    }
  }

  const onStorage = (event: Event) => {
    const { key, newValue } = event as StorageEvent
    // The removal that follows each message arrives as a null value.
    if (key !== name || newValue === null) return
    try {
      deliver(JSON.parse(newValue))
    } catch {
      // Not a message.
    }
  }
  env.window.addEventListener('storage', onStorage)
  return {
    post: (message) => {
      // Storage can refuse a write (private mode on older Safari, storage
      // full); the other windows then hear nothing, as with no channel at all.
      try {
        const { localStorage } = env.window
        // A fresh value every time, since writing the value a key already
        // holds tells no one: the removal below may fail and leave it.
        localStorage.setItem(name, JSON.stringify({ ...message, nonce: nonce() }))
        try {
          localStorage.removeItem(name)
        } catch (error) {
          console.warn('Could not clear the message to the other windows:', error)
        }
      } catch (error) {
        console.warn('Could not tell the other windows:', error)
      }
    },
    subscribe,
    close: () => {
      listeners.clear()
      env.window.removeEventListener('storage', onStorage)
    },
  }
}
