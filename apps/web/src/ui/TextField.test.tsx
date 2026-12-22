import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'

import { TextField } from './TextField.tsx'

it('is a text box named by its label', async () => {
  const user = userEvent.setup()
  render(<TextField label="Link" />)

  const box = screen.getByRole('textbox', { name: 'Link' })
  await user.type(box, 'https://example.com')

  expect((box as HTMLInputElement).value).toBe('https://example.com')
  expect(box.getAttribute('aria-invalid')).toBeNull()
})

it('shows its error in words and marks the box invalid, described by the error', () => {
  render(<TextField label="Link" error="Paste a full web address." />)

  const box = screen.getByRole('textbox', { name: 'Link' })
  const error = screen.getByText('Paste a full web address.')

  expect(box.getAttribute('aria-invalid')).toBe('true')
  expect(box.getAttribute('aria-describedby')?.split(' ')).toContain(error.id)
})
