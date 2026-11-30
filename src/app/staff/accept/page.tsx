'use client'
import { useEffect, useState } from 'react'
import AppLogo from '@/components/AppLogo'
import styles from '@/app/login/login.module.css'

export default function StaffAcceptPage() {
  const [token, setToken] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const nextToken = new URLSearchParams(window.location.search).get('token') || ''
    setToken(nextToken)
    if (!nextToken) {
      setError('Missing invite token')
      setLoading(false)
      return
    }
    fetch('/api/staff-invite?token=' + encodeURIComponent(nextToken))
      .then(async res => {
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Invite link is invalid')
        setName(data.name || '')
        setEmail(data.email || '')
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (password.length < 8) { setError('Passcode must be at least 8 characters'); return }
    if (password !== confirm) { setError('Passcodes do not match'); return }
    setSaving(true)
    try {
      const res = await fetch('/api/staff-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error || 'Could not set passcode'); return }
      document.location.replace('/my-shifts')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={styles.page}>
      <div className={styles.box}>
        <AppLogo className={styles.logo} imageClassName={styles.logoImage} priority />
        <h1 className={styles.title}>Set Your Passcode</h1>
        {loading ? (
          <p className={styles.sub}>Checking invite...</p>
        ) : error && !name ? (
          <>
            <p className={styles.error}>{error}</p>
            <a className="btn btn-primary" href="/login?mode=staff" style={{width:'100%', display:'inline-block'}}>Staff Login</a>
          </>
        ) : (
          <>
            <p className={styles.sub}>{name} · {email}</p>
            <form onSubmit={submit} className={styles.form}>
              <div className="field">
                <label className="label">New Passcode</label>
                <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" required autoFocus />
              </div>
              <div className="field">
                <label className="label">Confirm Passcode</label>
                <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Type it again" required />
              </div>
              {error && <p className={styles.error}>{error}</p>}
              <button type="submit" className="btn btn-primary" style={{width:'100%'}} disabled={saving}>
                {saving ? 'Saving...' : 'Set Passcode & View Shifts'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  )
}
