// The web app's view of the server's auth API (docs/spec/auth.md sections 3
// and 6): what a sign-in attempt came to, and whether this device is signed in.
// The network is the boundary, so these tests stand in for it with `fetch`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createSession, signIn } from './auth-client.ts'

function answer(status: number, headers: Record<string, string> = {}, body = '{}') {
  return vi.fn<typeof fetch>().mockResolvedValue(new Response(body, { status, headers }))
}

const SESSION = JSON.stringify({ session: { id: 's1' }, user: { id: 'u1' } })

afterEach(() => vi.unstubAllGlobals())

describe('signIn', () => {
  it('posts the email and password to the sign-in endpoint', async () => {
    const fetch = answer(200, {}, JSON.stringify({ token: 't', user: { id: 'u1' } }))
    vi.stubGlobal('fetch', fetch)

    expect(await signIn('ed@example.test', 'correct horse battery')).toEqual({
      kind: 'signed-in',
      userId: 'u1',
    })
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('/api/auth/sign-in/email')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(init?.body as string)).toEqual({
      email: 'ed@example.test',
      password: 'correct horse battery',
    })
  })

  it('treats a success that names no user as a server failure', async () => {
    vi.stubGlobal('fetch', answer(200, {}, '{}'))

    expect(await signIn('ed@example.test', 'pw')).toEqual({ kind: 'unreachable' })
  })

  it('says the email and password did not match', async () => {
    vi.stubGlobal('fetch', answer(401))

    expect(await signIn('ed@example.test', 'wrong')).toEqual({ kind: 'wrong-password' })
  })

  it('says there were too many attempts, and for how long', async () => {
    vi.stubGlobal('fetch', answer(429, { 'x-retry-after': '42' }))

    expect(await signIn('ed@example.test', 'wrong')).toEqual({
      kind: 'too-many-attempts',
      retryAfterSeconds: 42,
    })
  })

  it('assumes the whole window when the server does not say how long', async () => {
    vi.stubGlobal('fetch', answer(429))

    expect(await signIn('ed@example.test', 'wrong')).toEqual({
      kind: 'too-many-attempts',
      retryAfterSeconds: 60,
    })
  })

  it('says the server could not be reached on a network or server failure', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')))
    expect(await signIn('ed@example.test', 'pw')).toEqual({ kind: 'unreachable' })

    vi.stubGlobal('fetch', answer(503))
    expect(await signIn('ed@example.test', 'pw')).toEqual({ kind: 'unreachable' })
  })
})

describe('session', () => {
  // A session asks again on its own while the answer is unknown; fake timers
  // keep those later checks inside the test that started them.
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
  afterEach(() => {
    vi.clearAllTimers()
    vi.useRealTimers()
  })

  it('is signed in when the server has a session for this device', async () => {
    const fetch = answer(200, {}, SESSION)
    vi.stubGlobal('fetch', fetch)

    expect(await createSession().status()).toBe('signed-in')
    expect(fetch.mock.calls[0]![0]).toBe('/api/auth/get-session')
  })

  it('is signed out when the server has no session for this device', async () => {
    vi.stubGlobal('fetch', answer(200, {}, 'null'))

    expect(await createSession().status()).toBe('signed-out')
  })

  it('is unknown when the server fails', async () => {
    vi.stubGlobal('fetch', answer(503))

    expect(await createSession().status()).toBe('unknown')
  })

  it('is unknown when the server cannot be reached, and asks again next time', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')))
    const session = createSession()
    expect(await session.status()).toBe('unknown')

    vi.stubGlobal('fetch', answer(200, {}, SESSION))
    expect(await session.status()).toBe('signed-in')
  })

  it('is unknown when the server does not answer within a few seconds', async () => {
    // A weak connection: the request neither answers nor fails until aborted.
    const hang = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('The operation was aborted.', 'AbortError')),
          )
        }),
    )
    vi.stubGlobal('fetch', hang)
    let status: string | undefined
    void createSession()
      .status()
      .then((s) => (status = s))

    await vi.advanceTimersByTimeAsync(2_900)
    expect(status).toBeUndefined()

    await vi.advanceTimersByTimeAsync(200)
    expect(status).toBe('unknown')
  })

  it('keeps asking, further apart each time, while the answer is unknown, so queued changes go without a reload', async () => {
    // Rate limited twice, then answered: no navigation, online event or reload.
    const answers = [answer(429), answer(429), answer(200, {}, SESSION)]
    const getSession = vi.fn<typeof fetch>(() => answers.shift()!(''))
    vi.stubGlobal('fetch', getSession)
    const seen: string[] = []
    const session = createSession({
      onSignedIn: (userId) => Promise.resolve(void seen.push(userId)),
    })
    expect(await session.status()).toBe('unknown')

    await vi.advanceTimersByTimeAsync(1_000)
    expect(getSession).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(getSession).toHaveBeenCalledTimes(2) // the second wait is longer
    await vi.advanceTimersByTimeAsync(1_000)

    expect(getSession).toHaveBeenCalledTimes(3)
    expect(seen).toEqual(['u1'])
    expect(await session.status()).toBe('signed-in')
    await vi.advanceTimersByTimeAsync(120_000)
    expect(getSession).toHaveBeenCalledTimes(3)
  })

  it('does not keep asking while the device is offline: coming back online asks', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')))
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      expect(await createSession().status()).toBe('unknown')
      const fetch = answer(200, {}, SESSION)
      vi.stubGlobal('fetch', fetch)

      await vi.advanceTimersByTimeAsync(120_000)
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      onLine.mockRestore()
    }
  })

  it('remembers a signed-in answer, and a sign-in on this device', async () => {
    const fetch = answer(200, {}, 'null')
    vi.stubGlobal('fetch', fetch)
    const session = createSession()
    expect(await session.status()).toBe('signed-out')

    await session.signedIn('u1')

    expect(await session.status()).toBe('signed-in')
    expect(await session.status()).toBe('signed-in')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('tells the offline queue who the server says is signed in, before answering', async () => {
    vi.stubGlobal('fetch', answer(200, {}, SESSION))
    const seen: string[] = []
    const session = createSession({
      onSignedIn: async (userId) => {
        await Promise.resolve()
        seen.push(userId)
      },
    })

    expect(await session.status()).toBe('signed-in')
    expect(seen).toEqual(['u1'])
    await session.signedIn('u2')

    expect(seen).toEqual(['u1', 'u2'])
  })

  it('asks the server again after the API says the session ended', async () => {
    const fetch = answer(200, {}, SESSION)
    vi.stubGlobal('fetch', fetch)
    const session = createSession()
    expect(await session.status()).toBe('signed-in')

    session.ended()
    vi.stubGlobal('fetch', answer(200, {}, 'null'))

    expect(await session.status()).toBe('signed-out')
  })

  it('asks again when the device comes back online after an unknown answer, so the queue can go', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline')))
    const seen: string[] = []
    const session = createSession({
      onSignedIn: (userId) => Promise.resolve(void seen.push(userId)),
    })
    expect(await session.status()).toBe('unknown')

    // A fresh answer per request: sessions from other tests listen too.
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => Promise.resolve(new Response(SESSION, { status: 200 }))),
    )
    window.dispatchEvent(new Event('online'))

    await vi.waitFor(() => expect(seen).toEqual(['u1']))
  })

  /** A session answering per request with whoever `who` names, recording what it tells the queue. */
  async function signedInAs(who: { id: string }) {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() =>
        Promise.resolve(new Response(JSON.stringify({ user: { id: who.id } }), { status: 200 })),
      ),
    )
    const seen: string[] = []
    const session = createSession({
      onSignedIn: (userId) => Promise.resolve(void seen.push(userId)),
    })
    expect(await session.status()).toBe('signed-in')
    return seen
  }

  it('asks again when the device comes back online, even after a signed-in answer: another tab may have changed account', async () => {
    const who = { id: 'u1' }
    const seen = await signedInAs(who)

    who.id = 'u2'
    window.dispatchEvent(new Event('online'))

    await vi.waitFor(() => expect(seen).toEqual(['u1', 'u2']))
  })

  it('asks again when the page comes back into sight', async () => {
    const who = { id: 'u1' }
    const seen = await signedInAs(who)

    who.id = 'u2'
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(seen).toEqual(['u1'])
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    visibility.mockRestore()

    await vi.waitFor(() => expect(seen).toEqual(['u1', 'u2']))
  })

  it('says so when the check on coming back finds no session', async () => {
    const who = { id: 'u1' }
    await signedInAs(who)
    const session = createSession()
    expect(await session.status()).toBe('signed-in')
    let signedOut = 0
    session.whenSignedOut(() => signedOut++)

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(() => Promise.resolve(new Response('null', { status: 200 }))),
    )
    window.dispatchEvent(new Event('online'))

    await vi.waitFor(() => expect(signedOut).toBe(1))
    expect(await session.status()).toBe('signed-out')
  })
})
