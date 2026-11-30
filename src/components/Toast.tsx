'use client'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import styles from './Toast.module.css'

export type ToastVariant = 'success' | 'error' | 'warning' | 'info'

export type ToastAction = {
  label: string
  onClick: () => void
}

export type ToastOptions = {
  variant?: ToastVariant
  action?: ToastAction
  /** Milliseconds before auto-dismiss. Ignored for errors, which stay until dismissed. */
  duration?: number
}

type ToastItem = {
  id: number
  message: string
  variant: ToastVariant
  action?: ToastAction
  duration: number
}

type ToastContextValue = {
  showToast: (message: string, options?: ToastOptions) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

const DEFAULT_DURATION: Record<ToastVariant, number> = {
  success: 3000,
  info: 4000,
  warning: 5000,
  error: 0, // errors persist until dismissed
}

const VARIANT_ICON: Record<ToastVariant, string> = {
  success: '✓',
  error: '✕',
  warning: '!',
  info: 'i',
}

const MAX_VISIBLE = 3

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>')
  return ctx
}

export default function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const nextId = useRef(1)
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id)
    if (timer) {
      clearTimeout(timer)
      timers.current.delete(id)
    }
    setToasts(current => current.filter(t => t.id !== id))
  }, [])

  const showToast = useCallback((message: string, options?: ToastOptions) => {
    const variant = options?.variant || 'success'
    const duration = options?.duration ?? DEFAULT_DURATION[variant]
    const id = nextId.current++
    const item: ToastItem = { id, message, variant, action: options?.action, duration }
    setToasts(current => [...current, item].slice(-MAX_VISIBLE))
    if (duration > 0) {
      const timer = setTimeout(() => dismiss(id), duration)
      timers.current.set(id, timer)
    }
  }, [dismiss])

  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach(timer => clearTimeout(timer))
      pending.clear()
    }
  }, [])

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className={styles.stack} aria-live="polite" aria-atomic="false">
        {toasts.map(t => (
          <div key={t.id} className={`${styles.toast} ${styles[t.variant]}`} role={t.variant === 'error' ? 'alert' : 'status'}>
            <span className={styles.icon} aria-hidden="true">{VARIANT_ICON[t.variant]}</span>
            <span className={styles.message}>{t.message}</span>
            {t.action && (
              <button
                type="button"
                className={styles.action}
                onClick={() => {
                  dismiss(t.id)
                  t.action?.onClick()
                }}
              >
                {t.action.label}
              </button>
            )}
            {(t.variant === 'error' || t.duration === 0) && (
              <button type="button" className={styles.close} aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                ×
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
