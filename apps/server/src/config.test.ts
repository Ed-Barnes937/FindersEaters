import { describe, expect, it } from 'vitest'

import { readConfig } from './config.ts'

const valid = {
  DATABASE_URL: 'postgres://localhost/fe',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  BETTER_AUTH_URL: 'https://app.example.test',
}

describe('readConfig', () => {
  it('reads the database URL and the auth settings', () => {
    expect(readConfig(valid)).toEqual({
      databaseUrl: 'postgres://localhost/fe',
      auth: { secret: 'a'.repeat(32), baseURL: 'https://app.example.test' },
    })
  })

  it('names every missing variable at once', () => {
    expect(() => readConfig({})).toThrow(
      'Missing environment variables: DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL',
    )
  })

  it('refuses a secret shorter than 32 characters', () => {
    expect(() => readConfig({ ...valid, BETTER_AUTH_SECRET: 'short' })).toThrow(
      'BETTER_AUTH_SECRET must be at least 32 characters',
    )
  })

  it('keeps the default sign-in rate limit unless the test-only setting is given', () => {
    expect(readConfig(valid).auth.signInLimitPerMinute).toBeUndefined()
  })

  it('relaxes the sign-in rate limit for a local test server only', () => {
    const local = { ...valid, BETTER_AUTH_URL: 'http://localhost:4173' }

    expect(
      readConfig({ ...local, TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE: '100' }).auth.signInLimitPerMinute,
    ).toBe(100)
    expect(() => readConfig({ ...valid, TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE: '100' })).toThrow(
      'TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE is for local test servers only (BETTER_AUTH_URL on localhost)',
    )
    expect(() => readConfig({ ...local, TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE: 'lots' })).toThrow(
      'TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE must be a positive whole number',
    )
  })

  it('keeps the default auth request limit unless the test-only setting is given', () => {
    expect(readConfig(valid).auth.requestLimitPer10Seconds).toBeUndefined()
  })

  it('relaxes the auth request limit for a local test server only', () => {
    const local = { ...valid, BETTER_AUTH_URL: 'http://localhost:4173' }
    const name = 'TEST_ONLY_AUTH_REQUEST_LIMIT_PER_10_SECONDS'

    expect(readConfig({ ...local, [name]: '5000' }).auth.requestLimitPer10Seconds).toBe(5000)
    expect(() => readConfig({ ...valid, [name]: '5000' })).toThrow(
      `${name} is for local test servers only (BETTER_AUTH_URL on localhost)`,
    )
    expect(() => readConfig({ ...local, [name]: '0' })).toThrow(
      `${name} must be a positive whole number`,
    )
  })

  it('refuses an auth URL that is not an http(s) origin', () => {
    expect(() => readConfig({ ...valid, BETTER_AUTH_URL: 'app.example.test' })).toThrow(
      'BETTER_AUTH_URL must be an http or https URL',
    )
  })
})
