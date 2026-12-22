import { useEffect } from 'react'

import { useNoticeToast } from '../ui/UndoToast.tsx'
import type { QueueEvent } from './offline-client.ts'

/** Copy from docs/spec/auth.md section 6; the singular is its grammatical form. */
export function discardedMessage(count: number): string {
  return count === 1
    ? '1 offline change from another account was discarded'
    : `${count} offline changes from another account were discarded`
}

/**
 * Tells the person when another account's queued changes were discarded at
 * sign-in. Sits inside the toast provider; renders nothing itself.
 */
export function DiscardedChangesNotice({
  queue,
}: {
  queue: { subscribe(listener: (event: QueueEvent) => void): () => void }
}) {
  const showNotice = useNoticeToast()
  useEffect(
    () =>
      queue.subscribe((event) => {
        if (event.type === 'discarded') showNotice(discardedMessage(event.count))
      }),
    [queue, showNotice],
  )
  return null
}
