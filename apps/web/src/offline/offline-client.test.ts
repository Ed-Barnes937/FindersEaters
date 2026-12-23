// The shared offline plumbing (docs/spec/v0.1.md section 4, auth.md section 6):
// mutations persist and pause offline, survive a reload and replay on
// reconnect; signing out clears the persisted cache and queue.
import 'fake-indexeddb/auto'

import { onlineManager } from '@tanstack/react-query'
import { persistQueryClient, type Persister } from '@tanstack/react-query-persist-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { openAccountChannel, type AccountChannel } from './account-channel.ts'
import { clearOfflineState, createOfflineClient } from './offline-client.ts'

const KEY = ['probe']

let sent: unknown[]
beforeEach(() => {
  sent = []
  onlineManager.setOnline(true)
  indexedDB = new IDBFactory()
})

/**
 * The app as main.tsx wires it: restore, persist every change, resume the
 * restored queue, and confirm who is signed in (`as`; null leaves it unknown,
 * as when the app opens offline).
 */
async function app(
  name: string,
  probe?: (vars: unknown) => Promise<unknown>,
  { as = 'ann', channel }: { as?: string | null; channel?: AccountChannel } = {},
) {
  let retries = 0
  const client = createOfflineClient({
    dbName: name,
    ...(channel && { channel }),
    // A tiny backoff so the retry tests are quick, counted so a test can wait for a retry.
    retryDelay: () => {
      retries += 1
      return 1
    },
    mutations: {
      probe:
        probe ??
        ((vars) => {
          sent.push(vars)
          return Promise.resolve()
        }),
    },
  })
  const [stopPersisting, restored] = persistQueryClient({
    queryClient: client.queryClient,
    ...client.persistOptions,
  })
  client.queryClient.mount() // what QueryClientProvider does: resume on reconnect
  await restored // the subscription starts once the restore settles
  void client.queryClient.resumePausedMutations()
  if (as !== null) await client.signedInAs(as)
  return { ...client, stopPersisting, retries: () => retries }
}

/** Makes a change; `settled` resolves once it is sent or given up for good. */
function queue(client: { queryClient: import('@tanstack/react-query').QueryClient }, vars: object) {
  const { queryClient } = client
  const mutation = queryClient.getMutationCache().build(queryClient, { mutationKey: KEY })
  const settled = mutation.execute(vars).then(
    () => undefined,
    () => undefined,
  )
  return { mutation, settled }
}

/**
 * Lets a retry run once `retries()` shows its backoff (1 ms in these tests)
 * was scheduled: that timer was set first, so it fires before this one.
 */
const afterBackoff = () => new Promise((resolve) => setTimeout(resolve, 1))

/** Holds a window's writes to IndexedDB until `release` is called. */
function holdSaves(persister: Persister) {
  const save = persister.persistClient.bind(persister)
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  persister.persistClient = async (client) => {
    await held
    await save(client)
  }
  return release
}

const unauthorized = () => Promise.reject(Object.assign(new Error('Unauthorized'), { status: 401 }))

async function persistedQueue(persister: Persister) {
  const restored = (await persister.restoreClient()) as
    { clientState: { mutations: { state: { variables: unknown } }[] } } | undefined
  return restored?.clientState.mutations.map((m) => m.state.variables) ?? []
}

describe('the session ends while changes are queued (auth.md section 6)', () => {
  it('pauses on UNAUTHORIZED instead of failing: the changes stay queued and the app is told once', async () => {
    const events: unknown[] = []
    const ann = await app('u1', unauthorized)
    ann.subscribe((e) => events.push(e))

    queue(ann, { n: 1 })
    queue(ann, { n: 2 })

    await vi.waitFor(() => expect(events).toEqual([{ type: 'unauthorized' }]))
    await vi.waitFor(async () =>
      expect(await persistedQueue(ann.persister)).toEqual([{ n: 1 }, { n: 2 }]),
    )
    expect(
      ann.queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state.status),
    ).toEqual(['pending', 'pending'])
    expect(events).toEqual([{ type: 'unauthorized' }])
  })

  /** The server as the queue meets it: who holds the session, and what it received as whom. */
  function server(initial: string | null) {
    const state = { session: initial, received: [] as { as: string; vars: unknown }[] }
    const probe = (vars: unknown) => {
      if (state.session === null) return unauthorized()
      state.received.push({ as: state.session, vars })
      return Promise.resolve()
    }
    return { state, probe }
  }

  it('replays the queue once when the same user signs in again', async () => {
    const { state, probe } = server('ann')
    const ann = await app('u2', probe)
    const events: unknown[] = []
    ann.subscribe((e) => events.push(e))
    state.session = null // the session ends

    queue(ann, { n: 1 })
    await vi.waitFor(() => expect(events).toEqual([{ type: 'unauthorized' }]))
    state.session = 'ann'
    await ann.signedInAs('ann')

    await vi.waitFor(() => expect(state.received).toEqual([{ as: 'ann', vars: { n: 1 } }]))
    await vi.waitFor(async () => expect(await persistedQueue(ann.persister)).toEqual([]))
    expect(state.received).toHaveLength(1)
    expect(events).toEqual([{ type: 'unauthorized' }])
  })

  it('discards the queue and says how many when a different user signs in, sending nothing as them', async () => {
    const { state, probe } = server('ann')
    const client = await app('u3', probe)
    const events: unknown[] = []
    client.subscribe((e) => events.push(e))
    client.queryClient.setQueryData(['recipes'], ["Ann's library"])
    state.session = null

    queue(client, { n: 1 })
    queue(client, { n: 2 })
    await vi.waitFor(() => expect(events).toEqual([{ type: 'unauthorized' }]))
    state.session = 'bob'
    await client.signedInAs('bob')

    expect(events).toEqual([{ type: 'unauthorized' }, { type: 'discarded', count: 2 }])
    expect(await persistedQueue(client.persister)).toEqual([])
    expect(client.queryClient.getQueryData(['recipes'])).toBeUndefined()
    // Bob's own changes go through; Ann's never do.
    queue(client, { n: 3 })
    await vi.waitFor(() => expect(state.received).toEqual([{ as: 'bob', vars: { n: 3 } }]))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.received).toEqual([{ as: 'bob', vars: { n: 3 } }])
  })

  it("after a reload, sends nothing until the server confirms who is signed in, and never another account's changes", async () => {
    const { state, probe } = server('ann')
    const first = await app('u4', probe)
    onlineManager.setOnline(false)
    queue(first, { n: 1 })
    await vi.waitFor(async () => expect(await persistedQueue(first.persister)).toEqual([{ n: 1 }]))
    first.stopPersisting() // the page goes away
    first.queryClient.clear()

    // Bob signed in somewhere the queue did not see: the session is his.
    state.session = 'bob'
    onlineManager.setOnline(true)
    const second = await app('u4', probe, { as: null }) // the session check has not answered
    const events: unknown[] = []
    second.subscribe((e) => events.push(e))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.received).toEqual([])

    await second.signedInAs('bob')

    expect(events).toEqual([{ type: 'discarded', count: 1 }])
    expect(await persistedQueue(second.persister)).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.received).toEqual([])
  })

  it('after an offline gap, sends nothing until the server confirms who is signed in again', async () => {
    const { state, probe } = server('ann')
    const ann = await app('u6', probe)
    onlineManager.setOnline(false)
    queue(ann, { n: 1 })
    // Another tab sharing the cookies signed Bob in meanwhile.
    state.session = 'bob'
    onlineManager.setOnline(true)

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.received).toEqual([])
    const events: unknown[] = []
    ann.subscribe((e) => events.push(e))
    await ann.signedInAs('bob')

    expect(events).toEqual([{ type: 'discarded', count: 1 }])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.received).toEqual([])
  })

  it('after the page was out of sight, sends nothing until the server confirms who is signed in again', async () => {
    const { state, probe } = server('ann')
    const ann = await app('u7', probe)
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    visibility.mockRestore()

    queue(ann, { n: 1 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.received).toEqual([])
    await ann.signedInAs('ann')

    await vi.waitFor(() => expect(state.received).toEqual([{ as: 'ann', vars: { n: 1 } }]))
  })

  it('after a reload, replays once when the server confirms the same user', async () => {
    const { state, probe } = server('ann')
    const first = await app('u5', probe)
    onlineManager.setOnline(false)
    queue(first, { n: 1 })
    await vi.waitFor(async () => expect(await persistedQueue(first.persister)).toEqual([{ n: 1 }]))
    first.stopPersisting()
    first.queryClient.clear()

    onlineManager.setOnline(true)
    const second = await app('u5', probe, { as: null })
    await second.signedInAs('ann')

    await vi.waitFor(() => expect(state.received).toEqual([{ as: 'ann', vars: { n: 1 } }]))
  })
})

describe('two windows of the app share one session (decision D16, #129)', () => {
  /** The server as both windows meet it: one session cookie between them. */
  function server(initial: string | null) {
    const state = { session: initial, received: [] as { as: string; vars: unknown }[] }
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    /** The first request hangs until released, then fails as a dropped connection does. */
    let first = true
    const probe = async (vars: unknown) => {
      if (first) {
        first = false
        await held
        throw new TypeError('Failed to fetch')
      }
      if (state.session === null) return unauthorized()
      state.received.push({ as: state.session, vars })
    }
    return { state, probe, release }
  }

  /** Two windows open on the same database, so on the same channel. */
  async function windows(name: string, probe: (vars: unknown) => Promise<unknown>) {
    const left = await app(name, probe)
    const right = await app(name, probe, { as: null })
    const heard = { left: [] as unknown[], right: [] as unknown[] }
    left.subscribe((e) => heard.left.push(e))
    right.subscribe((e) => heard.right.push(e))
    return { left, right, heard }
  }

  it("a sign-in as someone else in another window stops this window sending Ann's changes, discards them with the notice and clears its cache", async () => {
    const { state, probe, release } = server('ann')
    const { left, right, heard } = await windows('w1', probe)
    left.queryClient.setQueryData(['recipes'], ["Ann's library"])
    const ann = queue(left, { n: 1 }) // Ann's change, caught on a slow connection

    state.session = 'bob' // Bob signs in in the other window
    await right.signedInAs('bob')

    await vi.waitFor(() => expect(heard.left).toEqual([{ type: 'discarded', count: 1 }]))
    expect(left.queryClient.getQueryData(['recipes'])).toBeUndefined()
    release() // the connection drops and the queue retries
    await ann.settled // given up for good
    expect(state.received).toEqual([])
    // The window now holds Bob's session: what is made there is his.
    queue(left, { n: 2 })
    await vi.waitFor(() => expect(state.received).toEqual([{ as: 'bob', vars: { n: 2 } }]))
  })

  it("stops sending Ann's changes as soon as it hears of Bob, before its own record is saved", async () => {
    const { state, probe, release } = server('ann')
    const { left, right, heard } = await windows('w4', probe)
    left.queryClient.setQueryData(['recipes'], ["Ann's library"])
    const ann = queue(left, { n: 1 }) // Ann's change, caught on a slow connection
    const releaseSaves = holdSaves(left.persister) // a slow IndexedDB in this window

    state.session = 'bob'
    await right.signedInAs('bob')
    // This window has heard and is saving its record as Bob's.
    await vi.waitFor(() => expect(left.queryClient.getQueryData(['recipes'])).toBeUndefined())

    release() // the connection drops and the queue retries while the save is held
    await vi.waitFor(() => expect(left.retries()).toBe(1))
    await afterBackoff()
    expect(state.received).toEqual([])

    releaseSaves()
    await ann.settled
    expect(state.received).toEqual([])
    expect(heard.left).toEqual([{ type: 'discarded', count: 1 }])
  })

  it("after two quick sign-ins, Bob then Carol, sends nothing as Bob under Carol's session", async () => {
    const state = { session: 'ann', received: [] as { as: string; vars: unknown }[] }
    const probe = (vars: unknown) => {
      state.received.push({ as: state.session, vars })
      return Promise.resolve()
    }
    const { left, right, heard } = await windows('w5', probe)
    left.queryClient.setQueryData(['recipes'], ["Ann's library"])
    const releaseSaves = holdSaves(left.persister)

    state.session = 'bob'
    await right.signedInAs('bob')
    await vi.waitFor(() => expect(left.queryClient.getQueryData(['recipes'])).toBeUndefined())
    const bob = queue(left, { n: 1 }) // made as Bob while this window saves his record
    state.session = 'carol'
    await right.signedInAs('carol')

    releaseSaves()
    await bob.settled
    expect(state.received).toEqual([])
    expect(heard.left).toEqual([{ type: 'discarded', count: 1 }])
  })

  const outOfSight = () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    return () => {
      visibility.mockReturnValue('visible')
      document.dispatchEvent(new Event('visibilitychange'))
      visibility.mockRestore()
    }
  }
  const offline = () => {
    onlineManager.setOnline(false)
    return () => onlineManager.setOnline(true)
  }

  it.each([
    ['out of sight', outOfSight],
    ['offline', offline],
  ])(
    "a window %s that hears of a sign-in discards the last account's changes but sends nothing until its own session check",
    async (where, leave) => {
      const state = { session: 'ann', received: [] as { as: string; vars: unknown }[] }
      const probe = (vars: unknown) => {
        state.received.push({ as: state.session, vars })
        return Promise.resolve()
      }
      const { left, right, heard } = await windows(`w6-${where}`, probe)
      const comeBack = leave()
      queue(left, { n: 1 }) // Ann's, made while away

      state.session = 'bob'
      await right.signedInAs('bob')
      await vi.waitFor(() => expect(heard.left).toEqual([{ type: 'discarded', count: 1 }]))
      comeBack() // back, but the session check has not answered yet
      const bob = queue(left, { n: 2 })

      // A third sign-in shows whether Bob's change was still waiting.
      state.session = 'carol'
      await right.signedInAs('carol')
      await vi.waitFor(() => expect(heard.left).toHaveLength(2))
      await left.signedInAs('carol') // this window's own session check
      await bob.settled
      expect(state.received).toEqual([])
      expect(heard.left).toEqual([
        { type: 'discarded', count: 1 },
        { type: 'discarded', count: 1 },
      ])
    },
  )

  it('still confirms and sends in this window when the other windows cannot be told (a closed channel)', async () => {
    class ClosedChannel extends BroadcastChannel {
      override postMessage(): void {
        throw new DOMException('BroadcastChannel is closed.', 'InvalidStateError')
      }
    }
    const channel = openAccountChannel('w7:account', { BroadcastChannel: ClosedChannel, window })
    const left = await app('w7', undefined, { as: null, channel })

    await left.signedInAs('ann')

    const ann = queue(left, { n: 1 })
    await ann.settled
    expect(sent).toEqual([{ n: 1 }])
    channel.close()
  })

  it('a sign-in as the same user in another window sends the changes this window held for sign-in', async () => {
    const { state, probe, release } = server('ann')
    release()
    const { left, right, heard } = await windows('w2', probe)
    queue(left, { n: 0 }) // the dropped connection, retried and sent
    await vi.waitFor(() => expect(state.received).toHaveLength(1))
    state.session = null // the session ends
    queue(left, { n: 1 })
    await vi.waitFor(() => expect(heard.left).toEqual([{ type: 'unauthorized' }]))

    state.session = 'ann'
    await right.signedInAs('ann')

    await vi.waitFor(() =>
      expect(state.received).toEqual([
        { as: 'ann', vars: { n: 0 } },
        { as: 'ann', vars: { n: 1 } },
      ]),
    )
    expect(heard.left).toEqual([{ type: 'unauthorized' }])
  })

  it('a sign-out in another window stops this window sending and clears its cache and queue, even once the same user signs in again', async () => {
    const { state, probe, release } = server('ann')
    const { left, right, heard } = await windows('w3', probe)
    left.queryClient.setQueryData(['recipes'], ["Ann's library"])
    const ann = queue(left, { n: 1 })

    await clearOfflineState(right)
    state.session = null

    await vi.waitFor(() => expect(left.queryClient.getQueryData(['recipes'])).toBeUndefined())
    expect(left.queryClient.getMutationCache().getAll()).toEqual([])
    release() // the connection drops and the queue retries, waiting for sign-in
    await vi.waitFor(() => expect(left.retries()).toBe(1))
    state.session = 'ann'
    await right.signedInAs('ann')
    await ann.settled // given up for good: it belongs to no one
    expect(state.received).toEqual([])
    expect(heard.left).toEqual([])
  })
})

describe('offline mutation queue', () => {
  it('pauses a mutation while offline and sends it on reconnect, once the server confirms the account', async () => {
    const client = await app('a')
    const { queryClient } = client
    onlineManager.setOnline(false)

    void queryClient.getMutationCache().build(queryClient, { mutationKey: KEY }).execute({ n: 1 })
    await vi.waitFor(() =>
      expect(queryClient.getMutationCache().getAll()[0]?.state.isPaused).toBe(true),
    )
    expect(sent).toEqual([])

    onlineManager.setOnline(true)
    await client.signedInAs('ann') // the session check on reconnect
    await vi.waitFor(() => expect(sent).toEqual([{ n: 1 }]))
  })

  it('survives a reload: a fresh client restores the queued mutation and replays it', async () => {
    const first = await app('b')
    onlineManager.setOnline(false)
    void first.queryClient
      .getMutationCache()
      .build(first.queryClient, { mutationKey: KEY })
      .execute({ n: 2 })
    await vi.waitFor(async () => {
      expect(await first.persister.restoreClient()).toBeDefined()
      expect((await first.persister.restoreClient())?.clientState.mutations).toHaveLength(1)
    })
    first.stopPersisting() // the page goes away
    first.queryClient.clear()

    // The reload happens offline.
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      await app('b')
    } finally {
      onLine.mockRestore()
    }
    expect(sent).toEqual([])
    onlineManager.setOnline(true)

    await vi.waitFor(() => expect(sent).toEqual([{ n: 2 }]))
  })
})

describe('replay failures', () => {
  it('keeps a queued mutation when the first replay hits a network error, and sends it once on retry', async () => {
    let attempts = 0
    const { queryClient, persister } = await app('e', (vars) => {
      attempts++
      if (attempts === 1) return Promise.reject(new TypeError('Failed to fetch'))
      sent.push(vars)
      return Promise.resolve()
    })

    void queryClient.getMutationCache().build(queryClient, { mutationKey: KEY }).execute({ n: 3 })

    await vi.waitFor(() => expect(sent).toEqual([{ n: 3 }]))
    expect(attempts).toBe(2)
    await vi.waitFor(async () =>
      expect((await persister.restoreClient())?.clientState.mutations ?? []).toHaveLength(0),
    )
  })

  it('does not retry a 4xx', async () => {
    let attempts = 0
    const { queryClient } = await app('f', () => {
      attempts++
      return Promise.reject(Object.assign(new Error('Bad Request'), { status: 400 }))
    })
    await queryClient
      .getMutationCache()
      .build(queryClient, { mutationKey: KEY })
      .execute({})
      .catch(() => undefined)
    expect(attempts).toBe(1)
  })
})

describe('sign out', () => {
  it('clears the persisted cache and the queue', async () => {
    const a = await app('c')
    onlineManager.setOnline(false)
    a.queryClient.setQueryData(['recipes'], ['secret'])
    void a.queryClient.getMutationCache().build(a.queryClient, { mutationKey: KEY }).execute({})
    await vi.waitFor(async () =>
      expect((await a.persister.restoreClient())?.clientState.mutations).toHaveLength(1),
    )

    await clearOfflineState(a)

    expect(a.queryClient.getQueryData(['recipes'])).toBeUndefined()
    expect(a.queryClient.getMutationCache().getAll()).toEqual([])
    expect(await a.persister.restoreClient()).toBeUndefined()
  })

  it('a change waiting for sign-in when the device signs out is never sent, even to the same user', async () => {
    let session: string | null = null
    const received: unknown[] = []
    const a = await app('g', (vars) => {
      if (session === null) return unauthorized()
      received.push(vars)
      return Promise.resolve()
    })
    const events: unknown[] = []
    a.subscribe((e) => events.push(e))
    queue(a, { n: 1 })
    await vi.waitFor(() => expect(events).toEqual([{ type: 'unauthorized' }]))

    await clearOfflineState(a)
    session = 'ann'
    await a.signedInAs('ann')

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(received).toEqual([])
    expect(events).toEqual([{ type: 'unauthorized' }])
  })
})

describe('a device that cannot store (storage full, private mode)', () => {
  it('still confirms the account, discards and sends when writing to IndexedDB fails', async () => {
    const client = await app('h')
    onlineManager.setOnline(false)
    queue(client, { n: 1 }) // made as ann
    await vi.waitFor(async () => expect(await persistedQueue(client.persister)).toEqual([{ n: 1 }]))
    const events: unknown[] = []
    client.subscribe((e) => events.push(e))
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    try {
      onlineManager.setOnline(true)
      await expect(client.signedInAs('bob')).resolves.toBeUndefined()

      expect(events).toEqual([{ type: 'discarded', count: 1 }])
      queue(client, { n: 2 })
      await vi.waitFor(() => expect(sent).toEqual([{ n: 2 }]))
    } finally {
      put.mockRestore()
    }
  })
})

describe('launching offline', () => {
  it('starts offline when the browser is offline, so a restored queue is not retried into a dead network', () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      createOfflineClient({ dbName: 'd', mutations: {} })
      expect(onlineManager.isOnline()).toBe(false)
    } finally {
      onLine.mockRestore()
    }
  })
})
