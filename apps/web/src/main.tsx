import './styles/tokens.css'
import './styles/fonts.css'
import './styles/global.scss'

import { RouterProvider } from '@tanstack/react-router'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import { DiscardedChangesNotice } from './offline/DiscardedChangesNotice.tsx'
import { createOfflineClient } from './offline/offline-client.ts'
import { mutations } from './offline/mutations.ts'
import { registerServiceWorker } from './offline/register-service-worker.ts'
import { createSession, signIn } from './auth/auth-client.ts'
import { showInstalledAppHint } from './auth/installed-app.ts'
import { createAppRouter } from './router.tsx'
import { UndoToastProvider } from './ui/UndoToast.tsx'

const root = document.getElementById('root')
if (!root) throw new Error('missing #root element')

const offline = createOfflineClient({ dbName: 'finders-eaters', mutations })

// TEST SEAM: remove this together with offline-probe once a real screen has
// a mutation. The end-to-end test drives the offline queue through this handle (no screen
// has a mutation yet); it grants nothing the page's own script does not have.
;(window as unknown as { __fe: unknown }).__fe = { queryClient: offline.queryClient }

registerServiceWorker()

const router = createAppRouter({
  // Each time the server says who is signed in, the queue replays or discards.
  session: createSession({ onSignedIn: (userId) => offline.signedInAs(userId) }),
  signIn,
  installedAppHint: showInstalledAppHint,
  offlineQueue: offline,
})

createRoot(root).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={offline.queryClient}
      persistOptions={offline.persistOptions}
      onSuccess={() => void offline.queryClient.resumePausedMutations()}
    >
      <UndoToastProvider>
        <DiscardedChangesNotice queue={offline} />
        <RouterProvider router={router} />
      </UndoToastProvider>
    </PersistQueryClientProvider>
  </StrictMode>,
)
