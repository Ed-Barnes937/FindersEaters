// Line icons drawn for the app (decision D4), sized by --icon-size and coloured
// by the text around them. Decorative: the control carries the name.
import type { SVGProps } from 'react'

import styles from './icons.module.scss'

function Icon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={styles.icon}
      {...props}
    />
  )
}

export function RecipesIcon() {
  return (
    <Icon>
      <path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5c-.8 0-1.5-.7-1.5-1.5z" />
      <path d="M20 5.5c0-.8-.7-1.5-1.5-1.5H13v16h5.5c.8 0 1.5-.7 1.5-1.5z" />
    </Icon>
  )
}

export function PlanIcon() {
  return (
    <Icon>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </Icon>
  )
}

export function ShoppingIcon() {
  return (
    <Icon>
      <path d="M3 9h18l-1.8 9.2a2 2 0 0 1-2 1.8H6.8a2 2 0 0 1-2-1.8z" />
      <path d="M8 9l3-5M16 9l-3-5" />
    </Icon>
  )
}

export function PlusIcon() {
  return (
    <Icon>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  )
}

/** The offline banner's struck-through signal, as in the prototypes. */
export function OfflineIcon() {
  return (
    <Icon>
      <path d="M3 3l18 18M8.6 16.4a5 5 0 0 1 6.8 0M5.2 13a9.8 9.8 0 0 1 4.6-2.6M18.8 13a9.8 9.8 0 0 0-2.3-1.6M2 9.4a15 15 0 0 1 4-2.5M22 9.4A15 15 0 0 0 11 5.6M12 20h.01" />
    </Icon>
  )
}

export function CheckIcon() {
  return (
    <Icon>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </Icon>
  )
}

export function SettingsIcon() {
  return (
    <Icon>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </Icon>
  )
}
