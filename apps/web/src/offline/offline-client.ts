// The shared offline plumbing later slices build on (docs/spec/v0.1.md
// section 4): a TanStack Query client whose mutations persist to IndexedDB,
// pause while offline and replay on reconnect, and whose cache and queue are
// cleared on sign out (docs/spec/auth.md section 6).
//
// A mutation survives a reload only if it can be rebuilt from its key, so
// every persistable mutation is registered here by name (its key is
// `[name]`) with a function of its variables alone.
//
// The queue belongs to an account (auth.md section 6, "Offline and the PWA").
// Every queued change records the account it was made as, and is sent only
// once the server has confirmed that the same account is signed in, since the
// page last went offline or out of sight (another tab sharing its cookies may
// have signed someone else in meanwhile). An UNAUTHORIZED answer pauses the queue until someone signs
// in; changes made as another account are discarded, never sent.
//
// Open windows of the app share that session, so each tells the others when
// the server confirms who is signed in, or when the device signs out
// (./account-channel.ts, decision D16). A window that hears of another
// account discards its predecessor's changes as if it had signed in itself.
import { MutationCache, onlineManager, QueryClient, type Mutation } from '@tanstack/react-query'
import {
  persistQueryClientSave,
  type PersistedClient,
  type PersistQueryClientOptions,
  type Persister,
} from '@tanstack/react-query-persist-client'
import { createStore, del, get, set } from 'idb-keyval'

import { openAccountChannel, type AccountChannel } from './account-channel.ts'

/**
 * A persistable mutation. A refusal for want of a session throws an error
 * with `status: 401` or tRPC's `data.code: 'UNAUTHORIZED'`.
 *
 * Its variables must be a fresh object for every call: never a primitive, and
 * never an object shared with another call or kept and reused. The queue
 * records whose change each one is by the identity of its variables object,
 * and a change whose variables carry no such record fails closed: it is never
 * sent, and is lost. Freezing the object is fine. For #101 (shopping ticks):
 * whatever the frozen tick input turns out to be, the caller builds a new
 * object per tick; this module does not define or wrap that input.
 */
export type MutationFn = (variables: never) => Promise<unknown>

export type QueueEvent =
  /** The server refused a queued change for want of a session: send the person to sign in. */
  | { type: 'unauthorized' }
  /** Another account signed in: its predecessor's queued changes were dropped. */
  | { type: 'discarded'; count: number }

export interface OfflineClientOptions {
  /** IndexedDB database name; one per app, a different one per test. */
  dbName: string
  /** Persistable mutations by name. */
  mutations: Record<string, MutationFn>
  /** Backoff before retry `attempt` (0-based); tests shrink it. */
  retryDelay?: (attempt: number) => number
  /** How this window hears of sign-ins and sign-outs in the others; one per database by default. */
  channel?: AccountChannel
}

export interface OfflineClient {
  queryClient: QueryClient
  persister: Persister
  /** What PersistQueryClientProvider (or persistQueryClient) is given. */
  persistOptions: Omit<PersistQueryClientOptions, 'queryClient'>
  /**
   * The server says this user is signed in on this device (a session check or
   * a sign-in). Queued changes made as them are sent; changes made as anyone
   * else are discarded, together with the cached queries. The other windows
   * are told and do the same.
   */
  signedInAs(userId: string): Promise<void>
  subscribe(listener: (event: QueueEvent) => void): () => void
  /** Sign out: forget the account (see clearOfflineState), in every window. */
  forgetAccount(): void
}

/** Thrown instead of sending a queued change that another account made. */
export class OtherAccountError extends Error {
  constructor() {
    super('queued change belongs to another account')
  }
}

/** Persisted state older than this is dropped on restore, queue included. */
export const PERSIST_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

const MAX_RETRIES = 3

export function isUnauthorized(error: unknown): boolean {
  const e = error as { status?: unknown; data?: { code?: unknown } } | null
  return e?.status === 401 || e?.data?.code === 'UNAUTHORIZED'
}

/** Network errors and 5xx are worth another try; a 4xx will not change. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES || error instanceof OtherAccountError) return false
  const status = (error as { status?: unknown } | null)?.status
  return !(typeof status === 'number' && status >= 400 && status < 500)
}

const defaultRetryDelay = (attempt: number) => Math.min(1000 * 2 ** attempt, 30_000)

const RECORD_KEY = 'client'

/** The persisted record names the account whose queue and cache it holds. */
interface AccountRecord extends PersistedClient {
  account?: string | null
}

/**
 * Every pending mutation is persisted, not only paused ones: one waiting for
 * sign-in is pending but not paused, and one cut off mid-send may not have
 * reached the server. Replays are therefore at least once.
 */
const dehydrateOptions = {
  shouldDehydrateMutation: (m: Mutation<unknown, Error, unknown, unknown>) =>
    m.state.status === 'pending',
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

export function createOfflineClient({
  dbName,
  mutations,
  retryDelay = defaultRetryDelay,
  channel = openAccountChannel(`${dbName}:account`),
}: OfflineClientOptions): OfflineClient {
  // TanStack assumes online until the first online/offline event, so an app
  // launched offline would retry its restored queue into a dead network and
  // drop it. Start from what the browser says.
  onlineManager.setOnline(navigator.onLine)

  /** The account new changes are made as: the last one confirmed on this device. */
  let account: string | null = null
  /** The account the server confirmed since the last offline or hidden gap; null while unknown or paused. */
  let confirmed: string | null = null
  /** Who made each queued change, keyed by its variables. */
  let madeAs = new WeakMap<object, string | null>()
  /** Settles when the next account is confirmed; changes waiting to be sent wait on it. */
  let wake: () => void = () => {}
  let confirmation = new Promise<void>((resolve) => (wake = resolve))
  /** No account is confirmed until the next sign-in or session check. */
  const unconfirm = () => {
    if (confirmed === null) return
    confirmed = null
    confirmation = new Promise<void>((resolve) => (wake = resolve))
  }
  // While the page is offline or out of sight, another tab sharing its cookies
  // may sign someone else in. Nothing more is sent until the server is asked
  // again (the session asks on the way back: ../auth/auth-client.ts). The
  // queue resumes on the same onlineManager change, so this must not wait for
  // the browser's online event.
  onlineManager.subscribe((online) => {
    if (!online) unconfirm()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') unconfirm()
  })
  const listeners = new Set<(event: QueueEvent) => void>()
  const emit = (event: QueueEvent) => listeners.forEach((listener) => listener(event))

  // The restore must be in before the first confirmation compares accounts.
  let restoreDone: () => void = () => {}
  const restored = new Promise<void>((resolve) => (restoreDone = resolve))
  let restoredOnce = false

  const store = createStore(dbName, 'query-cache')
  const persister: Persister = {
    // A write that fails (storage full or refused) leaves the last record and
    // the app carries on from memory: sign-in and sending must not wait on
    // it. A stale record is safe, since restored changes keep the account
    // they were made as and are discarded if another account is confirmed.
    persistClient: async (client) => {
      try {
        await set(RECORD_KEY, { ...client, account } satisfies AccountRecord, store)
      } catch (error) {
        console.warn('Could not store the offline queue:', error)
      }
    },
    restoreClient: async () => {
      try {
        const record = await get<AccountRecord>(RECORD_KEY, store)
        if (!record) return undefined
        const owner = record.account ?? null
        if (!restoredOnce) account = owner
        // Restored changes were made as the record's account. Each comes back
        // paused, so resuming the queue picks it up.
        const restoredMutations = record.clientState.mutations.map((m) => {
          if (isObject(m.state.variables)) madeAs.set(m.state.variables, owner)
          return { ...m, state: { ...m.state, isPaused: true } }
        })
        return { ...record, clientState: { ...record.clientState, mutations: restoredMutations } }
      } finally {
        // Hydration runs straight after this resolves; a macrotask later it is done.
        if (!restoredOnce) {
          restoredOnce = true
          setTimeout(restoreDone, 0)
        }
      }
    },
    removeClient: () => del(RECORD_KEY, store),
  }

  const queryClient = new QueryClient({
    mutationCache: new MutationCache({
      onMutate: (variables) => {
        if (isObject(variables)) madeAs.set(variables, account)
      },
    }),
    // gcTime must outlive the persisted max age or restored entries are
    // collected straight away.
    // Mutations keep networkMode 'online': a retry that finds the network gone
    // pauses again instead of failing, so the queued change is not dropped.
    defaultOptions: {
      queries: { gcTime: PERSIST_MAX_AGE_MS },
      mutations: { retry: shouldRetry, retryDelay },
    },
  })

  /** Sends a queued change only as the account that made it. */
  const asOwner =
    (mutationFn: MutationFn) =>
    async (variables: unknown): Promise<unknown> => {
      for (;;) {
        while (confirmed === null) await confirmation
        const owner = isObject(variables) ? madeAs.get(variables) : undefined
        if (owner !== confirmed) throw new OtherAccountError()
        try {
          return await (mutationFn as (variables: unknown) => Promise<unknown>)(variables)
        } catch (error) {
          if (!isUnauthorized(error)) throw error
          // Pause, unless another account has been confirmed meanwhile.
          if (confirmed === owner) {
            unconfirm()
            emit({ type: 'unauthorized' })
          }
        }
      }
    }

  for (const [name, mutationFn] of Object.entries(mutations)) {
    queryClient.setMutationDefaults([name], { mutationFn: asOwner(mutationFn) })
  }

  const persistOptions = { persister, maxAge: PERSIST_MAX_AGE_MS, dehydrateOptions }

  /** Counts confirmations, so only the latest one confirms anyone. */
  let latestConfirmation = 0

  /**
   * The server named `userId`: other accounts' changes are discarded, and
   * theirs are sent once confirmed. `send: false` only discards.
   */
  async function confirm(userId: string, { send = true }: { send?: boolean } = {}) {
    const thisConfirmation = ++latestConfirmation
    // The cookie is someone else's from now on: nothing more is sent as the
    // last account while the switch is saved.
    if (confirmed !== userId) unconfirm()
    await restored
    if (account !== userId) {
      const cache = queryClient.getMutationCache()
      const others = cache
        .getAll()
        .filter(
          (m) =>
            m.state.status === 'pending' &&
            !(isObject(m.state.variables) && madeAs.get(m.state.variables) === userId),
        )
      others.forEach((m) => cache.remove(m))
      queryClient.getQueryCache().clear()
      // Only now does the record name the new account, so it never names
      // them beside another account's changes.
      account = userId
      await persistQueryClientSave({ queryClient, persister, dehydrateOptions })
      if (others.length > 0) emit({ type: 'discarded', count: others.length })
    }
    // Someone else was named while this one was saved (Bob, then Carol): the
    // cookie is theirs, so their confirmation is the one that counts.
    if (!send || thisConfirmation !== latestConfirmation) return
    confirmed = userId
    wake()
  }

  function forget() {
    account = null
    unconfirm()
    // A change still waiting to be sent now belongs to no one, so it never is.
    madeAs = new WeakMap()
  }

  // Another window shares this one's session cookie: once the server names
  // someone there, this window sends as them too. A window out of sight or
  // offline only discards: the cookie may change again before it is back, so
  // it waits for its own session check, as after any such gap.
  channel.subscribe((message) => {
    if (message.type === 'signed-in') {
      const send = document.visibilityState === 'visible' && onlineManager.isOnline()
      void confirm(message.userId, { send })
    } else {
      forget()
      queryClient.clear()
    }
  })

  return {
    queryClient,
    persister,
    persistOptions,
    async signedInAs(userId) {
      // The other windows stop sending as anyone else straight away.
      channel.post({ type: 'signed-in', userId })
      await confirm(userId)
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    forgetAccount() {
      channel.post({ type: 'signed-out' })
      forget()
    },
  }
}

/** Sign out: nothing of the previous library or its queued changes is left. */
export async function clearOfflineState(client: OfflineClient): Promise<void> {
  client.forgetAccount()
  client.queryClient.clear()
  await client.persister.removeClient()
}
