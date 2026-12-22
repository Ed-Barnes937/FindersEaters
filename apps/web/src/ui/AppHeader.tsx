import type { ReactNode } from 'react'

import styles from './AppHeader.module.scss'

export interface AppHeaderProps {
  /** The screen title, the page's one h1. */
  title: ReactNode
  /** A count or range under the title, such as "124 recipes". */
  subtitle?: ReactNode
  /** Icon buttons on the right, for navigation and rare actions. */
  actions?: ReactNode
}

/** The top bar of a screen: title, count and actions (design brief section 8). */
export function AppHeader({ title, subtitle, actions }: AppHeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.titles}>
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  )
}
