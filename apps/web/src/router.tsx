import {
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  Outlet,
  redirect,
  useNavigate,
  type RouterHistory,
} from '@tanstack/react-router'

import type { Session, SignInResult } from './auth/auth-client.ts'
import type { QueueEvent } from './offline/offline-client.ts'
import { PlaceholderPage } from './pages/PlaceholderPage.tsx'
import { RecipesPage } from './pages/RecipesPage.tsx'
import { SignInPage } from './pages/SignInPage.tsx'
import { AppShell } from './ui/AppShell.tsx'

export interface AppRouterDeps {
  session: Session
  signIn: (email: string, password: string) => Promise<SignInResult>
  /** Open in an iOS browser rather than the installed app (./auth/installed-app.ts). */
  installedAppHint: () => boolean
  /** The offline mutation queue's events (./offline/offline-client.ts). */
  offlineQueue?: { subscribe(listener: (event: QueueEvent) => void): () => void }
  /** Browser history by default; tests pass a memory history. */
  history?: RouterHistory
}

/** Where signing in lands unless the person was sent from another screen. */
const HOME = '/recipes'

/**
 * A path inside this app, or undefined: sign-in never sends anyone off-site.
 * Browsers read a backslash as a slash and drop tabs and newlines, so
 * `/\host` and `/<tab>/host` are other hosts too.
 */
function appPath(value: unknown): string | undefined {
  return typeof value === 'string' &&
    value.startsWith('/') &&
    !value.startsWith('//') &&
    // eslint-disable-next-line no-control-regex -- control characters are what it rejects
    !/[\\\u0000-\u001f\u007f]/.test(value)
    ? value
    : undefined
}

export function createAppRouter({
  session,
  signIn,
  installedAppHint,
  offlineQueue,
  history,
}: AppRouterDeps) {
  const rootRoute = createRootRoute({ component: Outlet })

  // The installed app starts here.
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    beforeLoad: () => {
      throw redirect({ to: HOME, replace: true })
    },
  })

  const signInRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/sign-in',
    // The key is always returned: an omitted key would let the raw value through.
    validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
      redirect: appPath(search.redirect),
    }),
    // Already signed in: go where signing in would have gone.
    beforeLoad: async ({ search }) => {
      if ((await session.status()) === 'signed-in') {
        throw redirect({ href: search.redirect ?? HOME, replace: true })
      }
    },
    component: function SignInRoute() {
      const navigate = useNavigate()
      const { redirect: from } = signInRoute.useSearch()
      return (
        <SignInPage
          signIn={signIn}
          installedAppHint={installedAppHint()}
          onSignedIn={(userId) => {
            // The queue replays or discards before the screen comes back.
            void session
              .signedIn(userId)
              .then(() => navigate({ href: from ?? HOME, replace: true }))
          }}
        />
      )
    },
  })

  // The three destinations of the bottom navigation, behind sign-in. A device
  // that cannot reach the server is let in: the app works offline, and the API
  // refuses anything a lapsed session asks for (auth.md section 6).
  const shellRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: 'shell',
    beforeLoad: async ({ location }) => {
      if ((await session.status()) === 'signed-out') {
        throw redirect({ to: '/sign-in', search: { redirect: location.href }, replace: true })
      }
    },
    component: AppShell,
  })
  const recipesRoute = createRoute({
    getParentRoute: () => shellRoute,
    path: '/recipes',
    component: RecipesPage,
  })
  // Each shows the placeholder until its screen lands: Plan and Shopping, the
  // three capture routes the empty library offers, and Settings from the
  // Recipes header.
  const placeholder = (
    path:
      '/plan' | '/shopping' | '/import/paste' | '/import/share' | '/import/manual' | '/settings',
  ) => createRoute({ getParentRoute: () => shellRoute, path, component: PlaceholderPage })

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
    signInRoute,
    shellRoute.addChildren([
      recipesRoute,
      placeholder('/plan'),
      placeholder('/shopping'),
      placeholder('/import/paste'),
      placeholder('/import/share'),
      placeholder('/import/manual'),
      placeholder('/settings'),
    ]),
    galleryRoute,
  ])

  // Any other path shows the placeholder.
  const router = createRouter({ routeTree, history, defaultNotFoundComponent: PlaceholderPage })

  // The session ended under a screen (auth.md section 6): the queue is
  // paused, and signing in again brings the person back here.
  const toSignIn = () => {
    const { pathname, href } = router.state.location
    if (pathname === '/sign-in') return
    void router.navigate({ to: '/sign-in', search: { redirect: href }, replace: true })
  }
  // A queued change met an ended session.
  offlineQueue?.subscribe((event) => {
    if (event.type !== 'unauthorized') return
    session.ended()
    toSignIn()
  })
  // The check on coming back online or into sight found no session.
  session.whenSignedOut(toSignIn)

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
