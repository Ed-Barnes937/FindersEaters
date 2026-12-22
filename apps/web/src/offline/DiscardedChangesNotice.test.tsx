// When another account signs in, the queued changes of the previous one are
// discarded and the person is told how many (docs/spec/auth.md section 6),
// in the foundation's toast.
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { UndoToastProvider } from '../ui/UndoToast.tsx'
import { DiscardedChangesNotice } from './DiscardedChangesNotice.tsx'
import type { QueueEvent } from './offline-client.ts'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function setup() {
  const listeners = new Set<(event: QueueEvent) => void>()
  const queue = {
    subscribe: (listener: (event: QueueEvent) => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
  render(
    <UndoToastProvider>
      <DiscardedChangesNotice queue={queue} />
    </UndoToastProvider>,
  )
  return (event: QueueEvent) => act(() => listeners.forEach((l) => l(event)))
}

it('says how many offline changes from another account were discarded, for 4 s, with nothing to undo', () => {
  const queueSays = setup()

  queueSays({ type: 'discarded', count: 3 })

  expect(screen.getByText('3 offline changes from another account were discarded')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
  act(() => void vi.advanceTimersByTime(4000))
  expect(screen.queryByText(/were discarded/)).toBeNull()
})

it('speaks of one change in the singular', () => {
  const queueSays = setup()

  queueSays({ type: 'discarded', count: 1 })

  expect(screen.getByText('1 offline change from another account was discarded')).toBeTruthy()
})

it('says nothing when the session merely ended', () => {
  const queueSays = setup()

  queueSays({ type: 'unauthorized' })

  expect(screen.queryByRole('status')).toBeNull()
  expect(screen.queryByText(/discarded/)).toBeNull()
})
