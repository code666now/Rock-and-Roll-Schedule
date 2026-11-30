'use client'
import { useEffect, useState } from 'react'
import AppLogo from '@/components/AppLogo'
import { useToast } from '@/components/Toast'
import styles from './login.module.css'

export default function LoginPage() {
  const [mode, setMode] = useState<'venue' | 'staff'>('venue')
  const [slug, setSlug] = useState('')
  const [password, setPassword] = useState('')
  const [email, setEmail] = useState('')
  const [staffPassword, setStaffPassword] = useState('')
  const [showStaffPassword, setShowStaffPassword] = useState(false)
  const [adminMode, setAdminMode] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [forgotLoading, setForgotLoading] = useState(false)
  const { showToast } = useToast()

  async function forgotVenue() {
    const identifier = slug.trim()
    if (!identifier) {
      showToast('Enter your Venue ID or contact email above first', { variant: 'warning' })
      return
    }
    setForgotLoading(true)
    try {
      const res = await fetch('/api/auth/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier }),
      })
      if (res.status === 429) {
        showToast('Too many reset requests. Try again later.', { variant: 'error' })
        return
      }
      showToast('If that venue exists, a reset link is on its way to its contact email.', { variant: 'info' })
    } finally {
      setForgotLoading(false)
    }
  }

  async function forgotStaff() {
    const address = email.trim()
    if (!address) {
      showToast('Enter your email above first', { variant: 'warning' })
      return
    }
    setForgotLoading(true)
    try {
      const res = await fetch('/api/staff-auth/forgot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: address }),
      })
      if (res.status === 429) {
        showToast('Too many reset requests. Try again later.', { variant: 'error' })
        return
      }
      showToast('If that email is on a team, a reset link is on its way.', { variant: 'info' })
    } finally {
      setForgotLoading(false)
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('mode') === 'staff') setMode('staff')
    if (params.get('admin') === '1') {
      setMode('venue')
      setAdminMode(true)
      setSlug('__admin__')
    }
  }, [])

  async function submitVenue(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, password }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error || 'Login failed'); return }
      document.location.replace(data.redirectTo || (data.isAdmin ? '/admin' : '/' + data.slug + '/schedule'))
    } finally {
      setLoading(false)
    }
  }

  async function submitStaff(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/staff-auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: staffPassword }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error || 'Login failed'); return }
      document.location.replace('/my-shifts')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.box}>
        <AppLogo className={styles.logo} imageClassName={styles.logoImage} priority />
        <h1 className={styles.title}>Rock &amp; Roll Schedule</h1>
        <div className={styles.toggle}>
          <button
            className={`${styles.toggleBtn} ${mode === 'venue' ? styles.toggleActive : ''}`}
            onClick={() => { setMode('venue'); setError('') }}
          >Venue Manager</button>
          <button
            className={`${styles.toggleBtn} ${mode === 'staff' ? styles.toggleActive : ''}`}
            onClick={() => { setMode('staff'); setError('') }}
          >Staff</button>
        </div>
        {mode === 'venue' ? (
          <>
            <p className={styles.sub}>{adminMode ? 'Sign in to manage all venues' : 'Sign in to manage your venue'}</p>
            <form onSubmit={submitVenue} className={styles.form}>
              <div className="field">
                <label className="label">{adminMode ? 'Admin ID' : 'Venue ID'}</label>
                <input name="slug" placeholder={adminMode ? '__admin__' : 'e.g. velvet-hollow'} value={slug} onChange={e => setSlug(e.target.value.toLowerCase())} required autoFocus />
              </div>
              <div className="field">
                <label className="label">Password</label>
                <input name="password" type="password" placeholder="••••••••" value={password} onChange={e => setPassword(e.target.value)} required />
              </div>
              {error && <p className={styles.error}>{error}</p>}
              <button type="submit" className="btn btn-primary" style={{width:'100%'}} disabled={loading}>
                {loading ? 'Signing in…' : 'Sign In'}
              </button>
              <button type="button" className={styles.forgotLink} onClick={forgotVenue} disabled={forgotLoading}>
                {forgotLoading ? 'Sending…' : 'Forgot password?'}
              </button>
            </form>
          </>
        ) : (
          <>
            <p className={styles.sub}>View your upcoming shifts</p>
            <form onSubmit={submitStaff} className={styles.form}>
              <div className="field">
                <label className="label">Your Email</label>
                <input type="email" placeholder="your@email.com" value={email} onChange={e => setEmail(e.target.value)} required autoFocus />
              </div>
              <div className="field">
                <label className="label">Password</label>
                <div className={styles.passwordWrap}>
                  <input
                    type={showStaffPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    value={staffPassword}
                    onChange={e => setStaffPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className={styles.eyeBtn}
                    aria-label={showStaffPassword ? 'Hide passcode' : 'Show passcode'}
                    onClick={() => setShowStaffPassword(current => !current)}
                  >
                    {showStaffPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
              {error && <p className={styles.error}>{error}</p>}
              <button type="submit" className="btn btn-primary" style={{width:'100%'}} disabled={loading}>
                {loading ? 'Signing in…' : 'View My Shifts'}
              </button>
              <button type="button" className={styles.forgotLink} onClick={forgotStaff} disabled={forgotLoading}>
                {forgotLoading ? 'Sending…' : 'Forgot passcode?'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
