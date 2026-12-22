import { Button as BaseButton } from '@base-ui/react/button'
import type { ComponentProps } from 'react'

import styles from './Button.module.scss'
import { cx } from './cx.ts'

/** Primary: the one main action. Secondary: outlined. Quiet: a text action. */
export type ButtonVariant = 'primary' | 'secondary' | 'quiet'

export interface ButtonProps extends Omit<ComponentProps<typeof BaseButton>, 'className'> {
  variant?: ButtonVariant
  /** Large is the 48 px footer and answer height; default is the 44 px minimum. */
  size?: 'default' | 'large'
  fullWidth?: boolean
  className?: string
}

export function Button({
  variant = 'primary',
  size = 'default',
  fullWidth = false,
  className,
  ...props
}: ButtonProps) {
  return (
    <BaseButton
      {...props}
      className={cx(
        styles.button,
        styles[variant],
        size === 'large' && styles.large,
        fullWidth && styles.fullWidth,
        className,
      )}
    />
  )
}

export interface IconButtonProps extends Omit<ComponentProps<typeof BaseButton>, 'className'> {
  /** The accessible name; the icon itself is decorative. */
  label: string
  className?: string
}

/** A 44 px square button holding one icon, as in the app header. */
export function IconButton({ label, className, ...props }: IconButtonProps) {
  return <BaseButton aria-label={label} {...props} className={cx(styles.icon, className)} />
}
