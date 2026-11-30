'use client'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useEffect, useMemo } from 'react'
import AppLogo from '@/components/AppLogo'
import styles from './Nav.module.css'

const ROUTE_PAGES = new Set(['schedule', 'events', 'staff', 'standing-assignments', 'artist-memory', 'band-notes', 'settings', 'login'])

type SearchEvent = {
  id: number
  name: string
  date: string
  time: string | null
  notes?: string | null
  hidden_from_staffing?: boolean | null
}

type SearchStaff = {
  id: number
  name: string
  email: string | null
  role: string
  sub_role?: string | null
}

type SearchArtist = {
  id: number
  name: string
  usual_setup?: string | null
  last_seen_date?: string | null
  note_count?: number
  past_event_count?: number
}

function venueFromPath(path: string) {
  const [, first, second] = path.split('/')
  if (first && second && ROUTE_PAGES.has(second)) return first
  return ''
}

export default function Nav() {
  const path = usePathname()
  const router = useRouter()
  const [venueSlug, setVenueSlug] = useState(() => venueFromPath(path))
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [trialDaysLeft, setTrialDaysLeft] = useState<number | null>(null)
  const [accessLocked, setAccessLocked] = useState(false)
  const [checkoutLoading, setCheckoutLoading] = useState(false)
  const [checkoutError, setCheckoutError] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchEvents, setSearchEvents] = useState<SearchEvent[]>([])
  const [searchStaff, setSearchStaff] = useState<SearchStaff[]>([])
  const [searchArtists, setSearchArtists] = useState<SearchArtist[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const currentVenue = venueSlug || venueFromPath(path)

  useEffect(() => {
    const pathVenue = venueFromPath(path)
    if (pathVenue) setVenueSlug(pathVenue)
  }, [path])

  useEffect(() => {
    fetch('/api/me')
      .then(r => r.json())
      .then(data => {
        if (data.venueSlug) setVenueSlug(data.venueSlug)
        if (data.venueSlug && !data.isAdmin) {
          const pathVenue = venueFromPath(window.location.pathname)
          if (pathVenue && pathVenue !== data.venueSlug) {
            const [, , ...rest] = window.location.pathname.split('/')
            window.location.replace('/' + data.venueSlug + '/' + rest.join('/'))
            return
          }
        }
        if (data.subscription_status === 'trialing' && data.trial_ends_at) {
          const end = new Date(data.trial_ends_at).getTime()
          const daysLeft = Math.ceil((end - Date.now()) / 86400000)
          setTrialDaysLeft(daysLeft)
          if (daysLeft <= 0) setAccessLocked(true)
        }
        if (data.subscription_status === 'canceled' || data.subscription_status === 'expired') {
          setAccessLocked(true)
        }
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    setDrawerOpen(false)
    setSearchOpen(false)
  }, [path])

  useEffect(() => {
    if (!drawerOpen && !searchOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false)
      if (event.key === 'Escape') setSearchOpen(false)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [drawerOpen, searchOpen])

  const base = currentVenue ? '/' + currentVenue : ''

  useEffect(() => {
    if (!searchOpen) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setSearchLoading(true)
      setSearchError('')
      try {
        const q = searchQuery.trim()
        const [eventsRes, staffRes, artistsRes] = await Promise.all([
          fetch('/api/events', { signal: controller.signal }),
          fetch('/api/staff', { signal: controller.signal }),
          fetch('/api/artists?q=' + encodeURIComponent(q), { signal: controller.signal }),
        ])
        if (!eventsRes.ok || !staffRes.ok || !artistsRes.ok) {
          throw new Error('Search failed')
        }
        const [events, staff, artists] = await Promise.all([
          eventsRes.json(),
          staffRes.json(),
          artistsRes.json(),
        ])
        setSearchEvents(Array.isArray(events) ? events : [])
        setSearchStaff(Array.isArray(staff) ? staff : [])
        setSearchArtists(Array.isArray(artists) ? artists : [])
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          setSearchError('Search is having trouble right now.')
        }
      } finally {
        if (!controller.signal.aborted) setSearchLoading(false)
      }
    }, 140)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [searchOpen, searchQuery])

  async function startCheckout() {
    setCheckoutError('')
    setCheckoutLoading(true)
    try {
      const res = await fetch('/api/billing/checkout', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        setCheckoutError(data.error || 'Could not start checkout. Try again.')
        return
      }
      window.location.href = data.url
    } finally {
      setCheckoutLoading(false)
    }
  }

  const operationLinks = [
    { page: 'schedule', label: 'Schedule' },
    { page: 'events',   label: 'Events' },
    { page: 'staff',    label: 'Staff' },
  ]

  const communicationLinks = [
    { page: 'artist-memory', label: 'Artist Memory' },
    { page: 'messages', label: 'Messages', disabled: true },
  ]

  const adminLinks = [
    { page: 'settings', label: 'Settings' },
  ]

  function nav(page: string) {
    setDrawerOpen(false)
    setSearchOpen(false)
    router.push(currentVenue ? '/' + currentVenue + '/' + page : '/' + page)
  }

  async function logout() {
    setDrawerOpen(false)
    setSearchOpen(false)
    await fetch('/api/auth', { method: 'DELETE' })
    router.push(base ? base + '/login' : '/login')
    router.refresh()
  }

  const searchTerm = searchQuery.trim().toLowerCase()
  const quickLinks = [
    { page: 'schedule', label: 'Schedule', hint: 'This week, month, staffing' },
    { page: 'events', label: 'Events', hint: 'Shows, calendar sync, Build the Night' },
    { page: 'staff', label: 'Staff', hint: 'People, roles, invites' },
    { page: 'artist-memory', label: 'Artist Memory', hint: 'Bands, notes, setups' },
    { page: 'standing-assignments', label: 'Recurring Shifts', hint: 'Regular weekly staff' },
    { page: 'settings', label: 'Settings', hint: 'Venue, calendar, roles' },
  ]

  const eventResults = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return searchEvents
      .filter(event => !event.hidden_from_staffing)
      .filter(event => {
        if (!searchTerm) return new Date(event.date + 'T00:00:00') >= today
        return [event.name, event.date, event.time, event.notes].filter(Boolean).join(' ').toLowerCase().includes(searchTerm)
      })
      .slice(0, searchTerm ? 6 : 3)
  }, [searchEvents, searchTerm])

  const staffResults = useMemo(() => {
    return searchStaff
      .filter(staff => {
        if (!searchTerm) return false
        return [staff.name, staff.email, staff.role, staff.sub_role].filter(Boolean).join(' ').toLowerCase().includes(searchTerm)
      })
      .slice(0, 6)
  }, [searchStaff, searchTerm])

  const artistResults = useMemo(() => {
    return searchArtists
      .filter(artist => searchTerm ? true : false)
      .slice(0, 6)
  }, [searchArtists, searchTerm])

  const hasResults = eventResults.length > 0 || staffResults.length > 0 || artistResults.length > 0

  function formatDate(value: string) {
    const date = new Date(value + 'T00:00:00')
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  function roleLabel(role: string, subRole?: string | null) {
    if (subRole === 'bar_back') return 'Bar Back'
    if (subRole === 'bartender') return 'Bartender'
    if (role === 'bar_staff') return 'Bar Staff'
    if (role === 'door_staff') return 'Door Staff'
    if (role === 'sound_engineer') return 'Sound Engineer'
    if (role === 'security') return 'Security'
    return role.replace(/_/g, ' ')
  }

  return (
    <>
      {accessLocked && (
        <div className={styles.lockScrim} role="dialog" aria-modal="true" aria-labelledby="trial-lock-title">
          <section className={styles.lockCard}>
            <AppLogo className={styles.lockIcon} imageClassName={styles.lockIconImage} alt="" />
            <h2 id="trial-lock-title">Your free trial has ended</h2>
            <p>
              Your shows, staff, and settings are all saved. Subscribe to pick up right where
              you left off — $99/month, every feature included.
            </p>
            <p className={styles.lockNote}>
              Your staff can still see their shifts, and reminder emails keep going out.
            </p>
            {checkoutError && <p className={styles.lockError}>{checkoutError}</p>}
            <button type="button" className={styles.lockSubscribe} onClick={startCheckout} disabled={checkoutLoading}>
              {checkoutLoading ? 'Opening checkout…' : 'Subscribe — $99/month'}
            </button>
            <button type="button" className={styles.lockSignOut} onClick={logout}>Sign out</button>
          </section>
        </div>
      )}
      <header className={styles.mobileBar}>
        <button
          className={styles.menuButton}
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation"
          aria-expanded={drawerOpen}
        >
          ☰
        </button>
        <button className={styles.mobileTitle} onClick={() => nav('schedule')}>
          <AppLogo className={styles.mobileLogoMark} imageClassName={styles.mobileLogoImage} alt="" />
          <span>RR Schedule</span>
        </button>
        <button
          className={styles.searchButton}
          onClick={() => {
            setDrawerOpen(false)
            setSearchOpen(true)
          }}
          aria-label="Search"
          aria-expanded={searchOpen}
        >
          ⌕
        </button>
      </header>

      {drawerOpen && <button className={styles.drawerBackdrop} onClick={() => setDrawerOpen(false)} aria-label="Close navigation" />}

      {searchOpen && (
        <div className={styles.searchScrim} role="dialog" aria-modal="true" aria-labelledby="mobile-search-title">
          <section className={styles.searchSheet}>
            <div className={styles.searchHeader}>
              <div>
                <span className={styles.searchEyebrow}>Search RR Schedule</span>
                <h2 id="mobile-search-title">Find anything</h2>
              </div>
              <button className={styles.searchClose} onClick={() => setSearchOpen(false)} aria-label="Close search">
                ×
              </button>
            </div>
            <label className={styles.searchInputWrap}>
              <span>⌕</span>
              <input
                autoFocus
                value={searchQuery}
                onChange={event => setSearchQuery(event.target.value)}
                placeholder="Event, person, band note, setting..."
              />
            </label>

            {!searchTerm && (
              <div className={styles.quickGrid}>
                {quickLinks.map(link => (
                  <button key={link.page} className={styles.quickLink} onClick={() => nav(link.page)}>
                    <strong>{link.label}</strong>
                    <span>{link.hint}</span>
                  </button>
                ))}
              </div>
            )}

            {searchTerm && (
              <div className={styles.searchResults}>
                {searchError && <p className={styles.searchState}>{searchError}</p>}
                {!searchError && searchLoading && <p className={styles.searchState}>Searching...</p>}
                {!searchError && !searchLoading && !hasResults && <p className={styles.searchState}>No matches yet.</p>}

                {eventResults.length > 0 && (
                  <div className={styles.searchSection}>
                    <span>Events</span>
                    {eventResults.map(event => (
                      <button key={event.id} className={styles.searchResult} onClick={() => nav('events')}>
                        <strong>{event.name}</strong>
                        <small>{formatDate(event.date)}{event.time ? ' · ' + event.time : ''}</small>
                      </button>
                    ))}
                  </div>
                )}

                {staffResults.length > 0 && (
                  <div className={styles.searchSection}>
                    <span>Staff</span>
                    {staffResults.map(staff => (
                      <button key={staff.id} className={styles.searchResult} onClick={() => nav('staff')}>
                        <strong>{staff.name}</strong>
                        <small>{roleLabel(staff.role, staff.sub_role)}{staff.email ? ' · ' + staff.email : ''}</small>
                      </button>
                    ))}
                  </div>
                )}

                {artistResults.length > 0 && (
                  <div className={styles.searchSection}>
                    <span>Artist Memory</span>
                    {artistResults.map(artist => (
                      <button key={artist.id} className={styles.searchResult} onClick={() => nav('artist-memory')}>
                        <strong>{artist.name}</strong>
                        <small>
                          {artist.past_event_count || 0} show{artist.past_event_count === 1 ? '' : 's'}
                          {artist.note_count ? ' · ' + artist.note_count + ' note' + (artist.note_count === 1 ? '' : 's') : ''}
                        </small>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      <nav className={`${styles.nav} ${drawerOpen ? styles.drawerOpen : ''}`} aria-label="Application navigation">
        <div className={styles.brandBlock}>
          <button className={styles.logo} onClick={() => nav('schedule')} aria-label="Go to schedule">
            <AppLogo className={styles.logoMark} imageClassName={styles.logoImage} alt="" priority />
            <span>RR Schedule</span>
          </button>
          <span className={styles.productLabel}>Venue operations</span>
        </div>

        <div className={styles.links}>
          <div className={styles.group}>
            <span className={styles.groupLabel}>Operations</span>
            {operationLinks.map(l => (
              <button
                key={l.page}
                onClick={() => nav(l.page)}
                className={styles.link + (path.endsWith('/' + l.page) ? ' ' + styles.active : '')}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className={styles.group}>
            <span className={styles.groupLabel}>Communication</span>
            {communicationLinks.map(l => (
              <button
                key={l.page}
                onClick={() => !l.disabled && nav(l.page)}
                className={[
                  styles.link,
                  path.endsWith('/' + l.page) ? styles.active : '',
                  l.disabled ? styles.disabled : '',
                ].filter(Boolean).join(' ')}
                disabled={l.disabled}
              >
                {l.label}
              </button>
            ))}
          </div>

          <div className={styles.group}>
            <span className={styles.groupLabel}>Administration</span>
            {adminLinks.map(l => (
              <button
                key={l.page}
                onClick={() => nav(l.page)}
                className={styles.link + (path.endsWith('/' + l.page) ? ' ' + styles.active : '')}
              >
                {l.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.footer}>
          {trialDaysLeft !== null && (
            <button className={styles.trialChip} onClick={() => nav('settings')}>
              {trialDaysLeft > 0
                ? `Trial · ${trialDaysLeft} day${trialDaysLeft === 1 ? '' : 's'} left`
                : 'Trial ended'}
            </button>
          )}
          <button className={styles.logout} onClick={logout}>Sign Out</button>
        </div>
      </nav>
    </>
  )
}
