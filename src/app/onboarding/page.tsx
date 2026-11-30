'use client'
import { useEffect, useMemo, useState } from 'react'
import StaffEntryForm, { StaffEntryFormState, StaffImportRow } from '@/components/StaffEntryForm'
import styles from './onboarding.module.css'

type EventSource = 'google_calendar' | 'rr_schedule' | 'undecided'
type OnboardingStep =
  | 'welcome'
  | 'choose'
  | 'gcal_connect'
  | 'gcal_syncing'
  | 'rrs_intro'
  | 'later_intro'
  | 'create_venue'
  | 'add_staff'
  | 'done'
type FlowStep = Exclude<OnboardingStep, 'welcome'>

type GoogleStatus = {
  configured: boolean
  connected: boolean
  connection: {
    selected_calendar_id: string | null
    selected_calendar_summary: string | null
  } | null
}

type GoogleCalendar = {
  id: string
  summary: string
  primary?: boolean
}

type SyncRow = {
  label: string
  state: 'waiting' | 'active' | 'done'
  detail?: string
}

const OPTIONS: Array<{
  value: EventSource
  letter: string
  title: string
  description: string
}> = [
  {
    value: 'google_calendar',
    letter: 'A',
    title: 'Google Calendar',
    description: 'Import your events automatically.',
  },
  {
    value: 'rr_schedule',
    letter: 'B',
    title: 'Build it here in RR Schedule',
    description: 'Create events directly, no calendar needed.',
  },
  {
    value: 'undecided',
    letter: 'C',
    title: 'Decide later',
    description: "Start empty, connect whenever you're ready.",
  },
]

const STEP_NUMBER: Record<FlowStep, number> = {
  choose: 1,
  gcal_connect: 1,
  gcal_syncing: 1,
  rrs_intro: 1,
  later_intro: 1,
  create_venue: 2,
  add_staff: 3,
  done: 4,
}

const BRANCH_LABELS: Record<EventSource, string> = {
  google_calendar: 'Google Calendar',
  rr_schedule: 'RR Schedule',
  undecided: 'Decide Later',
}

const STAFF_ROLES = [
  { value: 'unassigned', label: 'Role Needed' },
  { value: 'sound_engineer', label: 'Sound Engineer' },
  { value: 'bar_staff', label: 'Bar Staff' },
  { value: 'door_staff', label: 'Door Staff' },
  { value: 'security', label: 'Security' },
]

const EMPTY_STAFF_FORM: StaffEntryFormState = {
  name: '',
  email: '',
  role: 'unassigned',
  password: '',
  activateManually: false,
}

function monthValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function nextMonthValue() {
  const date = new Date()
  date.setMonth(date.getMonth() + 1, 1)
  return monthValue(date)
}

function monthName(value: string) {
  const [year, month] = value.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' })
}

function venuePrefix() {
  const parts = window.location.pathname.split('/').filter(Boolean)
  return parts[0] === 'onboarding' ? '' : `/${parts[0]}`
}

function currentDateValue() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export default function OnboardingPage() {
  const [step, setStep] = useState<OnboardingStep>('welcome')
  const [path, setPath] = useState<OnboardingStep[]>(['welcome'])
  const [selected, setSelected] = useState<EventSource | null>(null)
  const [status, setStatus] = useState('')
  const [syncRows, setSyncRows] = useState<SyncRow[]>([
    { label: 'Connecting to Google Calendar...', state: 'waiting' },
    { label: 'Reading your calendars...', state: 'waiting' },
    { label: `Importing ${monthName(monthValue(new Date()))} events...`, state: 'waiting' },
    { label: `Importing ${monthName(nextMonthValue())} events...`, state: 'waiting' },
    { label: 'Setup complete', state: 'waiting' },
  ])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [calendars, setCalendars] = useState<GoogleCalendar[]>([])
  const [selectedCalendarId, setSelectedCalendarId] = useState('')
  const [venueName, setVenueName] = useState('')
  const [venueCity, setVenueCity] = useState('')
  const [staffForm, setStaffForm] = useState<StaffEntryFormState>(EMPTY_STAFF_FORM)
  const [staffNames, setStaffNames] = useState<string[]>([])

  const base = useMemo(() => {
    if (typeof window === 'undefined') return ''
    return venuePrefix()
  }, [])

  const flowStarted = step !== 'welcome'
  const progress = flowStarted ? `${(STEP_NUMBER[step as FlowStep] / 4) * 100}%` : '0%'

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('google') === 'connected') {
      setSelected('google_calendar')
      setPath(['choose', 'gcal_connect', 'gcal_syncing'])
      setStep('gcal_syncing')
      void completeGoogleSetup()
    } else if (params.get('google') === 'failed') {
      setSelected('google_calendar')
      setPath(['choose', 'gcal_connect'])
      setStep('gcal_connect')
      setError('Google Calendar did not connect. Try again when you are ready.')
    } else if (params.get('google') === 'unconfigured') {
      setSelected('google_calendar')
      setPath(['choose', 'gcal_connect'])
      setStep('gcal_connect')
      setError('Google Calendar is not configured for this deployment yet.')
    }
    // This effect only consumes the one-time Google OAuth return URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function go(nextStep: OnboardingStep) {
    setStep(nextStep)
    setPath(current => [...current, nextStep])
  }

  function goBack() {
    if (busy || path.length <= 1) return
    const nextPath = path.slice(0, -1)
    setPath(nextPath)
    setStep(nextPath[nextPath.length - 1])
    setError('')
  }

  async function saveChoice(value: EventSource) {
    setError('')
    setSelected(value)
    const res = await fetch('/api/onboarding', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_source: value }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(data.error || 'Could not save setup choice')
      return false
    }
    return true
  }

  async function chooseSource(value: EventSource) {
    const saved = await saveChoice(value)
    if (!saved) return
    if (value === 'google_calendar') go('gcal_connect')
    if (value === 'rr_schedule') go('rrs_intro')
    if (value === 'undecided') go('later_intro')
  }

  function connectGoogle() {
    const returnTo = `${base || ''}/onboarding`
    window.location.href = `/api/integrations/google/connect?returnTo=${encodeURIComponent(returnTo)}`
  }

  function markSyncRow(index: number, state: 'active' | 'done') {
    setSyncRows(rows => rows.map((row, rowIndex) => {
      if (rowIndex < index) return { ...row, state: 'done' }
      if (rowIndex === index) return { ...row, state }
      return row
    }))
  }

  function finishSyncRow(index: number, detail?: string) {
    setSyncRows(rows => rows.map((row, rowIndex) => {
      if (rowIndex < index) return { ...row, state: 'done' }
      if (rowIndex === index) return { ...row, state: 'done', detail }
      return row
    }))
  }

  async function chooseCalendar(calendar: GoogleCalendar) {
    setBusy(true)
    setError('')
    try {
      setStatus('Reading your calendars...')
      const res = await fetch('/api/integrations/google/calendars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calendar_id: calendar.id, calendar_summary: calendar.summary }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not choose that calendar')
      setSelectedCalendarId(calendar.id)
      setCalendars([])
      go('gcal_syncing')
      await runInitialSync()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish Google Calendar setup')
    } finally {
      setBusy(false)
    }
  }

  async function completeGoogleSetup() {
    setBusy(true)
    setError('')
    setCalendars([])
    try {
      await saveChoice('google_calendar')
      markSyncRow(0, 'active')
      setStatus('Connecting to Google Calendar...')
      await new Promise(resolve => setTimeout(resolve, 450))
      markSyncRow(0, 'done')
      markSyncRow(1, 'active')
      setStatus('Reading your calendars...')
      const statusRes = await fetch('/api/integrations/google/status', { cache: 'no-store' })
      const google = await statusRes.json() as GoogleStatus
      if (!statusRes.ok || !google.connected) throw new Error('Google Calendar is not connected yet.')

      if (!google.connection?.selected_calendar_id) {
        const calendarsRes = await fetch('/api/integrations/google/calendars', { cache: 'no-store' })
        const data = await calendarsRes.json()
        if (!calendarsRes.ok) throw new Error(data.error || 'Could not read calendars')
        setCalendars(data.calendars || [])
        setPath(['choose', 'gcal_connect'])
        setStep('gcal_connect')
        setStatus('Choose the calendar RR Schedule should use.')
        return
      }

      markSyncRow(1, 'done')
      setSelectedCalendarId(google.connection.selected_calendar_id)
      await runInitialSync()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish Google Calendar setup')
    } finally {
      setBusy(false)
    }
  }

  async function runInitialSync() {
    await fetch('/api/integrations/google/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ import_mode: 'quick' }),
    }).catch(() => null)

    const current = monthValue(new Date())
    const next = nextMonthValue()
    let rowIndex = 2
    for (const value of [current, next]) {
      markSyncRow(rowIndex, 'active')
      setStatus(`Importing ${monthName(value)} events...`)
      const res = await fetch('/api/integrations/google/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'quick', window: 'current_month', month: value }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `Could not import ${monthName(value)} events`)
      const summary = data.summary || {}
      const imported = Number(summary.imported || 0)
      const scanned = Number(summary.scanned || 0)
      const skipped = Number(summary.skipped_duplicates || 0)
      const detail = imported > 0
        ? `Imported ${imported} event${imported === 1 ? '' : 's'}`
        : scanned > 0 || skipped > 0
          ? 'Already up to date'
          : 'No events found yet'
      finishSyncRow(rowIndex, detail)
      rowIndex += 1
    }
    finishSyncRow(4, 'Your next two months are ready.')
    setStatus('Your calendar is ready. You can review events after setup.')
    await new Promise(resolve => setTimeout(resolve, 900))
    go('create_venue')
  }

  async function saveVenue(event: React.FormEvent) {
    event.preventDefault()
    if (!venueName.trim()) {
      setError('Venue name is required.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/venue-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: venueName, city: venueCity }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not save venue details')
      go('add_staff')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save venue details')
    } finally {
      setBusy(false)
    }
  }

  async function createStaff(row: StaffImportRow) {
    const res = await fetch('/api/staff', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(row),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `Could not add ${row.name}`)
  }

  async function submitStaff(event: React.FormEvent) {
    event.preventDefault()
    const name = staffForm.name.trim()
    if (!name) return
    setBusy(true)
    setError('')
    try {
      await createStaff({
        name,
        email: staffForm.email.trim(),
        role: staffForm.role,
      })
      setStaffNames(current => [...current, name])
      setStaffForm(EMPTY_STAFF_FORM)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add staff')
    } finally {
      setBusy(false)
    }
  }

  async function bulkCreateStaff(rows: StaffImportRow[]) {
    if (!rows.length) return
    setBusy(true)
    setError('')
    try {
      for (const row of rows) {
        await createStaff(row)
      }
      setStaffNames(current => [...current, ...rows.map(row => row.name)])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add staff')
    } finally {
      setBusy(false)
    }
  }

  function goSchedule() {
    window.location.href = `${base || ''}/schedule`
  }

  function goEvents() {
    window.location.href = `${base || ''}/events`
  }

  const doneSummary = selected === 'google_calendar'
    ? 'Google Calendar connected - your events are imported'
    : selected === 'rr_schedule'
      ? 'Ready to create events directly in RR Schedule'
      : 'Schedule left empty - connect Google Calendar anytime in Settings'
  const staffSummary = staffNames.length
    ? `${staffNames.length} staff ${staffNames.length === 1 ? 'member' : 'members'} added`
    : 'No staff added yet - add them anytime from Staff'

  return (
    <main className={styles.page}>
      {flowStarted && (
        <>
          <div className={styles.progressTrack} aria-hidden="true">
            <div className={styles.progressBar} style={{ width: progress }} />
          </div>
          <div className={styles.topMeta}>
            <span className={styles.stepCounter}>{String(STEP_NUMBER[step as FlowStep]).padStart(2, '0')} / 04</span>
            {selected && <span className={styles.branchTag}>{BRANCH_LABELS[selected]}</span>}
          </div>
        </>
      )}

      <section className={styles.stage} aria-live="polite">
        <div key={step} className={styles.step}>
          {step === 'welcome' && (
            <div className={styles.welcomeStep}>
              <div className={styles.welcomeLogo}>RR</div>
              <h1>Welcome to RR Schedule</h1>
              <p className={styles.subtext}>The easiest way to staff your venue, brief your artists, and run your shows.</p>
              <button type="button" className={styles.primaryButton} onClick={() => go('choose')}>
                Get started
              </button>
            </div>
          )}

          {step === 'choose' && (
            <>
              <p className={styles.eyebrow}>RR Schedule</p>
              <h1>Where do you manage your events?</h1>
              <p className={styles.subtext}>You can change this anytime in Settings.</p>
              <div className={styles.optionList}>
                {OPTIONS.map(option => (
                  <button
                    key={option.value}
                    type="button"
                    className={`${styles.optionCard} ${selected === option.value ? styles.optionSelected : ''}`}
                    onClick={() => chooseSource(option.value)}
                  >
                    <span className={styles.optionLetter}>{option.letter}</span>
                    <span>
                      <strong>{option.title}</strong>
                      <small>{option.description}</small>
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 'gcal_connect' && (
            <div className={styles.centerStep}>
              <p className={styles.eyebrow}>Calendar setup</p>
              <h1>Connect Google Calendar</h1>
              <p className={styles.subtext}>We&apos;ll import your upcoming events so your schedule is ready.</p>
              {status && <p className={styles.helperText}>{status}</p>}
              {calendars.length > 0 && (
                <div className={styles.calendarList}>
                  {calendars.map(calendar => (
                    <button key={calendar.id} type="button" onClick={() => chooseCalendar(calendar)} disabled={busy}>
                      <strong>{calendar.summary || calendar.id}</strong>
                      {calendar.primary && <span>Primary calendar</span>}
                    </button>
                  ))}
                </div>
              )}
              {calendars.length === 0 && (
                <button type="button" className={styles.primaryButton} onClick={connectGoogle}>
                  Connect Google Calendar
                </button>
              )}
            </div>
          )}

          {step === 'gcal_syncing' && (
            <div className={styles.centerStep}>
              <p className={styles.eyebrow}>Calendar setup</p>
              <h1>Setting things up</h1>
              <p className={styles.subtext}>This usually takes a few seconds.</p>
              <div className={styles.syncList}>
                {syncRows.map(row => (
                  <div key={row.label} className={`${styles.syncRow} ${styles[`sync_${row.state}`]}`}>
                    <span />
                    <strong>
                      {row.label}
                      {row.detail && <em>{row.detail}</em>}
                    </strong>
                  </div>
                ))}
              </div>
              {status && <p className={styles.helperText}>{status}</p>}
            </div>
          )}

          {step === 'rrs_intro' && (
            <div className={styles.centerStep}>
              <p className={styles.eyebrow}>RR Schedule</p>
              <h1>Good - no calendar needed</h1>
              <p className={styles.subtext}>You&apos;ll create and manage every event directly here. Let&apos;s get your venue set up first.</p>
              <button type="button" className={styles.primaryButton} onClick={() => go('create_venue')}>
                Continue
              </button>
            </div>
          )}

          {step === 'later_intro' && (
            <div className={styles.centerStep}>
              <p className={styles.eyebrow}>Decide later</p>
              <h1>No problem - let&apos;s finish the basics</h1>
              <p className={styles.subtext}>You can connect Google Calendar anytime from Settings. For now, let&apos;s get your venue set up.</p>
              <button type="button" className={styles.primaryButton} onClick={() => go('create_venue')}>
                Continue
              </button>
            </div>
          )}

          {step === 'create_venue' && (
            <form className={styles.formStep} onSubmit={saveVenue}>
              <p className={styles.eyebrow}>Venue</p>
              <h1>Tell us about your venue</h1>
              <p className={styles.subtext}>This shows up on staff emails and confirmation pages.</p>
              <div className={styles.fieldStack}>
                <label>
                  <span>Venue Name</span>
                  <input
                    autoFocus
                    value={venueName}
                    onChange={event => setVenueName(event.target.value)}
                    placeholder="e.g. Rock Room"
                    required
                  />
                </label>
                <label>
                  <span>City</span>
                  <input
                    value={venueCity}
                    onChange={event => setVenueCity(event.target.value)}
                    placeholder="e.g. San Francisco"
                  />
                </label>
              </div>
              <button type="submit" className={styles.primaryButton} disabled={busy}>
                {busy ? 'Saving...' : 'Continue'}
              </button>
            </form>
          )}

          {step === 'add_staff' && (
            <div className={styles.formStep}>
              <p className={styles.eyebrow}>Staff</p>
              <h1>Who works at your venue?</h1>
              <p className={styles.subtext}>Add the people you&apos;ll be scheduling. You can always add more later.</p>
              <div className={styles.onboardingStaffForm}>
                <StaffEntryForm
                  form={staffForm}
                  editing={null}
                  loading={busy}
                  roles={STAFF_ROLES}
                  showActivation={false}
                  onChange={setStaffForm}
                  onSubmit={submitStaff}
                  onCancel={() => go('done')}
                  onBulkCreate={bulkCreateStaff}
                />
              </div>
              {staffNames.length > 0 && (
                <div className={styles.staffChips}>
                  {staffNames.map(name => <span key={name}>{name}</span>)}
                </div>
              )}
              <div className={styles.actions}>
                <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => go('done')}>
                  Continue
                </button>
                <button type="button" className={styles.secondaryButton} disabled={busy} onClick={() => go('done')}>
                  Skip for now
                </button>
              </div>
            </div>
          )}

          {step === 'done' && (
            <div className={styles.centerStep}>
              <p className={styles.eyebrow}>Done</p>
              <h1>You&apos;re all set</h1>
              <p className={styles.subtext}>Here&apos;s what we set up:</p>
              <div className={styles.summaryList}>
                <div><span />{doneSummary}</div>
                <div><span />Venue profile created</div>
                <div><span />{staffSummary}</div>
              </div>
              <button type="button" className={styles.primaryButton} onClick={goEvents}>
                Set up your first month →
              </button>
              <button type="button" className={styles.secondaryButton} onClick={goSchedule}>
                Go to Schedule
              </button>
            </div>
          )}

          {error && <p className={styles.error}>{error}</p>}
        </div>
      </section>

      {flowStarted && (
        <button
          type="button"
          className={styles.backButton}
          onClick={goBack}
          disabled={busy || path.length <= 1}
          aria-label="Go back"
        >
          Back
        </button>
      )}
    </main>
  )
}
