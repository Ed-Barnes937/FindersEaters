import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { UNDO_TOAST_MS, UndoToastProvider, useUndoToast } from './UndoToast.tsx'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function TickOnions({ onUndo }: { onUndo: () => void }) {
  const showUndo = useUndoToast()
  return <button onClick={() => showUndo('Ticked Onions', onUndo)}>Tick</button>
}

function setup() {
  const onUndo = vi.fn()
  render(
    <UndoToastProvider>
      <TickOnions onUndo={onUndo} />
    </UndoToastProvider>,
  )
  return { onUndo }
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

it('offers Undo for 4 seconds, the spec undo window', () => {
  expect(UNDO_TOAST_MS).toBe(4000)
})

it('undoes once when Undo is pressed inside the window, and goes', () => {
  const { onUndo } = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Tick' }))
  expect(screen.getByText('Ticked Onions')).toBeTruthy()

  advance(3900)
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  advance(1000)

  expect(onUndo).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Ticked Onions')).toBeNull()
})

it('is still offered just before the window ends and gone after it, without undoing', () => {
  const { onUndo } = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Tick' }))

  advance(UNDO_TOAST_MS - 100)
  expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()

  advance(1100)
  expect(screen.queryByText('Ticked Onions')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(onUndo).not.toHaveBeenCalled()
})
