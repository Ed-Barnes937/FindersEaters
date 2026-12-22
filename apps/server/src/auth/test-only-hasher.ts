// A deliberately cheap password hasher for tests only. Better Auth's default
// (scrypt, N=16384) costs about 50 ms a hash on a laptop and many times that on
// a busy CI runner, which made tests that sign in six times flaky. This keeps
// the shape of a real hash (salted, one-way, constant-time compare) at a tiny
// cost. Only `../testing.ts` and test files may import this: a test
// (test-only-hasher.test.ts) fails if any other source file does, and
// `readConfig` never produces it, so a deployed server always hashes in full.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'

import type { TestOnlyPasswordHasher } from './auth.ts'

const KEY_LENGTH = 32

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { N: 2, r: 1, p: 1 }, (error, key) =>
      error ? reject(error) : resolve(key),
    )
  })
}

export const testOnlyPasswordHasher: TestOnlyPasswordHasher = {
  async hash(password) {
    const salt = randomBytes(16).toString('hex')
    return `${salt}:${(await derive(password, salt)).toString('hex')}`
  },
  async verify({ hash, password }) {
    const [salt, key] = hash.split(':')
    if (!salt || !key) return false
    const expected = Buffer.from(key, 'hex')
    const actual = await derive(password, salt)
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  },
}
