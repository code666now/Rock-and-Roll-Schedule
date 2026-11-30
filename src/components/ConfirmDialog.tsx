'use client'
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import styles from './ConfirmDialog.module.css'

export type ConfirmOptions = {
  title: string
  body: string
  /** Optional quieter line explaining what is kept or what happens next. */
  detail?: string
  confirmLabel?: string
  cancelLabel?: string
  footer?: ReactNode
  /** 'danger' for destructive actions, 'primary' for consequential-but-safe ones. */
  tone?: 'danger' | 'primary'
}

type ConfirmContextValue = {
  confirm: (options: ConfirmOptions) => Promise<boolean>
}

const ConfirmContext = createContext<ConfirmContextValue | null>(null)

export function useConfirm(): ConfirmContextValue['confirm'] {
  const ctx = useContext(ConfirmContext)
  if (!ctx) throw new Error('useConfirm must be used inside <ConfirmProvider>')
  return ctx.confirm
}

export default function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null)
  const resolver = useRef<((value: boolean) => void) | null>(null)

  const close = useCallback((value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
    setOptions(null)
  }, [])

  const confirm = useCallback((next: ConfirmOptions) => {
    return new Promise<boolean>(resolve => {
      resolver.current?.(false)
      resolver.current = resolve
      setOptions(next)
    })
  }, [])

  useEffect(() => {
    if (!options) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [options, close])

  const tone = options?.tone || 'danger'

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {options && (
        <div className={styles.scrim} onMouseDown={() => close(false)}>
          <section
            className={styles.modal}
            onMouseDown={event => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
          >
            <div className={`${styles.icon} ${tone === 'danger' ? styles.iconDanger : styles.iconPrimary}`} aria-hidden="true">
              {tone === 'danger' ? '!' : '?'}
            </div>
            <h2 id="confirm-dialog-title">{options.title}</h2>
            <p className={styles.body}>{options.body}</p>
            {options.detail && <div className={styles.detail}>{options.detail}</div>}
            <div className={styles.actions}>
              <button type="button" className="btn btn-ghost" onClick={() => close(false)} autoFocus>
                {options.cancelLabel || 'Cancel'}
              </button>
              <button
                type="button"
                className={tone === 'danger' ? 'btn btn-danger' : 'btn btn-primary'}
                onClick={() => close(true)}
              >
                {options.confirmLabel || 'Confirm'}
              </button>
            </div>
            {options.footer && <div className={styles.footer}>{options.footer}</div>}
          </section>
        </div>
      )}
    </ConfirmContext.Provider>
  )
}
