// The empty library (docs/spec/search-and-library.md "Empty, error, loading and
// offline states", docs/spec/design-brief.md 6.1, docs/design-handoff/BRIEF.md
// 6.2 wireframe 12): "No recipes yet" and the three capture routes as buttons,
// with no search box, inside the app's header and bottom navigation.
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'

import { createAppRouter } from '../router.tsx'

// The router restores scroll, which jsdom does not implement.
window.scrollTo = () => {}

function renderRecipes() {
  const router = createAppRouter({
    session: {
      status: () => Promise.resolve('signed-in'),
      signedIn: () => Promise.resolve(),
      ended: () => {},
      whenSignedOut: () => () => {},
    },
    signIn: () => Promise.resolve({ kind: 'signed-in', userId: 'u1' }),
    installedAppHint: () => false,
    history: createMemoryHistory({ initialEntries: ['/recipes'] }),
  })
  render(<RouterProvider router={router} />)
  const at = (href: string) => waitFor(() => expect(router.state.location.href).toBe(href))
  return { at }
}

it('shows an empty library: no recipes yet, the three ways in, and no search box', async () => {
  renderRecipes()

  expect(await screen.findByRole('heading', { level: 1, name: 'Recipes' })).toBeTruthy()
  expect(screen.getByRole('heading', { name: 'No recipes yet' })).toBeTruthy()
  expect(
    screen.getByText(
      'Bring in the recipes you already cook. Each one is saved straight away and read for you.',
    ),
  ).toBeTruthy()
  const main = screen.getByRole('main')
  expect(
    within(main)
      .getAllByRole('button')
      .map((b) => b.textContent),
  ).toEqual(['Paste a link', 'Share from your phone', 'Type one in'])
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy()
})

it.each([
  ['Paste a link', '/import/paste'],
  ['Share from your phone', '/import/share'],
  ['Type one in', '/import/manual'],
  ['Settings', '/settings'],
])('%s goes to %s', async (name, href) => {
  const { at } = renderRecipes()

  await userEvent.click(await screen.findByRole('button', { name }))

  await at(href)
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeTruthy()
})
