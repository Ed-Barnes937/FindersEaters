import { Outlet } from '@tanstack/react-router'

import styles from './AppShell.module.scss'
import { BottomNav } from './BottomNav.tsx'

/** The layout of the three destinations: the screen, then the bottom navigation. */
export function AppShell() {
  return (
    <div className={styles.shell}>
      <Outlet />
      <BottomNav />
    </div>
  )
}
