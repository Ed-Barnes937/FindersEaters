// Sign-in is rate-limited per client address (docs/spec/auth.md section 2):
// five attempts a minute, keyed by the address the Fly proxy appended.
import { describe, expect } from 'vitest'

import {
  clientAddress,
  printedPassword,
  serverTest,
  signIn,
  testAuthConfig,
  uniqueEmail,
  type Cli,
} from '../testing.ts'

async function createUser(cli: Cli) {
  const email = uniqueEmail()
  const created = await cli([
    'household',
    'create',
    '--name',
    'H',
    '--email',
    email,
    '--user-name',
    'Ed',
  ])
  return { email, password: printedPassword(created) }
}

describe('sign-in rate limit', () => {
  serverTest(
    'the sixth attempt in a minute from one address is refused',
    async ({ cli, server }) => {
      const { email, password } = await createUser(cli)
      const address = clientAddress()

      for (let attempt = 1; attempt <= 5; attempt++) {
        expect(
          (await signIn(server, email, 'wrong-password-123', { remoteAddress: address }))
            .statusCode,
        ).toBe(401)
      }
      const sixth = await signIn(server, email, password, { remoteAddress: address })

      expect(sixth.statusCode).toBe(429)
      expect(sixth.cookies).toEqual([])
      expect(
        (await signIn(server, email, password, { remoteAddress: clientAddress() })).statusCode,
      ).toBe(200)
    },
  )

  serverTest(
    'a client cannot pick its own bucket with forwarding headers',
    async ({ cli, server }) => {
      const { email, password } = await createUser(cli)
      const proxy = clientAddress()
      const realClient = clientAddress()

      const attempt = (pw: string) =>
        server.inject({
          method: 'POST',
          url: '/api/auth/sign-in/email',
          remoteAddress: proxy,
          headers: {
            origin: testAuthConfig.baseURL,
            'content-type': 'application/json',
            // The client's own claim, then the address the proxy appended.
            'x-forwarded-for': `${clientAddress()}, ${realClient}`,
            'x-fe-client-ip': clientAddress(),
          },
          payload: { email, password: pw },
        })

      for (let i = 1; i <= 5; i++)
        expect((await attempt('wrong-password-123')).statusCode).toBe(401)

      expect((await attempt(password)).statusCode).toBe(429)
    },
  )
})

// Every other auth endpoint gets Better Auth's general limit: 100 requests per
// path per address in 10 seconds. The session check is one of them.
const getSession = (server: Parameters<typeof signIn>[0], remoteAddress: string) =>
  server.inject({ method: 'GET', url: '/api/auth/get-session', remoteAddress })

describe('general auth request limit', () => {
  serverTest(
    'the 101st session check in 10 seconds from one address is refused',
    async ({ server }) => {
      const address = clientAddress()

      for (let i = 1; i <= 100; i++)
        expect((await getSession(server, address)).statusCode).toBe(200)

      expect((await getSession(server, address)).statusCode).toBe(429)
      expect((await getSession(server, clientAddress())).statusCode).toBe(200)
    },
  )
})

// Every Playwright browser context shares one address, and each page load
// checks the session, so a full run passes 100 checks in 10 seconds. A
// test-only setting raises the general limit (../config.ts); one above the
// default proves it is raised and still applies.
const relaxedGeneralTest = serverTest.extend({
  auth: { ...testAuthConfig, requestLimitPer10Seconds: 101 },
})

describe('test-only relaxed general auth request limit', () => {
  relaxedGeneralTest(
    'allows more than 100 session checks, up to its own limit',
    async ({ server }) => {
      const address = clientAddress()

      for (let i = 1; i <= 101; i++)
        expect((await getSession(server, address)).statusCode).toBe(200)

      expect((await getSession(server, address)).statusCode).toBe(429)
    },
  )
})

// A local Playwright run signs in more often than five times a minute from one
// address, so a test-only setting raises the limit (../config.ts). The default
// above is what every other server gets. The limit here sits one above the
// default, so the sixth attempt (refused by default) proves it is raised and
// the seventh proves it still applies. Each attempt costs a password hash, so
// few attempts keep the test fast on a slow runner.
const relaxedTest = serverTest.extend({ auth: { ...testAuthConfig, signInLimitPerMinute: 6 } })

describe('test-only relaxed sign-in rate limit', () => {
  relaxedTest(
    'allows more than five attempts a minute, up to its own limit',
    async ({ cli, server }) => {
      const { email, password } = await createUser(cli)
      const address = clientAddress()

      for (let attempt = 1; attempt <= 5; attempt++) {
        expect(
          (await signIn(server, email, 'wrong-password-123', { remoteAddress: address }))
            .statusCode,
        ).toBe(401)
      }
      expect((await signIn(server, email, password, { remoteAddress: address })).statusCode).toBe(
        200,
      )
      expect((await signIn(server, email, password, { remoteAddress: address })).statusCode).toBe(
        429,
      )
    },
  )
})
