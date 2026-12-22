/**
 * Runs at most `limit` tasks at once; the rest wait their turn in order. A
 * finishing task hands its slot straight to the next waiter without freeing
 * it, so a caller arriving in between cannot take a slot the waiter is owed.
 */
export function createLimiter(limit: number): <T>(task: () => Promise<T>) => Promise<T> {
  let active = 0
  const waiting: (() => void)[] = []
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else active -= 1
  }
  return async (task) => {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve))
    else active += 1
    try {
      return await task()
    } finally {
      release()
    }
  }
}
