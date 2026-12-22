import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'

import { Button } from './Button.tsx'
import { Sheet, SheetClose } from './Sheet.tsx'

function WhyThis() {
  return (
    <Sheet
      trigger={<Button variant="quiet">Why this?</Button>}
      title="Why Pasta e ceci?"
      description="Longer bars count for more."
      footer={<SheetClose render={<Button>Done</Button>} />}
    >
      <p>Not had in 7 weeks</p>
    </Sheet>
  )
}

/**
 * The scrim area around the open sheet. In Chromium and WebKit a tap above the
 * sheet lands on this full-screen layer that holds it, drawn over the scrim.
 */
function scrimAround(sheet: HTMLElement): HTMLElement {
  const layer = screen
    .getAllByRole('presentation', { hidden: true })
    .find((el) => el !== sheet && el.contains(sheet))
  if (!layer) throw new Error('no scrim layer around the sheet')
  return layer
}

it('opens from its trigger as a dialog named by its title', async () => {
  const user = userEvent.setup()
  render(<WhyThis />)
  expect(screen.queryByRole('dialog')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Why this?' }))

  const sheet = await screen.findByRole('dialog', { name: 'Why Pasta e ceci?' })
  expect(sheet.textContent).toContain('Longer bars count for more.')
  expect(sheet.textContent).toContain('Not had in 7 weeks')
})

it('closes on Escape and gives focus back to its trigger', async () => {
  const user = userEvent.setup()
  render(<WhyThis />)
  const trigger = screen.getByRole('button', { name: 'Why this?' })
  await user.click(trigger)
  await screen.findByRole('dialog')

  await user.keyboard('{Escape}')

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await waitFor(() => expect(document.activeElement).toBe(trigger))
})

it('closes from a close control in its footer', async () => {
  const user = userEvent.setup()
  render(<WhyThis />)
  await user.click(screen.getByRole('button', { name: 'Why this?' }))

  await user.click(await screen.findByRole('button', { name: 'Done' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

it('closes on a tap on the scrim', async () => {
  const user = userEvent.setup()
  render(<WhyThis />)
  await user.click(screen.getByRole('button', { name: 'Why this?' }))
  const sheet = await screen.findByRole('dialog')

  await user.click(scrimAround(sheet))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})
