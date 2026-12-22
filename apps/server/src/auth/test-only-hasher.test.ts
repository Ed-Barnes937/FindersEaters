// The cheap password hasher is for tests only (it exists so sign-in tests do
// not each pay a full-cost hash). These tests prove it is a real hasher, and
// that nothing a deployed server runs can reach it.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { readConfig } from '../config.ts'
import { testAuthConfig } from '../testing.ts'
import { createAuth } from './auth.ts'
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

  it('is refused by createAuth when NODE_ENV is production', () => {
    const db = {} as Parameters<typeof createAuth>[0]
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(() => createAuth(db, testAuthConfig)).toThrow(/passwordHasher.*production/)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('is accepted by createAuth outside production, and no hasher is fine in production', () => {
    const db = {} as Parameters<typeof createAuth>[0]
    expect(() => createAuth(db, testAuthConfig)).not.toThrow()
    vi.stubEnv('NODE_ENV', 'production')
    try {
      expect(() => createAuth(db, { ...testAuthConfig, passwordHasher: undefined })).not.toThrow()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('is imported only by test files and the test support module, and nothing else imports that module', () => {
    const root = join(import.meta.dirname, '..')
    const isTestFile = (file: string) => /\.test\.(ts|tsx|mts|js)$/.test(file)
    const offenders = sourceFiles(root).filter((file) => {
      if (isTestFile(file) || file.endsWith('/testing.ts')) return false
      const text = readFileSync(file, 'utf8')
      if (file.endsWith('/test-only-hasher.ts')) return false
      return (
        /test-only-hasher/.test(text) ||
        /from\s+['"]\.[^'"]*\/testing(\.[mc]?[jt]sx?)?['"]|import\(\s*['"]\.[^'"]*\/testing(\.[mc]?[jt]sx?)?['"]/.test(
          text,
        )
      )
    })

    expect(offenders).toEqual([])
  })
})

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(join(dir, entry.name))
      : /\.(ts|tsx|mts|js)$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  )
}
