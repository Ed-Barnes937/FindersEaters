import { Link } from '@tanstack/react-router'

import styles from './BottomNav.module.scss'
import { cx } from './cx.ts'
import { PlanIcon, RecipesIcon, ShoppingIcon } from './icons.tsx'

const DESTINATIONS = [
  { to: '/recipes', label: 'Recipes', Icon: RecipesIcon },
  { to: '/plan', label: 'Plan', Icon: PlanIcon },
  { to: '/shopping', label: 'Shopping', Icon: ShoppingIcon },
] as const

/**
 * The three destinations, Recipes first (docs/spec/design-brief.md section 3).
 * The current one is marked by shape and weight as well as colour. Fixed to
 * the bottom of the screen, or inline where it is shown on its own.
 */
export function BottomNav({ placement = 'fixed' }: { placement?: 'fixed' | 'inline' }) {
  return (
    <nav className={cx(styles.nav, placement === 'fixed' && styles.fixed)} aria-label="Main">
      {DESTINATIONS.map(({ to, label, Icon }) => (
        <Link key={to} to={to} className={styles.item}>
          <span className={styles.indicator}>
            <Icon />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  )
}
