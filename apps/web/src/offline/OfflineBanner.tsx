import { useEffect, useState, type ReactNode } from 'react'

import { cx } from '../ui/cx.ts'
import { CheckIcon, OfflineIcon } from '../ui/icons.tsx'
import styles from './OfflineBanner.module.scss'
import { useOnlineStatus } from './use-online-status.ts'

/** How long the back-online moment shows: "a brief" one (docs/spec/design-brief.md 6.9). */
export const BACK_ONLINE_MS = 3000

type Phase = 'online' | 'offline' | 'back-online'

/**
 * Online, offline, or just back online. Only a reconnect seen by this screen
 * is a back-online moment: a screen that opens online shows nothing.
 */
function useConnectionPhase(): Phase {
  const online = useOnlineStatus()
  const [seen, setSeen] = useState(online)
  const [phase, setPhase] = useState<Phase>(online ? 'online' : 'offline')
  if (online !== seen) {
    setSeen(online)
    setPhase(online ? 'back-online' : 'offline')
  }

  useEffect(() => {
    if (phase !== 'back-online') return
    const timer = setTimeout(() => setPhase('online'), BACK_ONLINE_MS)
    return () => clearTimeout(timer)
  }, [phase])

  return phase
}

export interface OfflineBannerProps {
  /**
   * What the amber banner says while offline, in the screen's own words, such
   * as "You're offline. Recipes need a connection.".
   */
  offline?: ReactNode
  /** What the green banner says for a moment on reconnect, such as "Synced". */
  backOnline?: ReactNode
  /**
   * Places the banner on the screen: it has no margins of its own. Under a
   * header the prototypes inset it to the screen's margins.
   */
  className?: string
}

/**
 * The offline indicator (#33): every screen places it under its header, as
 * the prototypes do, and may give it its own words. The live region stays in
 * the page while online, so each change is announced politely.
 */
export function OfflineBanner({
  offline = "You're offline",
  backOnline = 'Back online',
  className,
}: OfflineBannerProps) {
  const phase = useConnectionPhase()
  const banner = cx(styles.banner, className)
  return (
    <div role="status">
      {phase === 'offline' && (
        <p className={cx(banner, styles.offline)}>
          <OfflineIcon />
          <span>{offline}</span>
        </p>
      )}
      {phase === 'back-online' && (
        <p className={cx(banner, styles.backOnline)}>
          <CheckIcon />
          <span>{backOnline}</span>
        </p>
      )}
    </div>
  )
}
