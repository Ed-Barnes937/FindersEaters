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

/** The spec undo window (docs/spec/v0.1.md), stated here rather than read from the code. */
const SPEC_UNDO_WINDOW_MS = 4000

it('names the spec undo window', () => {
  expect(UNDO_TOAST_MS).toBe(SPEC_UNDO_WINDOW_MS)
})

it('undoes once when Undo is pressed in the last moment of the window, and goes', () => {
  const { onUndo } = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Tick' }))
  expect(screen.getByText('Ticked Onions')).toBeTruthy()

  advance(SPEC_UNDO_WINDOW_MS - 1)
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
  advance(1)

  expect(onUndo).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Ticked Onions')).toBeNull()
})

it('is still offered 1 ms before the window ends and gone when it ends, without undoing', () => {
  const { onUndo } = setup()
  fireEvent.click(screen.getByRole('button', { name: 'Tick' }))

  advance(SPEC_UNDO_WINDOW_MS - 1)
  expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()

  advance(1)
  expect(screen.queryByText('Ticked Onions')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  expect(onUndo).not.toHaveBeenCalled()
})
