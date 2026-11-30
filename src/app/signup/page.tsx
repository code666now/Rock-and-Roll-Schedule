'use client'
import { useState } from 'react'
import Link from 'next/link'
import AppLogo from '@/components/AppLogo'
import styles from '../login/login.module.css'

export default function SignupPage() {
  const [venueName, setVenueName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ venue_name: venueName, email, password }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error || 'Could not create your venue'); return }
      document.location.replace(data.redirectTo || '/onboarding')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.box}>
        <AppLogo className={styles.logo} imageClassName={styles.logoImage} priority />
        <h1 className={styles.title}>Start your 30-day trial</h1>
        <p className={styles.sub}>Every feature included. No card needed to start.</p>
        <form onSubmit={submit} className={styles.form}>
          <div className="field">
            <label className="label">Venue Name</label>
            <input
              placeholder="e.g. The Velvet Hollow"
              value={venueName}
              onChange={e => setVenueName(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="field">
            <label className="label">Your Email</label>
            <input
              type="email"
              placeholder="you@yourvenue.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label className="label">Create a Password</label>
            <div className={styles.passwordWrap}>
              <input
                type={showPassword ? 'text' : 'password'}
                placeholder="At least 8 characters"
                value={password}
                onChange={e => setPassword(e.target.value)}
                minLength={8}
                required
              />
              <button
                type="button"
                className={styles.eyeBtn}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword(current => !current)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          {error && <p className={styles.error}>{error}</p>}
          <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loading}>
            {loading ? 'Setting up your venue…' : 'Create My Venue'}
          </button>
        </form>
        <p className={styles.sub} style={{ marginTop: 16 }}>
          Already have a venue? <Link href="/login" style={{ textDecoration: 'underline' }}>Sign in</Link>
        </p>
      </div>
    </div>
  )
}
