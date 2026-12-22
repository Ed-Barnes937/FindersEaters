import { Link } from '@tanstack/react-router'

import styles from './BottomNav.module.scss'
import { PlanIcon, RecipesIcon, ShoppingIcon } from './icons.tsx'

const DESTINATIONS = [
  { to: '/recipes', label: 'Recipes', Icon: RecipesIcon },
  { to: '/plan', label: 'Plan', Icon: PlanIcon },
  { to: '/shopping', label: 'Shopping', Icon: ShoppingIcon },
] as const

/**
 * The three destinations, Recipes first (docs/spec/design-brief.md section 3).
 * The current one is marked by shape and weight as well as colour.
 */
export function BottomNav() {
  return (
    <nav className={styles.nav} aria-label="Main">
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
