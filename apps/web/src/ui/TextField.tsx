import { Field } from '@base-ui/react/field'
import type { ComponentProps, ReactNode } from 'react'

import styles from './TextField.module.scss'

export interface TextFieldProps extends Omit<ComponentProps<typeof Field.Control>, 'className'> {
  label: ReactNode
  /** Help shown under the box. */
  description?: ReactNode
  /** When set, the field is invalid and this is said under the box. */
  error?: ReactNode
}

/** A labelled one-line text box with optional help and an error in words. */
export function TextField({ label, description, error, disabled, ...props }: TextFieldProps) {
  return (
    <Field.Root invalid={error != null} disabled={disabled} className={styles.field}>
      <Field.Label className={styles.label}>{label}</Field.Label>
      <Field.Control {...props} className={styles.control} />
      {description && (
        <Field.Description className={styles.description}>{description}</Field.Description>
      )}
      {error != null && (
        <Field.Error match className={styles.error}>
          {error}
        </Field.Error>
      )}
    </Field.Root>
  )
}
