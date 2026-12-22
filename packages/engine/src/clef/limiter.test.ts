import { describe, expect, it } from 'vitest'
import { createLimiter } from './limiter.ts'

describe('limiter', () => {
  it('never runs more than the limit, even when a new caller arrives in the gap after a release', async () => {
    const limit = createLimiter(2)
    let active = 0
    let peak = 0
    let started = 0
    const all: Promise<void>[] = []
    const task = async (): Promise<void> => {
      active += 1
      started += 1
      peak = Math.max(peak, active)
      await new Promise((r) => setTimeout(r, 1))
      active -= 1
      // Newcomers arrive 0 to 5 microtasks after this task finishes, which
      // straddles the moment the limiter wakes a waiter.
      if (started < 60) {
        for (let delay = 0; delay < 6; delay += 1) {
          let chain: Promise<void> = Promise.resolve()
          for (let i = 0; i < delay; i += 1) chain = chain.then(() => undefined)
          void chain.then(() => all.push(limit(task)))
        }
      }
    }
    for (let i = 0; i < 6; i += 1) all.push(limit(task))
    // Drain: new tasks keep being added, so wait until the list stops growing.
    let seen = 0
    while (seen < all.length) {
      seen = all.length
      await Promise.all(all)
      await new Promise((r) => setTimeout(r, 5))
    }
    expect(started).toBeGreaterThan(20)
    expect(peak).toBeLessThanOrEqual(2)
  })
})
