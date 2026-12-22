import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
} from '@tanstack/react-router'

import { PlaceholderPage } from './pages/PlaceholderPage.tsx'
import { AppShell } from './ui/AppShell.tsx'

const rootRoute = createRootRoute({ component: Outlet })

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: PlaceholderPage,
})

// The three destinations of the bottom navigation. Each shows the placeholder
// until its screen lands (each gated on its design in docs/design-reference).
const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'shell',
  component: AppShell,
})
const destination = (path: '/recipes' | '/plan' | '/shopping') =>
  createRoute({ getParentRoute: () => shellRoute, path, component: PlaceholderPage })

// The component gallery, in development only: the production build drops it.
const galleryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dev/gallery',
  component: import.meta.env.DEV
    ? lazyRouteComponent(() => import('./dev/Gallery.tsx'), 'Gallery')
    : PlaceholderPage,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  shellRoute.addChildren([destination('/recipes'), destination('/plan'), destination('/shopping')]),
  galleryRoute,
])

// Any other path shows the placeholder.
export const router = createRouter({ routeTree, defaultNotFoundComponent: PlaceholderPage })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
