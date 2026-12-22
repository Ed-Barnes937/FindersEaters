import { Toast } from '@base-ui/react/toast'
import { useCallback, type ReactNode } from 'react'

import styles from './UndoToast.module.scss'

/** Every destructive or bulk action offers Undo for 4 s (docs/spec/v0.1.md). */
export const UNDO_TOAST_MS = 4000

/**
 * Hosts the undo toasts for the whole app: one at a time, low in the thumb
 * zone above the bottom navigation. A newer toast replaces the one showing.
 */
export function UndoToastProvider({ children }: { children: ReactNode }) {
  return (
    <Toast.Provider timeout={UNDO_TOAST_MS} limit={1}>
      {children}
      <Toast.Portal>
        <Toast.Viewport className={styles.viewport}>
          <Toasts />
        </Toast.Viewport>
      </Toast.Portal>
    </Toast.Provider>
  )
}

function Toasts() {
  const { toasts } = Toast.useToastManager()
  return toasts.map((toast) => (
    <Toast.Root key={toast.id} toast={toast} className={styles.toast}>
      <Toast.Content className={styles.content}>
        <Toast.Title className={styles.message} />
        <Toast.Action className={styles.undo} />
      </Toast.Content>
    </Toast.Root>
  ))
}

/**
 * Returns `showNotice(message)`: the same toast, for 4 s, with nothing to
 * undo, for things that happened rather than things the person did.
 */
export function useNoticeToast(): (message: string) => void {
  const manager = Toast.useToastManager()
  return useCallback(
    (message) => void manager.add({ title: message, timeout: UNDO_TOAST_MS }),
    [manager],
  )
}

/**
 * Returns `showUndo(message, onUndo)`. Undo pressed inside the window calls
 * `onUndo` once and closes the toast; when the window ends the toast goes and
 * the action stands.
 */
export function useUndoToast(): (message: string, onUndo: () => void) => void {
  const manager = Toast.useToastManager()
  return useCallback(
    (message, onUndo) => {
      const id = manager.add({
        title: message,
        timeout: UNDO_TOAST_MS,
        actionProps: {
          children: 'Undo',
          onClick: () => {
            manager.close(id)
            onUndo()
          },
        },
      })
    },
    [manager],
  )
}
