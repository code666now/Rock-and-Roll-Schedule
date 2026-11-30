'use client'
import { useEffect, useState, useCallback, useRef } from 'react'
import AppLogo from '@/components/AppLogo'
import { useToast } from '@/components/Toast'
import styles from './shifts.module.css'

interface VenueEvent {
  id: number
  name: string
  date: string
  time: string | null
  notes: string | null
  event_schedule: string | null
  maps_url: string | null
  parking_instructions: string | null
  load_in_notes: string | null
  green_room_notes: string | null
  venue_contact_name: string | null
  venue_contact_phone: string | null
  venue_contact_email: string | null
  assigned_staff_id: number | null
  assigned_staff_name: string | null
  request_status: 'requested' | 'approved' | 'declined' | null
  coverage_request_id: number | null
  coverage_status: 'coverage_needed' | 'resolved' | 'cancelled' | null
  coverage_note: string | null
  coverage_volunteer_status: 'volunteer' | 'approved' | 'declined' | null
  is_mine: boolean
  venue_name: string
  venue_address: string | null
  assignment_id: number | null
  assistant_prep_notes: string | null
  engineer_notes: string | null
  estimated_setup: string | null
  prep_confidence: string | null
  linked_artists: Array<{
    id: number
    name: string
    usual_setup: string | null
    instagram_handle?: string | null
    tiktok_url?: string | null
    spotify_url?: string | null
    bandcamp_url?: string | null
    website_url?: string | null
  }>
  prep_notes: Array<{ id: number; note_type: string; body: string; created_by: string | null; created_at: string }>
  event_updates: Array<{ id: number; category: string; message: string; target_scope: string; target_roles: string[]; created_at: string }>
  event_activity: Array<{ id: number; activity_type: string; message: string; created_at: string }>
}

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
const ROLE_LABELS: Record<string, string> = {
  sound_engineer: 'Sound Engineer',
  bar_staff: 'Bar Staff',
  door_staff: 'Door Staff',
  security: 'Security',
}

const UPDATE_CATEGORY_LABELS: Record<string, string> = {
  venue_ops: 'Venue Ops',
  bar: 'Bar',
  production: 'Production',
  door: 'Door',
  hospitality: 'Hospitality',
  artist: 'Artist',
  guest_list: 'Guest List',
}

function fmtDate(d: string) {
  return new Date(d.split('T')[0] + 'T12:00:00').toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short'
  })
}

function fmtTime(t: string | null) {
  if (!t) return ''
  const [h, m] = t.split(':')
  const hr = parseInt(h)
  return `${hr > 12 ? hr - 12 : hr || 12}:${m}${hr >= 12 ? 'pm' : 'am'}`
}

function socialHref(kind: string, value?: string | null) {
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  if (kind === 'instagram') return `https://instagram.com/${value.replace(/^@/, '')}`
  return value
}

function roleLabel(role: string) {
  return ROLE_LABELS[role] || role
}

function greetingFor(date: Date) {
  const hour = date.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

function displayText(value: unknown) {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const text = String(value).trim()
  return text && text !== '0' ? text : ''
}

function hasPrepContent(ev: VenueEvent) {
  return Boolean(
    displayText(ev.assistant_prep_notes) ||
    displayText(ev.engineer_notes) ||
    displayText(ev.estimated_setup) ||
    (ev.linked_artists?.length ?? 0) > 0 ||
    (ev.prep_notes?.length ?? 0) > 0
  )
}

function calendarDateTime(dateStr: string, time: string | null, fallbackHour = 9) {
  const [year, month, day] = dateStr.split('T')[0].split('-').map(Number)
  const [hour = String(fallbackHour), minute = '00'] = (time || `${fallbackHour}:00`).split(':')
  return new Date(year, month - 1, day, Number(hour), Number(minute), 0)
}

function googleCalendarStamp(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  )
}

function icsStamp(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  )
}

function escapeICS(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
}

function eventCalendarTimes(ev: VenueEvent) {
  const start = calendarDateTime(ev.date, ev.time)
  const end = new Date(start.getTime() + 4 * 60 * 60 * 1000)
  return { start, end }
}

function isPast(dateStr: string) {
  return new Date(dateStr.split('T')[0] + 'T12:00:00') < new Date()
}

function eventMonthDate(ev: VenueEvent) {
  return new Date(ev.date.split('T')[0] + 'T12:00:00')
}

function toGoogleCalUrl(ev: VenueEvent) {
  const { start, end } = eventCalendarTimes(ev)
  const notes = displayText(ev.notes)
  const location = displayText(ev.venue_address) || ev.venue_name
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${ev.name} - Shift`,
    dates: `${googleCalendarStamp(start)}/${googleCalendarStamp(end)}`,
    location,
    details: `Venue: ${ev.venue_name}${notes ? '\nNotes: ' + notes : ''}`,
  })
  return `https://calendar.google.com/calendar/render?${params.toString()}`
}

export default function MyShiftsPage() {
  const now = new Date()
  const initialMonthSet = useRef(false)
  const [events, setEvents] = useState<VenueEvent[]>([])
  const [staffName, setStaffName] = useState('')
  const [staffRole, setStaffRole] = useState('sound_engineer')
  const [showWelcome, setShowWelcome] = useState(false)
  const [loading, setLoading] = useState(true)
  const [selectedOpenEvents, setSelectedOpenEvents] = useState<number[]>([])
  const [expandedEvents, setExpandedEvents] = useState<number[]>([])
  const [submittingAvailability, setSubmittingAvailability] = useState(false)
  const { showToast } = useToast()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({})
  const [savingNote, setSavingNote] = useState<Record<number, boolean>>({})
  const [requestingCoverage, setRequestingCoverage] = useState<Record<number, boolean>>({})
  const [copyingBrief, setCopyingBrief] = useState<Record<number, boolean>>({})
  const [openRequestMenuId, setOpenRequestMenuId] = useState<number | null>(null)
  const [coverageModalEvent, setCoverageModalEvent] = useState<VenueEvent | null>(null)
  const [coverageNote, setCoverageNote] = useState('')
  const [month, setMonth] = useState(now.getMonth())
  const [year, setYear] = useState(now.getFullYear())

  const isProductionStaff = staffRole === 'sound_engineer'

  const load = useCallback(async () => {
    const res = await fetch('/api/my-shifts')
    if (res.status === 401) { document.location.replace('/login'); return }
    const data = await res.json()
    const loadedEvents: VenueEvent[] = Array.isArray(data.events) ? data.events : []
    setEvents(loadedEvents)
    setStaffName(data.staffName)
    setStaffRole(data.staffRole || 'sound_engineer')
    setShowWelcome(Boolean(data.showWelcome))
    if (!initialMonthSet.current) {
      const assignedUpcoming = loadedEvents.find(ev => ev.is_mine && !isPast(ev.date))
      const availableUpcoming = loadedEvents.find(ev => !ev.assigned_staff_id && !isPast(ev.date))
      const initialEvent = assignedUpcoming || availableUpcoming
      if (initialEvent) {
        const targetDate = eventMonthDate(initialEvent)
        setMonth(targetDate.getMonth())
        setYear(targetDate.getFullYear())
      }
      initialMonthSet.current = true
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const coverage = params.get('coverage')
    if (coverage === 'volunteered') showToast('Thanks. The manager will approve coverage before the shift changes.')
    if (coverage === 'wrong-role') showToast('That coverage request is for a different role.', { variant: 'warning' })
    if (coverage === 'not-found') showToast('That coverage request is no longer open.', { variant: 'warning' })
    if (coverage) window.history.replaceState({}, '', window.location.pathname)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function toggleOpenEvent(eventId: number) {
    setSelectedOpenEvents(current =>
      current.includes(eventId)
        ? current.filter(id => id !== eventId)
        : [...current, eventId]
    )
    setExpandedEvents(current => current.includes(eventId) ? current : [...current, eventId])
  }

  function toggleExpanded(eventId: number) {
    setExpandedEvents(current =>
      current.includes(eventId)
        ? current.filter(id => id !== eventId)
        : [...current, eventId]
    )
  }

  function jumpToOpenShifts() {
    setOpenRequestMenuId(null)
    document.getElementById('open-shifts')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function submitAvailability() {
    if (!selectedOpenEvents.length) return
    setSubmittingAvailability(true)
    try {
      const res = await fetch('/api/shift-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shift_ids: selectedOpenEvents, role: staffRole }),
      })
      const data = await res.json()
      if (!res.ok) { showToast(data.error || 'Could not submit availability', { variant: 'error' }); return }
      setSelectedOpenEvents([])
      await load()
      const emailNote =
        data.manager_email_status === 'sent' ? ' Manager notified.' :
        data.manager_email_status === 'failed' ? ' Manager email failed.' :
        ''
      showToast(`Availability submitted for ${data.requested || 0} shift${(data.requested || 0) === 1 ? '' : 's'}.${emailNote}`)
    } finally {
      setSubmittingAvailability(false)
    }
  }

  function openCoverageModal(ev: VenueEvent) {
    setOpenRequestMenuId(null)
    setCoverageNote(ev.coverage_note || '')
    setCoverageModalEvent(ev)
  }

  function closeCoverageModal() {
    if (coverageModalEvent && requestingCoverage[coverageModalEvent.id]) return
    setCoverageModalEvent(null)
    setCoverageNote('')
  }

  async function requestCoverage(ev: VenueEvent, note = '') {
    setRequestingCoverage(current => ({ ...current, [ev.id]: true }))
    try {
      const res = await fetch('/api/coverage-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignment_id: ev.assignment_id, note }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not request coverage', { variant: 'error' })
        return
      }
      await load()
      setCoverageModalEvent(null)
      setCoverageNote('')
      showToast(`Coverage requested. ${data.notified || 0} eligible staff notified.`)
    } finally {
      setRequestingCoverage(current => ({ ...current, [ev.id]: false }))
    }
  }

  function openAddToCalendar(ev: VenueEvent) {
    setOpenRequestMenuId(null)
    const url = toGoogleCalUrl(ev)
    const opened = window.open(url, '_blank', 'noopener,noreferrer')
    if (!opened) window.location.assign(url)
  }

  async function copyArtistBrief(ev: VenueEvent) {
    setCopyingBrief(current => ({ ...current, [ev.id]: true }))
    try {
      const res = await fetch(`/api/events/${ev.id}/brief-link`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        showToast(data.error || 'Could not copy the artist brief', { variant: 'error' })
        return
      }
      await navigator.clipboard.writeText(data.url)
      showToast('Artist brief link copied')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not copy the artist brief', { variant: 'error' })
    } finally {
      setCopyingBrief(current => ({ ...current, [ev.id]: false }))
    }
  }

  async function addEngineerNote(eventId: number) {
    const body = noteDrafts[eventId]?.trim()
    if (!body) return
    setSavingNote(current => ({ ...current, [eventId]: true }))
    try {
      const res = await fetch(`/api/events/${eventId}/prep-notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not add note', { variant: 'error' })
        return
      }
      setNoteDrafts(current => ({ ...current, [eventId]: '' }))
      await load()
      showToast('Prep note added')
    } finally {
      setSavingNote(current => ({ ...current, [eventId]: false }))
    }
  }

  function downloadICS(shifts: VenueEvent[], filename = 'my-shifts.ics') {
    const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Rock & Roll Schedule//EN','CALSCALE:GREGORIAN']
    shifts.forEach(ev => {
      const { start, end } = eventCalendarTimes(ev)
      lines.push('BEGIN:VEVENT')
      lines.push(`DTSTART:${icsStamp(start)}`)
      lines.push(`DTEND:${icsStamp(end)}`)
      lines.push(`SUMMARY:${escapeICS(`${ev.name} - ${roleLabel(staffRole)}`)}`)
      lines.push(`LOCATION:${escapeICS(displayText(ev.venue_address) || ev.venue_name)}`)
      const notes = displayText(ev.notes)
      if (notes) lines.push(`DESCRIPTION:${escapeICS(notes)}`)
      lines.push('END:VEVENT')
    })
    lines.push('END:VCALENDAR')
    const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename.replace(/[^\w.-]+/g, '-').toLowerCase()
    a.click()
    URL.revokeObjectURL(url)
  }

  function dismissWelcome() {
    setShowWelcome(false)
    fetch('/api/my-shifts/welcome-seen', { method: 'POST' }).catch(() => {})
  }

  function exportICS() {
    const myShifts = events.filter(e => e.is_mine)
    downloadICS(myShifts)
    setMobileMenuOpen(false)
    showToast('Calendar downloaded')
  }

  const monthEvents = events.filter(e => {
    const d = new Date(e.date.split('T')[0] + 'T12:00:00')
    return d.getMonth() === month && d.getFullYear() === year
  })

  const myMonthEvents = monthEvents.filter(e => e.is_mine)
  const availableEvents = monthEvents.filter(e => !e.assigned_staff_id && !isPast(e.date))
  const otherEvents = monthEvents.filter(e => !e.is_mine && !availableEvents.some(open => open.id === e.id))
  const myUpcoming = events.filter(e => e.is_mine && !isPast(e.date)).length
  const openCount = monthEvents.filter(e => !e.assigned_staff_id && !isPast(e.date)).length
  const assignedCount = myMonthEvents.length
  const venueName = displayText(monthEvents[0]?.venue_name) || displayText(events[0]?.venue_name) || 'Rock & Roll Schedule'
  const staffFirstName = displayText(staffName).split(' ')[0] || 'there'
  const staffInitials = displayText(staffName)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || 'RR'

  const prevMonth = () => { if (month === 0) { setMonth(11); setYear(y => y - 1) } else setMonth(m => m - 1) }
  const nextMonth = () => { if (month === 11) { setMonth(0); setYear(y => y + 1) } else setMonth(m => m + 1) }

  async function logout() {
    await fetch('/api/staff-auth', { method: 'DELETE' })
    document.location.replace('/login')
  }

  function ShiftDetails({ ev }: { ev: VenueEvent }) {
    const contact = [ev.venue_contact_name, ev.venue_contact_phone, ev.venue_contact_email].map(displayText).filter(Boolean).join(' / ')
    const hasPrep = hasPrepContent(ev)
    const notes = displayText(ev.notes)
    return (
      <div className={styles.shiftDetails}>
        <div className={styles.detailGrid}>
          <Detail label="Venue">{displayText(ev.venue_address) || ev.venue_name}</Detail>
          <Detail label="Set Times">{displayText(ev.event_schedule)}</Detail>
          <Detail label="Load-In">{displayText(ev.load_in_notes)}</Detail>
          <Detail label="Parking">{displayText(ev.parking_instructions)}</Detail>
          <Detail label="Green Room">{displayText(ev.green_room_notes)}</Detail>
          <Detail label="Contact">{contact}</Detail>
          <Detail label="Notes">{notes}</Detail>
          <Detail label="Assigned">{ev.assigned_staff_name || (ev.assigned_staff_id ? 'Assigned' : 'Open')}</Detail>
        </div>
        {hasPrep && (
          <div className={styles.prepPanel}>
            <h3>Prep Notes</h3>
            <Detail label="Assistant Prep">{displayText(ev.assistant_prep_notes)}</Detail>
            <Detail label="Engineer Notes">{displayText(ev.engineer_notes)}</Detail>
            <Detail label="Estimated Setup">{displayText(ev.estimated_setup)}</Detail>
            {ev.linked_artists?.length > 0 && (
              <div className={styles.artistMemory}>
                <span>Linked Artists</span>
                {ev.linked_artists.map(artist => (
                  <p key={artist.id}>
                    <strong>{artist.name}</strong>{artist.usual_setup ? `: ${artist.usual_setup}` : ''}
                    <span className={styles.artistLinks}>
                      {artist.instagram_handle && <a href={socialHref('instagram', artist.instagram_handle)} target="_blank" rel="noreferrer">Instagram</a>}
                      {artist.tiktok_url && <a href={artist.tiktok_url} target="_blank" rel="noreferrer">TikTok</a>}
                      {artist.spotify_url && <a href={artist.spotify_url} target="_blank" rel="noreferrer">Spotify</a>}
                      {artist.bandcamp_url && <a href={artist.bandcamp_url} target="_blank" rel="noreferrer">Bandcamp</a>}
                      {artist.website_url && <a href={artist.website_url} target="_blank" rel="noreferrer">Website</a>}
                    </span>
                  </p>
                ))}
              </div>
            )}
            {ev.prep_notes?.length > 0 && (
              <div className={styles.noteList}>
                {ev.prep_notes.map(note => (
                  <p key={note.id}>
                    <strong>{note.created_by || 'Staff'}</strong>: {note.body}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
        {ev.event_updates?.length > 0 && (
          <div className={styles.prepPanel}>
            <h3>Operational Updates</h3>
            <div className={styles.noteList}>
              {ev.event_updates.map(update => (
                <p key={update.id}>
                  <strong>{UPDATE_CATEGORY_LABELS[update.category] || update.category}</strong>: {update.message}
                </p>
              ))}
            </div>
          </div>
        )}
        {ev.event_activity?.length > 0 && (
          <div className={styles.prepPanel}>
            <h3>Recent Activity</h3>
            <div className={styles.noteList}>
              {ev.event_activity.map(activity => (
                <p key={activity.id}>{activity.message}</p>
              ))}
            </div>
          </div>
        )}
        {ev.is_mine && (
          <div className={styles.addNoteBox} onClick={e => e.stopPropagation()}>
            <textarea
              value={noteDrafts[ev.id] || ''}
              onChange={e => setNoteDrafts(current => ({ ...current, [ev.id]: e.target.value }))}
              placeholder="Add a note for next time..."
            />
            <button
              className={styles.claimBtn}
              onClick={e => { e.stopPropagation(); addEngineerNote(ev.id) }}
              disabled={savingNote[ev.id] || !noteDrafts[ev.id]?.trim()}
            >
              {savingNote[ev.id] ? 'Saving...' : 'Add Note'}
            </button>
          </div>
        )}
        <div className={styles.detailActions}>
          <a href={toGoogleCalUrl(ev)} target="_blank" rel="noreferrer">Add to Calendar</a>
          {ev.maps_url && <a href={ev.maps_url} target="_blank" rel="noreferrer">Get Directions</a>}
        </div>
      </div>
    )
  }

  function RequestsMenu({ ev, past }: { ev: VenueEvent; past: boolean }) {
    const isOpen = openRequestMenuId === ev.id
    return (
      <div className={styles.requestsWrap} onClick={e => e.stopPropagation()}>
        <button
          className={styles.requestsBtn}
          onClick={() => setOpenRequestMenuId(current => current === ev.id ? null : ev.id)}
          aria-haspopup="menu"
          aria-expanded={isOpen}
        >
          Requests <span>⌄</span>
        </button>
        {isOpen && (
          <div className={styles.requestsMenu} role="menu">
            {!past && ev.coverage_status !== 'coverage_needed' && (
              <button
                role="menuitem"
                onClick={() => {
                  openCoverageModal(ev)
                }}
                disabled={requestingCoverage[ev.id] || !ev.assignment_id}
              >
                {requestingCoverage[ev.id] ? 'Sending...' : 'Request Coverage'}
              </button>
            )}
            {ev.coverage_status === 'coverage_needed' && (
              <span className={styles.menuStatus}>Coverage Requested</span>
            )}
            <button role="menuitem" disabled title="Coming soon">
              Swap Shift
            </button>
            <button role="menuitem" onClick={jumpToOpenShifts}>
              Add Availability
            </button>
          </div>
        )}
      </div>
    )
  }

  function Detail({ label, children }: { label: string; children?: string | null }) {
    if (!children) return null
    return (
      <div className={styles.detailItem}>
        <span>{label}</span>
        <p>{children}</p>
      </div>
    )
  }

  if (loading) {
    return (
      <div className={styles.loading} aria-label="Loading your shifts">
        <div className="skeleton-stack" style={{ width: 'min(560px, 92vw)' }} aria-hidden="true">
          <div className="skeleton skeleton-line skeleton-line-mid" style={{ height: 28 }} />
          {[0, 1, 2].map(i => (
            <div key={i} className="skeleton-card">
              <div className="skeleton skeleton-line skeleton-line-wide" />
              <div className="skeleton skeleton-line skeleton-line-mid" />
            </div>
          ))}
        </div>
      </div>
    )
  }


  const assignedShiftsSection = (
            <section className={styles.section} id="my-assigned-shifts">
              <div className={styles.sectionHeader}>
                <div>
                  <h2>Your Shifts</h2>
                  <p>Confirmed work for your role.</p>
                </div>
                <span>{myMonthEvents.length} assigned</span>
              </div>
              {myMonthEvents.length === 0 ? (
                <div className={styles.emptyShiftCard}>
                  <div className={styles.emptyIcon}>□</div>
                  <div>
                    <strong>No upcoming shifts yet.</strong>
                    {isProductionStaff
                      ? <p>Pick up some shifts below.</p>
                      : <p>Your manager assigns shifts — new ones appear here.</p>}
                  </div>
                </div>
              ) : (
                <div className={styles.list}>
                  {myMonthEvents.map(ev => {
                    const past = isPast(ev.date)
                    const expanded = expandedEvents.includes(ev.id)
                    return (
                      <div
                        key={ev.id}
                        className={`${styles.shiftCard} ${styles.expandableShift} ${expanded ? styles.expandedShift : ''} ${past ? styles.past : ''}`}
                        onClick={() => toggleExpanded(ev.id)}
                      >
                        <div className={styles.shiftDate}>
                          <span className={styles.dayName}>{fmtDate(ev.date).split(' ')[0]}</span>
                          <span className={styles.dayNum}>{fmtDate(ev.date).split(' ')[1]}</span>
                            {ev.time && <span className={styles.time}>{fmtTime(ev.time)}</span>}
                        </div>
                        <div className={styles.shiftInfo}>
                          <span className={styles.eventName}>{ev.name}</span>
                          <span className={styles.venueName}>{displayText(ev.venue_address) || ev.venue_name}</span>
                          {displayText(ev.notes) && <span className={styles.notes}>{displayText(ev.notes)}</span>}
                          {hasPrepContent(ev) && (
                            <span className={styles.prepBadge}>Prep Notes</span>
                          )}
                          {ev.event_updates?.length > 0 && (
                            <span className={styles.prepBadge}>Updates</span>
                          )}
                          {ev.event_activity?.length > 0 && (
                            <span className={styles.prepBadge}>Activity</span>
                          )}
                        </div>
                        <div className={styles.shiftRole}>
                          <div className={styles.mineActions}>
                            <span className="badge badge-green">{past ? 'Worked' : ev.coverage_status === 'coverage_needed' ? 'Coverage Needed' : 'My Shift'}</span>
                            <button
                              className={styles.coverageBtn}
                              onClick={e => {
                                e.stopPropagation()
                                openAddToCalendar(ev)
                              }}
                            >
                              Add to Calendar
                            </button>
                            <button
                              className={styles.coverageBtn}
                              onClick={e => {
                                e.stopPropagation()
                                copyArtistBrief(ev)
                              }}
                              disabled={copyingBrief[ev.id]}
                            >
                              {copyingBrief[ev.id] ? 'Copying...' : 'Copy Artist Brief'}
                            </button>
                            <RequestsMenu ev={ev} past={past} />
                          </div>
                        </div>
                        {expanded && <ShiftDetails ev={ev} />}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
  )

  const openShiftsSection = availableEvents.length > 0 && (
              <section className={`${styles.section} ${styles.openSection}`} id="open-shifts">
                <div className={styles.sectionHeader}>
                  <div>
                    <h2>Available Shifts</h2>
                    <p>{isProductionStaff
                      ? 'Claim the dates you can work — prep notes and artist info are inside each show.'
                      : 'Check every date you are available, then submit once.'}</p>
                  </div>
                  <span>{availableEvents.length} open</span>
                </div>
                  <div className={styles.list}>
                    {availableEvents.map(ev => {
                      const requested = ev.request_status === 'requested'
                      const declined = ev.request_status === 'declined'
                      const selected = selectedOpenEvents.includes(ev.id)
                      const expanded = selected || expandedEvents.includes(ev.id)
                      return (
                        <div
                          key={ev.id}
                          className={`${styles.shiftCard} ${styles.selectableShift} ${styles.expandableShift} ${expanded ? styles.expandedShift : ''} ${selected ? styles.selectedShift : ''} ${requested ? styles.requestedShift : ''}`}
                          onClick={() => requested ? toggleExpanded(ev.id) : toggleOpenEvent(ev.id)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              requested ? toggleExpanded(ev.id) : toggleOpenEvent(ev.id)
                            }
                          }}
                        >
                          <div className={styles.availabilityCheck}>
                            <input
                              type="checkbox"
                              checked={selected}
                              disabled={requested}
                              onClick={e => e.stopPropagation()}
                              onChange={() => toggleOpenEvent(ev.id)}
                              aria-label={`Available for ${ev.name}`}
                            />
                          </div>
                          <div className={styles.shiftDate}>
                            <span className={styles.dayName}>{fmtDate(ev.date).split(' ')[0]}</span>
                            <span className={styles.dayNum}>{fmtDate(ev.date).split(' ')[1]}</span>
                            <span className={styles.dateMonth}>{MONTHS[month]}</span>
                          </div>
                          <div className={styles.shiftInfo}>
                            <span className={styles.eventName}>{ev.name}</span>
                            {ev.time && <span className={styles.venueName}>{fmtTime(ev.time)}</span>}
                            <span className={styles.venueName}>{displayText(ev.venue_address) || ev.venue_name}</span>
                            {displayText(ev.notes) && <span className={styles.notes}>{displayText(ev.notes)}</span>}
                            {hasPrepContent(ev) && (
                              <span className={styles.prepBadge}>Prep Notes</span>
                            )}
                            {ev.event_updates?.length > 0 && (
                              <span className={styles.prepBadge}>Updates</span>
                            )}
                            {ev.event_activity?.length > 0 && (
                              <span className={styles.prepBadge}>Activity</span>
                            )}
                          </div>
                          <div className={styles.shiftRole}>
                            {requested ? (
                              <span className={styles.requestBadge}>Requested</span>
                            ) : declined ? (
                              <span className={styles.requestBadge}>Can Request Again</span>
                            ) : (
                              <button
                                type="button"
                                className={`${styles.availableActionBtn} ${selected ? styles.availableActionSelected : ''}`}
                                onClick={e => {
                                  e.stopPropagation()
                                  toggleOpenEvent(ev.id)
                                }}
                              >
                                {selected ? "I'm Selected" : "I'm Available"}
                              </button>
                            )}
                          </div>
                          {expanded && <ShiftDetails ev={ev} />}
                        </div>
                      )
                    })}
                  </div>
              </section>
            )

  return (
    <div className={styles.page}>
      <nav className={styles.nav}>
        <div className={styles.navIdentity}>
          <AppLogo className={styles.logo} imageClassName={styles.logoImage} priority />
          <span className={styles.mobileStaffName}>{staffName}</span>
        </div>
        <div className={styles.navRight}>
          <span className={styles.staffName}>{staffName}</span>
          <span className={styles.avatar}>{staffInitials}</span>
          {events.some(e => e.is_mine) && (
            <button className={styles.icsBtn} onClick={exportICS}>Export .ics</button>
          )}
          <button className={styles.logoutBtn} onClick={logout}>Sign Out</button>
          <div className={styles.mobileMenuWrap}>
            <button
              className={styles.menuBtn}
              onClick={() => setMobileMenuOpen(open => !open)}
              aria-label="Open staff menu"
              aria-expanded={mobileMenuOpen}
            >
              ☰
            </button>
            {mobileMenuOpen && (
              <div className={styles.mobileMenu}>
                <a href="#my-assigned-shifts" onClick={() => setMobileMenuOpen(false)}>My shifts</a>
                <a href="#open-shifts" onClick={() => setMobileMenuOpen(false)}>Open shifts</a>
                {events.some(e => e.is_mine) && (
                  <button onClick={exportICS}>Export calendar .ICS</button>
                )}
                <button onClick={logout}>Sign out</button>
              </div>
            )}
          </div>
        </div>
      </nav>
      <main className={styles.main}>
        {showWelcome && (
          <section className={styles.welcomeBanner} aria-label="Welcome">
            <div className={styles.welcomeCopy}>
              <strong>Welcome, {staffFirstName} 👋</strong>
              <p>
                {isProductionStaff
                  ? 'This is your shift hub. Open shifts you can claim are up top — each show carries its prep notes and artist info. Anything you work can go straight onto your calendar.'
                  : 'This is your shift hub. Your confirmed shifts live at the top, coverage is one tap away, and any shift can be added to your phone\u2019s calendar.'}
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={dismissWelcome}>Got it</button>
          </section>
        )}
        <header className={styles.hero}>
          <div className={styles.heroCopy}>
            <p className={styles.greeting}>{greetingFor(now)}, {staffFirstName}.</p>
            <h1>{venueName}</h1>
            <div className={styles.heroStatus}>
              {(isProductionStaff && openCount > 0) ? (
                <>
                  <strong>{openCount}</strong>
                  <span>shift{openCount === 1 ? '' : 's'} available</span>
                </>
              ) : assignedCount > 0 ? (
                <span>You&apos;re scheduled for {assignedCount} shift{assignedCount === 1 ? '' : 's'} this month.</span>
              ) : openCount > 0 ? (
                <>
                  <strong>{openCount}</strong>
                  <span>shift{openCount === 1 ? '' : 's'} available</span>
                </>
              ) : (
                <>
                  <span>No shifts available right now.</span>
                  <em>Check back soon.</em>
                </>
              )}
            </div>
          </div>
          <div className={styles.heroControls}>
            <div className={styles.monthNav}>
              <button className={styles.monthBtn} onClick={prevMonth} aria-label="Previous month">←</button>
              <h2 className={styles.monthTitle}>{MONTHS[month]} {year}</h2>
              <button className={styles.monthBtn} onClick={nextMonth} aria-label="Next month">→</button>
            </div>
            <div className={styles.rolePill}>{roleLabel(staffRole)}</div>
          </div>
        </header>
        {monthEvents.length === 0 ? (
          <div className={styles.empty}>No {roleLabel(staffRole)} shifts this month.</div>
        ) : (
          <div className={styles.sections}>
            {isProductionStaff ? (
              <>
                {openShiftsSection}
                {assignedShiftsSection}
              </>
            ) : (
              <>
                {assignedShiftsSection}
                {openShiftsSection}
              </>
            )}

            {otherEvents.length > 0 && (
              <details className={styles.section}>
                <summary className={styles.sectionSummary}>
                  <span>Team Schedule</span>
                  <em>{otherEvents.length} other shifts</em>
                </summary>
                <div className={styles.list}>
                  {otherEvents.map(ev => (
                    <div
                      key={ev.id}
                      className={`${styles.shiftCard} ${styles.expandableShift} ${expandedEvents.includes(ev.id) ? styles.expandedShift : ''} ${styles.past}`}
                      onClick={() => toggleExpanded(ev.id)}
                    >
                      <div className={styles.shiftDate}>
                        <span className={styles.dayName}>{fmtDate(ev.date).split(' ')[0]}</span>
                        <span className={styles.dayNum}>{fmtDate(ev.date).split(' ')[1]}</span>
                        {ev.time && <span className={styles.time}>{fmtTime(ev.time)}</span>}
                      </div>
                      <div className={styles.shiftInfo}>
                        <span className={styles.eventName}>{ev.name}</span>
                        {displayText(ev.notes) && <span className={styles.notes}>{displayText(ev.notes)}</span>}
                      </div>
                      <div className={styles.shiftRole}>
                        <span className="badge">{ev.assigned_staff_name || 'Unassigned'}</span>
                      </div>
                      {expandedEvents.includes(ev.id) && <ShiftDetails ev={ev} />}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </main>
      {selectedOpenEvents.length > 0 && (
        <div className={styles.stickySubmitBar}>
          <span>{selectedOpenEvents.length} shift{selectedOpenEvents.length === 1 ? '' : 's'} selected</span>
          <button
            className={styles.claimBtn}
            onClick={submitAvailability}
            disabled={submittingAvailability}
          >
            {submittingAvailability ? 'Submitting...' : 'Submit Availability'}
          </button>
        </div>
      )}
      {coverageModalEvent && (
        <div className={styles.modalBackdrop} role="presentation" onClick={closeCoverageModal}>
          <div
            className={styles.coverageModal}
            role="dialog"
            aria-modal="true"
            aria-labelledby="coverage-title"
            onClick={e => e.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <div>
                <span className={styles.modalEyebrow}>Coverage request</span>
                <h2 id="coverage-title">Ask the team to cover this shift</h2>
              </div>
              <button className={styles.modalCloseBtn} onClick={closeCoverageModal} aria-label="Close coverage request">×</button>
            </div>
            <div className={styles.modalShiftSummary}>
              <strong>{coverageModalEvent.name}</strong>
              <span>{fmtDate(coverageModalEvent.date)}{coverageModalEvent.time ? ` at ${fmtTime(coverageModalEvent.time)}` : ''}</span>
            </div>
            <p className={styles.modalCopy}>
              We will ask eligible {roleLabel(staffRole).toLowerCase()} staff if they can cover. Management must approve before this shift changes.
            </p>
            <label className={styles.coverageNoteLabel}>
              Optional note
              <textarea
                value={coverageNote}
                onChange={e => setCoverageNote(e.target.value)}
                placeholder="Example: Family emergency, can trade another date."
              />
            </label>
            <div className={styles.modalActions}>
              <button className={styles.secondaryBtn} onClick={closeCoverageModal}>Cancel</button>
              <button
                className={styles.claimBtn}
                onClick={() => requestCoverage(coverageModalEvent, coverageNote)}
                disabled={requestingCoverage[coverageModalEvent.id]}
              >
                {requestingCoverage[coverageModalEvent.id] ? 'Sending...' : 'Send Coverage Request'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
