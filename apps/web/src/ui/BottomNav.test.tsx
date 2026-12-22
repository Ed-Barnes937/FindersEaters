import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'

import { BottomNav } from './BottomNav.tsx'

// The router restores scroll, which jsdom does not implement.
window.scrollTo = () => {}

function renderAt(path: string) {
  const root = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <BottomNav />
      </>
    ),
  })
  const page = (p: string) =>
    createRoute({ getParentRoute: () => root, path: p, component: () => <h1>{p}</h1> })
  const router = createRouter({
    routeTree: root.addChildren([page('/recipes'), page('/plan'), page('/shopping')]),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  render(<RouterProvider router={router} />)
  return router
}

it('has the three destinations in order and marks the current one', async () => {
  renderAt('/plan')
  const nav = await screen.findByRole('navigation')
  const links = screen.getAllByRole('link')

  expect(nav.contains(links[0]!)).toBe(true)
  expect(links.map((l) => l.textContent)).toEqual(['Recipes', 'Plan', 'Shopping'])
  expect(links.map((l) => l.getAttribute('aria-current'))).toEqual([null, 'page', null])
})

it('moves between destinations', async () => {
  const user = userEvent.setup()
  const router = renderAt('/recipes')

  await user.click(await screen.findByRole('link', { name: 'Shopping' }))

  expect(router.state.location.pathname).toBe('/shopping')
  expect(screen.getByRole('link', { name: 'Shopping' }).getAttribute('aria-current')).toBe('page')
})
