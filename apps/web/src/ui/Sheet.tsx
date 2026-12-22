import { Drawer } from '@base-ui/react/drawer'
import type { ComponentProps, ReactElement, ReactNode } from 'react'

import { cx } from './cx.ts'
import styles from './Sheet.module.scss'

type RootProps = ComponentProps<typeof Drawer.Root>

export interface SheetProps {
  /** The control that opens the sheet; leave out when `open` is controlled. */
  trigger?: ReactElement
  title: ReactNode
  description?: ReactNode
  /** Sticky footer, usually one primary button. */
  footer?: ReactNode
  children?: ReactNode
  /** Full height, as the Recipes filter sheet is on a phone. */
  fullHeight?: boolean
  open?: RootProps['open']
  onOpenChange?: RootProps['onOpenChange']
}

/**
 * A bottom sheet for a secondary task (docs/spec/design-brief.md section 3).
 * It closes on Escape, on a tap on the scrim, on a swipe down and from any
 * `SheetClose` inside it, and gives focus back to what opened it.
 */
export function Sheet({
  trigger,
  title,
  description,
  footer,
  children,
  fullHeight = false,
  open,
  onOpenChange,
}: SheetProps) {
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      {trigger && <Drawer.Trigger render={trigger} />}
      <Drawer.Portal>
        <Drawer.Backdrop className={styles.scrim} />
        <Drawer.Viewport className={styles.viewport}>
          <Drawer.Popup className={cx(styles.sheet, fullHeight && styles.full)}>
            <div className={styles.handle} aria-hidden="true" />
            <div className={styles.header}>
              <Drawer.Title className={styles.title}>{title}</Drawer.Title>
              {description && (
                <Drawer.Description className={styles.description}>
                  {description}
                </Drawer.Description>
              )}
            </div>
            <Drawer.Content className={styles.body}>{children}</Drawer.Content>
            {footer && <div className={styles.footer}>{footer}</div>}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}

/** Closes the sheet it sits in; pass a `render` element to make it a Button. */
export const SheetClose = Drawer.Close
