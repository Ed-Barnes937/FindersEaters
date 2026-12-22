// The cheap password hasher is for tests only (it exists so sign-in tests do
// not each pay a full-cost hash). These tests prove it is a real hasher, and
// that nothing a deployed server runs can reach it.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { readConfig } from '../config.ts'
import { testOnlyPasswordHasher } from './test-only-hasher.ts'

describe('test-only password hasher', () => {
  it('accepts the right password and refuses a wrong one', async () => {
    const hash = await testOnlyPasswordHasher.hash('correct-horse-battery')

    expect(await testOnlyPasswordHasher.verify({ hash, password: 'correct-horse-battery' })).toBe(
      true,
    )
    expect(await testOnlyPasswordHasher.verify({ hash, password: 'wrong-horse-battery' })).toBe(
      false,
    )
  })

  it('salts, so the same password hashes differently each time', async () => {
    expect(await testOnlyPasswordHasher.hash('same-password-123')).not.toBe(
      await testOnlyPasswordHasher.hash('same-password-123'),
    )
  })
})

describe('production cannot reach the test-only hasher', () => {
  it('is never part of the config read from the environment', () => {
    const { auth } = readConfig({
      DATABASE_URL: 'postgres://localhost/fe',
      BETTER_AUTH_SECRET: 'a'.repeat(32),
      BETTER_AUTH_URL: 'http://localhost:4173',
      TEST_ONLY_SIGN_IN_LIMIT_PER_MINUTE: '50',
    })

    expect(auth.passwordHasher).toBeUndefined()
  })

  it('is imported only by test files and the test support module', () => {
    const root = join(import.meta.dirname, '..')
    const offenders = sourceFiles(root).filter(
      (file) =>
        !/\.test\.ts$/.test(file) &&
        !file.endsWith('/testing.ts') &&
        !file.endsWith('/test-only-hasher.ts') &&
        /test-only-hasher/.test(readFileSync(file, 'utf8')),
    )

    expect(offenders).toEqual([])
  })
})

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(join(dir, entry.name))
      : entry.name.endsWith('.ts')
        ? [join(dir, entry.name)]
        : [],
  )
}
