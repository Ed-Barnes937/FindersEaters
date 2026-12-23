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

/** A gear, as in wireframe 12 (decision D16). Sliders are kept for Filters. */
export function SettingsIcon() {
  return (
    <Icon>
      <path d="M10.2 4.6L10.5 2.1H13.5L13.8 4.6L16 5.5L17.9 4L20 6.1L18.5 8L19.4 10.2L21.9 10.5V13.5L19.4 13.8L18.5 16L20 17.9L17.9 20L16 18.5L13.8 19.4L13.5 21.9H10.5L10.2 19.4L8 18.5L6.1 20L4 17.9L5.5 16L4.6 13.8L2.1 13.5V10.5L4.6 10.2L5.5 8L4 6.1L6.1 4L8 5.5z" />
      <circle cx="12" cy="12" r="3" />
    </Icon>
  )
}
