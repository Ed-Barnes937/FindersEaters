import { useNavigate } from '@tanstack/react-router'

import { OfflineBanner } from '../offline/OfflineBanner.tsx'
import { AppHeader } from '../ui/AppHeader.tsx'
import { Button, IconButton } from '../ui/Button.tsx'
import { SettingsIcon } from '../ui/icons.tsx'
import styles from './RecipesPage.module.scss'

/**
 * Recipes, the start screen (docs/spec/search-and-library.md). Until recipes
 * can be stored it is always the empty library: "No recipes yet" and the three
 * capture routes as buttons, with no search box, chips or Filters. Text only,
 * no illustration (build decision D4).
 */
export function RecipesPage() {
  const navigate = useNavigate()
  return (
    <div className={styles.page}>
      <AppHeader
        title="Recipes"
        actions={
          <IconButton label="Settings" onClick={() => void navigate({ to: '/settings' })}>
            <SettingsIcon />
          </IconButton>
        }
      />
      <OfflineBanner
        offline="You're offline. Recipes need a connection."
        className={styles.offline}
      />
      <main className={styles.empty}>
        <h2 className={styles.heading}>No recipes yet</h2>
        <p className={styles.body}>
          Bring in the recipes you already cook. Each one is saved straight away and read for you.
        </p>
        <div className={styles.routes}>
          <Button size="large" fullWidth onClick={() => void navigate({ to: '/import/paste' })}>
            Paste a link
          </Button>
          <Button
            variant="secondary"
            size="large"
            fullWidth
            onClick={() => void navigate({ to: '/import/share' })}
          >
            Share from your phone
          </Button>
          <Button
            variant="secondary"
            size="large"
            fullWidth
            onClick={() => void navigate({ to: '/import/manual' })}
          >
            Type one in
          </Button>
        </div>
      </main>
    </div>
  )
}
