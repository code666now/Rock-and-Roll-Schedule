'use client'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import Nav from '@/components/Nav'
import { useToast } from '@/components/Toast'
import { planLabel } from '@/lib/entitlements'
import type { PlanEntitlements, Plan } from '@/lib/entitlements'
import type { Event } from '@/lib/types'
import { STAFFING_ROLE_OPTIONS, activeRoleOptions } from '@/lib/roles'
import styles from './settings.module.css'

const HOURS = [
  { value: 6, label: '6:00 AM' },
  { value: 7, label: '7:00 AM' },
  { value: 8, label: '8:00 AM' },
  { value: 9, label: '9:00 AM' },
  { value: 10, label: '10:00 AM' },
  { value: 11, label: '11:00 AM' },
  { value: 12, label: '12:00 PM' },
  { value: 13, label: '1:00 PM' },
  { value: 14, label: '2:00 PM' },
  { value: 15, label: '3:00 PM' },
  { value: 16, label: '4:00 PM' },
  { value: 17, label: '5:00 PM' },
  { value: 18, label: '6:00 PM' },
  { value: 19, label: '7:00 PM' },
  { value: 20, label: '8:00 PM' },
]

const REMINDER_WINDOWS = [
  { value: 1, label: '1 hour before' },
  { value: 2, label: '2 hours before' },
  { value: 4, label: '4 hours before' },
  { value: 12, label: '12 hours before' },
  { value: 24, label: '1 day before' },
  { value: 48, label: '2 days before' },
  { value: 72, label: '3 days before' },
  { value: 168, label: '1 week before' },
]

type Settings = {
  name: string
  slug: string
  status: string
  plan: Plan
  trial_started_at: string | null
  trial_ends_at: string | null
  subscription_status: 'trialing' | 'active' | 'past_due' | 'canceled' | 'expired' | null
  subscribed_at: string | null
  entitlements: PlanEntitlements | null
  contact_email: string | null
  reminder_hour: number
  email_notifications_enabled: boolean
  assignment_emails_enabled: boolean
  reminder_emails_enabled: boolean
  reminder_hours_before: number
  default_shift_roles: string[]
  event_source: 'google_calendar' | 'rr_schedule' | 'undecided' | null
  logo_url: string | null
  accent_color: string
  email_footer: string | null
  venue_address: string | null
  maps_url: string | null
  parking_instructions: string | null
  default_load_in_notes: string | null
  wifi_info: string | null
  green_room_notes: string | null
  venue_contact_name: string | null
  venue_contact_phone: string | null
  venue_contact_email: string | null
  accessibility_notes: string | null
}

type SectionKey = 'profile' | 'roles' | 'notifications' | 'branding' | 'operations' | 'integrations' | 'passcode'

type GoogleStatus = {
  enabled: boolean
  plan: Plan
  configured: boolean
  connected: boolean
  connection: {
    google_account_email: string | null
    selected_calendar_id: string | null
    selected_calendar_summary: string | null
    token_expires_at: string | null
    import_mode: 'quick' | 'review' | null
  } | null
}

type GoogleCalendar = {
  id: string
  summary: string
  primary?: boolean
  accessRole?: string
}

type HealthStatus = {
  ok: boolean
  database?: string
  schema?: string
  missing_columns?: string[]
}

type SettingsRowDefinition = {
  key: SectionKey
  title: string
  preview: string
  icon: string
  tone: 'blue' | 'orange' | 'purple' | 'teal' | 'pink' | 'gray'
  previewTone?: 'neutral' | 'good' | 'attention'
  quiet?: boolean
}

type SettingsGroupDefinition = {
  label: string
  rows: SettingsRowDefinition[]
}

type DangerAction = {
  title: string
  body: string
  detail: string
  confirmLabel: string
  onConfirm: () => Promise<void>
}

function SettingsRow({
  row,
  active,
  onClick,
}: {
  row: SettingsRowDefinition
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`${row.quiet ? styles.quietRow : styles.settingsRow} ${active ? styles.settingsRowActive : ''}`}
      onClick={onClick}
    >
      <span className={`${styles.rowIcon} ${styles[`icon_${row.tone}`]}`} aria-hidden="true">{row.icon}</span>
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{row.title}</span>
        <span className={`${styles.rowPreview} ${row.previewTone === 'good' ? styles.previewGood : ''} ${row.previewTone === 'attention' ? styles.previewAttention : ''}`}>
          {row.preview}
        </span>
      </span>
      <span className={styles.rowChevron} aria-hidden="true">›</span>
    </button>
  )
}

function SettingsPanel({
  title,
  icon,
  tone,
  onClose,
  children,
}: {
  title: string
  icon: string
  tone: SettingsRowDefinition['tone']
  onClose: () => void
  children: ReactNode
}) {
  return (
    <>
      <div className={styles.panelScrim} onMouseDown={onClose} />
      <aside className={styles.slidePanel} onMouseDown={event => event.stopPropagation()}>
        <div className={styles.panelHeader}>
          <div className={styles.panelTitleBlock}>
            <span className={`${styles.rowIcon} ${styles.panelIcon} ${styles[`icon_${tone}`]}`} aria-hidden="true">{icon}</span>
            <h2>{title}</h2>
          </div>
          <button type="button" className={styles.panelClose} onClick={onClose} aria-label="Close settings panel">×</button>
        </div>
        <div className={styles.panelBody}>{children}</div>
      </aside>
    </>
  )
}

function DangerModal({
  action,
  loading,
  onCancel,
  onConfirm,
}: {
  action: DangerAction
  loading: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div className={styles.dangerScrim} onMouseDown={onCancel}>
      <section className={styles.dangerModal} onMouseDown={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="danger-modal-title">
        <div className={styles.dangerIcon} aria-hidden="true">!</div>
        <h2 id="danger-modal-title">{action.title}</h2>
        <p>{action.body}</p>
        <div className={styles.dangerDetail}>{action.detail}</div>
        <div className={styles.dangerActions}>
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={loading}>Cancel</button>
          <button type="button" className="btn btn-danger" onClick={onConfirm} disabled={loading}>
            {loading ? 'Working...' : action.confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}

const EMPTY_SETTINGS: Settings = {
  name: '',
  slug: '',
  status: 'active',
  plan: 'FULL_PRODUCT',
  trial_started_at: null,
  trial_ends_at: null,
  subscription_status: 'trialing',
  subscribed_at: null,
  entitlements: null,
  contact_email: '',
  reminder_hour: 10,
  email_notifications_enabled: true,
  assignment_emails_enabled: true,
  reminder_emails_enabled: true,
  reminder_hours_before: 24,
  default_shift_roles: ['sound_engineer'],
  event_source: null,
  logo_url: '',
  accent_color: '#c8f135',
  email_footer: '',
  venue_address: '',
  maps_url: '',
  parking_instructions: '',
  default_load_in_notes: '',
  wifi_info: '',
  green_room_notes: '',
  venue_contact_name: '',
  venue_contact_phone: '',
  venue_contact_email: '',
  accessibility_notes: '',
}

function billingLabel(settings: Settings) {
  if (settings.subscription_status === 'active') return '$99/mo active'
  if (settings.subscription_status === 'past_due') return 'Billing past due'
  if (settings.subscription_status === 'canceled') return 'Subscription canceled'
  if (!settings.trial_ends_at) return '30-day trial'
  const days = Math.ceil((new Date(settings.trial_ends_at).getTime() - Date.now()) / 86400000)
  if (days <= 0) return 'Trial expired'
  return `${days} days left`
}

function hydrateSettings(data: Partial<Settings>, fallback: Settings = EMPTY_SETTINGS): Settings {
  return {
    name: data.name ?? fallback.name,
    slug: data.slug ?? fallback.slug,
    status: data.status ?? fallback.status,
    plan: data.plan ?? fallback.plan,
    trial_started_at: data.trial_started_at ?? fallback.trial_started_at,
    trial_ends_at: data.trial_ends_at ?? fallback.trial_ends_at,
    subscription_status: data.subscription_status ?? fallback.subscription_status,
    subscribed_at: data.subscribed_at ?? fallback.subscribed_at,
    entitlements: data.entitlements ?? fallback.entitlements,
    contact_email: data.contact_email ?? fallback.contact_email,
    reminder_hour: data.reminder_hour ?? fallback.reminder_hour,
    email_notifications_enabled: data.email_notifications_enabled ?? fallback.email_notifications_enabled,
    assignment_emails_enabled: data.assignment_emails_enabled ?? fallback.assignment_emails_enabled,
    reminder_emails_enabled: data.reminder_emails_enabled ?? fallback.reminder_emails_enabled,
    reminder_hours_before: data.reminder_hours_before ?? fallback.reminder_hours_before,
    default_shift_roles: data.default_shift_roles?.length ? data.default_shift_roles : fallback.default_shift_roles,
    event_source: data.event_source ?? fallback.event_source,
    logo_url: data.logo_url ?? fallback.logo_url,
    accent_color: data.accent_color ?? fallback.accent_color,
    email_footer: data.email_footer ?? fallback.email_footer,
    venue_address: data.venue_address ?? fallback.venue_address,
    maps_url: data.maps_url ?? fallback.maps_url,
    parking_instructions: data.parking_instructions ?? fallback.parking_instructions,
    default_load_in_notes: data.default_load_in_notes ?? fallback.default_load_in_notes,
    wifi_info: data.wifi_info ?? fallback.wifi_info,
    green_room_notes: data.green_room_notes ?? fallback.green_room_notes,
    venue_contact_name: data.venue_contact_name ?? fallback.venue_contact_name,
    venue_contact_phone: data.venue_contact_phone ?? fallback.venue_contact_phone,
    venue_contact_email: data.venue_contact_email ?? fallback.venue_contact_email,
    accessibility_notes: data.accessibility_notes ?? fallback.accessibility_notes,
  }
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings>(EMPTY_SETTINGS)
  const [passcode, setPasscode] = useState('')
  const [passcodeConfirm, setPasscodeConfirm] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState('')
  const [copyingVenueBrief, setCopyingVenueBrief] = useState(false)
  const { showToast } = useToast()

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('subscribed') === '1') {
      showToast('Subscription active. Welcome aboard.')
      window.history.replaceState({}, '', window.location.pathname)
    }
    if (params.get('reset') === '1') {
      showToast('Signed in with your reset link. Set a new password in the Passcode section below.', { variant: 'info', duration: 8000 })
      window.history.replaceState({}, '', window.location.pathname)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus | null>(null)
  const [googleCalendars, setGoogleCalendars] = useState<GoogleCalendar[]>([])
  const [selectedGoogleCalendar, setSelectedGoogleCalendar] = useState('')
  const [googleLoading, setGoogleLoading] = useState('')
  const [hiddenEvents, setHiddenEvents] = useState<Event[]>([])
  const [healthStatus, setHealthStatus] = useState<HealthStatus | null>(null)
  const [activePanel, setActivePanel] = useState<SectionKey | null>(null)
  const [search, setSearch] = useState('')
  const [dangerAction, setDangerAction] = useState<DangerAction | null>(null)

  useEffect(() => {
    Promise.allSettled([
      fetch('/api/venue-settings').then(r => {
        if (!r.ok) throw new Error('Failed to load settings')
        return r.json()
      }),
      fetch('/api/integrations/google/status').then(r => r.json()).catch(() => null),
      fetch('/api/health').then(r => r.json()).catch(() => null),
      fetch('/api/events', { cache: 'no-store' }).then(r => r.ok ? r.json() : []).catch(() => []),
    ])
      .then(([settingsResult, googleResult, healthResult, eventsResult]) => {
        if (settingsResult.status === 'fulfilled') {
          setSettings(hydrateSettings(settingsResult.value))
        } else {
          showToast('Failed to load settings', { variant: 'error' })
        }
        const googleData = googleResult.status === 'fulfilled' ? googleResult.value : null
        setGoogleStatus(googleData)
        if (googleData?.enabled && !googleData?.connected) {
          setActivePanel('integrations')
        }
        if (googleData?.connection?.selected_calendar_id) {
          setSelectedGoogleCalendar(googleData.connection.selected_calendar_id)
        }
        if (healthResult.status === 'fulfilled') {
          setHealthStatus(healthResult.value)
        }
        if (eventsResult.status === 'fulfilled') {
          setHiddenEvents(Array.isArray(eventsResult.value)
            ? eventsResult.value.filter((event: Event) => event.hidden_from_staffing)
            : [])
        }
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const google = params.get('google')
    if (google === 'connected') {
      setActivePanel('integrations')
      showToast('Google Calendar connected')
      window.history.replaceState({}, '', window.location.pathname)
    }
    if (google === 'failed') {
      setActivePanel('integrations')
      showToast('Google Calendar connection failed', { variant: 'error' })
      window.history.replaceState({}, '', window.location.pathname)
    }
    if (google === 'unconfigured') {
      setActivePanel('integrations')
      showToast('Google Calendar OAuth is not configured in production', { variant: 'error' })
      window.history.replaceState({}, '', window.location.pathname)
    }
  }, [])

  useEffect(() => {
    if (!activePanel && !dangerAction) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActivePanel(null)
        setDangerAction(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [activePanel, dangerAction])

  function connectGoogle() {
    setGoogleLoading('google-connect')
    window.location.href = `/api/integrations/google/connect?returnTo=${encodeURIComponent(window.location.pathname)}`
  }

  async function loadGoogleIntegration() {
    const status = await fetch('/api/integrations/google/status').then(r => r.json()).catch(() => null)
    setGoogleStatus(status)
    if (status?.connection?.selected_calendar_id) setSelectedGoogleCalendar(status.connection.selected_calendar_id)
  }

  async function loadCalendars() {
    setGoogleLoading('calendars')
    try {
      const res = await fetch('/api/integrations/google/calendars')
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Failed to load calendars', { variant: 'error' })
        return
      }
      setGoogleCalendars(data.calendars || [])
      setSelectedGoogleCalendar(data.selected_calendar_id || data.calendars?.find((cal: GoogleCalendar) => cal.primary)?.id || data.calendars?.[0]?.id || '')
    } finally {
      setGoogleLoading('')
    }
  }

  async function saveGoogleCalendar() {
    const calendar = googleCalendars.find(item => item.id === selectedGoogleCalendar)
    if (!calendar) return
    setGoogleLoading('calendar')
    try {
      const res = await fetch('/api/integrations/google/calendars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ calendar_id: calendar.id, calendar_summary: calendar.summary }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Failed to save calendar', { variant: 'error' })
        return
      }
      const cleanup = data.cleanup || {}
      const cleanedCount = Number(cleanup.removed_events || 0) + Number(cleanup.cleared_imported_rows || 0) + Number(cleanup.cleared_synced_months || 0)
      showToast(data.calendar_changed && cleanedCount > 0
        ? 'Google Calendar selected. Previous calendar sync cleared.'
        : 'Google Calendar selected')
      await loadGoogleIntegration()
    } finally {
      setGoogleLoading('')
    }
  }

  async function saveGoogleImportMode(importMode: 'quick' | 'review') {
    setGoogleLoading('import-mode')
    try {
      const res = await fetch('/api/integrations/google/preferences', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ import_mode: importMode }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Could not save import mode', { variant: 'error' })
        return
      }
      showToast('Google import mode saved')
      await loadGoogleIntegration()
    } finally {
      setGoogleLoading('')
    }
  }

  async function disconnectGoogle() {
    setGoogleLoading('disconnect')
    try {
      await fetch('/api/integrations/google/disconnect', { method: 'POST' })
      setGoogleCalendars([])
      setSelectedGoogleCalendar('')
      await loadGoogleIntegration()
      showToast('Google Calendar disconnected', { variant: 'info' })
    } finally {
      setGoogleLoading('')
    }
  }

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings(current => ({ ...current, [key]: value }))
  }

  function toggleRole(role: string) {
    const roleLabel = STAFFING_ROLE_OPTIONS.find(item => item.value === role)?.label || role
    setSettings(current => {
      const hasRole = current.default_shift_roles.includes(role)
      const roles = hasRole
        ? current.default_shift_roles.filter(item => item !== role)
        : [...current.default_shift_roles, role]
      if (hasRole && roles.length > 0) {
        showToast(`${roleLabel} is now off across the whole platform.`, { variant: 'info' })
      }
      return { ...current, default_shift_roles: roles.length ? roles : current.default_shift_roles }
    })
  }

  async function saveSection(section: string, body: Record<string, unknown>) {
    setSaving(section)
    try {
      const res = await fetch('/api/venue-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Failed to save', { variant: 'error' })
        return
      }
      setSettings(hydrateSettings(data, settings))
      showToast(body.event_source !== undefined ? 'Event source updated. Existing events are unchanged.' : 'Settings saved')
    } finally {
      setSaving('')
    }
  }

  async function copyVenueBrief() {
    setCopyingVenueBrief(true)
    try {
      const res = await fetch('/api/venue-brief-link', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        showToast(data.error || 'Could not copy the venue brief', { variant: 'error' })
        return
      }
      await navigator.clipboard.writeText(data.url)
      showToast('Venue brief link copied')
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not copy the venue brief', { variant: 'error' })
    } finally {
      setCopyingVenueBrief(false)
    }
  }

  async function saveEventSource(eventSource: NonNullable<Settings['event_source']>) {
    update('event_source', eventSource)
    await saveSection('event-source', { event_source: eventSource })
  }

  async function restoreStaffingEvent(event: Event) {
    setSaving(`restore-event-${event.id}`)
    try {
      const res = await fetch(`/api/events/${event.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden_from_staffing: false }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not restore event', { variant: 'error' })
        return
      }
      setHiddenEvents(current => current.filter(item => item.id !== event.id))
      showToast('Event restored to staffing list')
    } finally {
      setSaving('')
    }
  }

  async function savePasscode() {
    if (passcode.length < 8) {
      showToast('Passcode must be at least 8 characters', { variant: 'warning' })
      return
    }
    if (passcode !== passcodeConfirm) {
      showToast('Passcodes do not match', { variant: 'warning' })
      return
    }
    await saveSection('passcode', { password: passcode })
    setPasscode('')
    setPasscodeConfirm('')
  }

  async function confirmDangerAction() {
    if (!dangerAction) return
    await dangerAction.onConfirm()
    setDangerAction(null)
  }

  function requestGoogleDisconnect() {
    setDangerAction({
      title: 'Disconnect Google Calendar?',
      body: 'Event Operations will stop importing from Google Calendar and automatic change checks will pause until you reconnect.',
      detail: 'Imported Rock & Roll Schedule events, notes, staff assignments, and history will stay saved.',
      confirmLabel: 'Disconnect',
      onConfirm: disconnectGoogle,
    })
  }

  function rolePreview() {
    if (!settings.default_shift_roles.length) return 'Not configured'
    return settings.default_shift_roles
      .map(role => STAFFING_ROLE_OPTIONS.find(item => item.value === role)?.label || role)
      .join(', ')
  }

  function operationsPreview() {
    const setCount = [
      settings.venue_address,
      settings.maps_url,
      settings.parking_instructions,
      settings.default_load_in_notes,
      settings.wifi_info,
      settings.green_room_notes,
      settings.venue_contact_name,
      settings.venue_contact_phone,
      settings.venue_contact_email,
      settings.accessibility_notes,
    ].filter(Boolean).length
    if (!setCount) return 'Not configured'
    if (settings.venue_address && settings.default_load_in_notes && settings.parking_instructions) return 'Address, load-in, and parking set'
    return `${setCount} field${setCount === 1 ? '' : 's'} configured`
  }

  function notificationPreview() {
    if (!settings.email_notifications_enabled) return 'Email system off'
    const enabled = [
      settings.assignment_emails_enabled ? 'assignments' : '',
      settings.reminder_emails_enabled ? 'reminders' : '',
    ].filter(Boolean)
    if (!enabled.length) return 'Email system on · no staff emails enabled'
    return `${enabled.join(' + ')} on · ${REMINDER_WINDOWS.find(item => item.value === settings.reminder_hours_before)?.label || `${settings.reminder_hours_before} hours before`}`
  }

  function brandingPreview() {
    const pieces = [
      settings.logo_url ? 'logo set' : '',
      settings.email_footer ? 'footer set' : '',
      settings.accent_color ? settings.accent_color : '',
    ].filter(Boolean)
    return pieces.length ? pieces.join(' · ') : 'Not configured'
  }

  function googlePreview(): { text: string; tone: SettingsRowDefinition['previewTone'] } {
    if (!googleStatus?.enabled || !googleStatus?.configured) return { text: 'Not available', tone: 'neutral' }
    if (!googleStatus.connected) return { text: 'Not connected', tone: 'attention' }
    return {
      text: `Connected · ${googleStatus.connection?.selected_calendar_summary || googleStatus.connection?.google_account_email || 'Google Calendar'}`,
      tone: 'good',
    }
  }

  function eventSourceLabel(value: Settings['event_source']) {
    if (value === 'google_calendar') return 'Google Calendar'
    if (value === 'rr_schedule') return 'RR Schedule'
    return 'Decide later'
  }

  if (loading) return <div className={styles.loading}>Loading settings...</div>

  const statusClass = settings.status === 'active' ? styles.statusActive : styles.statusInactive
  const canBrand = true
  const canUseOperations = true
  const googleRowPreview = googlePreview()
  const groups: SettingsGroupDefinition[] = [
    {
      label: 'Venue',
      rows: [
        {
          key: 'profile',
          title: 'Venue Profile',
          preview: `${settings.name || 'Not configured'}${settings.slug ? ` · ${settings.slug}` : ''}`,
          icon: '⌂',
          tone: 'blue',
          previewTone: settings.name ? 'neutral' : 'attention',
        },
        {
          key: 'roles',
          title: 'Default Shift Roles',
          preview: rolePreview(),
          icon: '⚑',
          tone: 'orange',
          previewTone: settings.default_shift_roles.length ? 'neutral' : 'attention',
        },
        {
          key: 'operations',
          title: 'Venue Operations Info',
          preview: operationsPreview(),
          icon: '▤',
          tone: 'purple',
          previewTone: operationsPreview() === 'Not configured' ? 'attention' : 'neutral',
        },
      ],
    },
    {
      label: 'Communication',
      rows: [
        {
          key: 'notifications',
          title: 'Email Notifications',
          preview: notificationPreview(),
          icon: '✉',
          tone: 'teal',
          previewTone: settings.email_notifications_enabled ? 'good' : 'neutral',
        },
        {
          key: 'branding',
          title: 'Venue Personality',
          preview: brandingPreview(),
          icon: '✦',
          tone: 'pink',
        },
      ],
    },
    {
      label: 'Connected',
      rows: [
        {
          key: 'integrations',
          title: 'Calendar Integration',
          preview: googleRowPreview.text,
          icon: '▦',
          tone: 'blue',
          previewTone: googleRowPreview.tone,
        },
      ],
    },
    {
      label: 'Account',
      rows: [
        {
          key: 'passcode',
          title: 'Passcode Reset',
          preview: 'Sensitive account access',
          icon: '⚿',
          tone: 'gray',
          quiet: true,
        },
      ],
    },
  ]
  const searchQuery = search.trim().toLowerCase()
  const filteredGroups = groups
    .map(group => ({
      ...group,
      rows: searchQuery
        ? group.rows.filter(row => row.title.toLowerCase().includes(searchQuery))
        : group.rows,
    }))
    .filter(group => group.rows.length > 0)
  const activeRow = groups.flatMap(group => group.rows).find(row => row.key === activePanel)
  function renderPanelBody(section: SectionKey) {
    if (section === 'profile') {
      return (
        <>
          <div className="field">
            <label className="label">Venue Name</label>
            <input value={settings.name} onChange={e => update('name', e.target.value)} />
          </div>
          <div className={styles.row2}>
            <div className="field">
              <label className="label">Venue Slug</label>
              <input value={settings.slug} readOnly className={styles.readOnly} />
            </div>
            <div className="field">
              <label className="label">Status</label>
              <input value={settings.status} readOnly className={styles.readOnly} />
            </div>
          </div>
          <div className="field">
            <label className="label">Contact Email</label>
            <input
              type="email"
              value={settings.contact_email || ''}
              onChange={e => update('contact_email', e.target.value)}
              placeholder="manager@example.com"
            />
          </div>
          <button
            className="btn btn-primary"
            disabled={saving === 'profile'}
            onClick={() => saveSection('profile', { name: settings.name, contact_email: settings.contact_email })}
          >
            {saving === 'profile' ? 'Saving...' : 'Save Profile'}
          </button>
        </>
      )
    }
    if (section === 'roles') {
      return (
        <>
          <div className={styles.roleGrid}>
            {activeRoleOptions(settings.default_shift_roles).map(role => (
              <label key={role.value} className={styles.roleOption}>
                <input
                  type="checkbox"
                  checked={settings.default_shift_roles.includes(role.value)}
                  onChange={() => toggleRole(role.value)}
                />
                <span>{role.label}</span>
              </label>
            ))}
          </div>
          <button
            className="btn btn-primary"
            disabled={saving === 'roles'}
            onClick={() => saveSection('roles', { default_shift_roles: settings.default_shift_roles })}
          >
            {saving === 'roles' ? 'Saving...' : 'Save Roles'}
          </button>
        </>
      )
    }
    if (section === 'notifications') {
      return (
        <>
          <label className={styles.toggleRow}>
            <input
              type="checkbox"
              checked={settings.email_notifications_enabled}
              onChange={e => update('email_notifications_enabled', e.target.checked)}
            />
            <span>
              <strong>Email system enabled</strong>
              <small>Master switch for all staff emails sent through Resend.</small>
            </span>
          </label>
          <label className={styles.toggleRow}>
            <input
              type="checkbox"
              checked={settings.assignment_emails_enabled}
              onChange={e => update('assignment_emails_enabled', e.target.checked)}
            />
            <span>
              <strong>Email 1: assignment details</strong>
              <small>Sent when a manager assigns a shift or staff claim an open shift.</small>
            </span>
          </label>
          <label className={styles.toggleRow}>
            <input
              type="checkbox"
              checked={settings.reminder_emails_enabled}
              onChange={e => update('reminder_emails_enabled', e.target.checked)}
            />
            <span>
              <strong>Email 2: shift reminder</strong>
              <small>Sent before the shift based on the reminder window below.</small>
            </span>
          </label>
          <div className="field">
            <label className="label">Reminder Window</label>
            <select value={settings.reminder_hours_before} onChange={e => update('reminder_hours_before', parseInt(e.target.value))}>
              {REMINDER_WINDOWS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="label">Fallback Reminder Time</label>
            <select value={settings.reminder_hour} onChange={e => update('reminder_hour', parseInt(e.target.value))}>
              {HOURS.map(h => <option key={h.value} value={h.value}>{h.label}</option>)}
            </select>
          </div>
          <button
            className="btn btn-primary"
            disabled={saving === 'notifications'}
            onClick={() => saveSection('notifications', {
              email_notifications_enabled: settings.email_notifications_enabled,
              assignment_emails_enabled: settings.assignment_emails_enabled,
              reminder_emails_enabled: settings.reminder_emails_enabled,
              reminder_hours_before: settings.reminder_hours_before,
              reminder_hour: settings.reminder_hour,
            })}
          >
            {saving === 'notifications' ? 'Saving...' : 'Save Notifications'}
          </button>
        </>
      )
    }
    if (section === 'branding') {
      return (
        <>
          <div className="field">
            <label className="label">Logo URL</label>
            <input
              value={settings.logo_url || ''}
              onChange={e => update('logo_url', e.target.value)}
              placeholder="https://..."
              disabled={!canBrand}
            />
            <small className={styles.helpText}>Use a public PNG, JPG, or WebP link from Google Drive, Dropbox, your website, or CDN. Square logos around 400x400px work best.</small>
          </div>
          <div className={styles.colorRow}>
            <div className="field">
              <label className="label">Accent Color</label>
              <input
                value={settings.accent_color}
                onChange={e => update('accent_color', e.target.value)}
                placeholder="#c8f135"
                disabled={!canBrand}
              />
            </div>
            <input
              className={styles.colorPicker}
              type="color"
              value={settings.accent_color || '#c8f135'}
              onChange={e => update('accent_color', e.target.value)}
              aria-label="Pick accent color"
              disabled={!canBrand}
            />
          </div>
          <div className="field">
            <label className="label">Email Footer Line</label>
            <input
              value={settings.email_footer || ''}
              onChange={e => update('email_footer', e.target.value)}
              placeholder="e.g. See you at load-in."
              disabled={!canBrand}
            />
          </div>
          <div className={styles.brandPreview}>
            {settings.logo_url && <img src={settings.logo_url} alt="" />}
            <strong style={{ color: settings.accent_color || '#c8f135' }}>{settings.name} Shifts</strong>
            <span>{settings.email_footer || 'Rock & Roll Schedule - Venue Staffing Made Simple'}</span>
          </div>
          <button
            className="btn btn-primary"
            disabled={saving === 'branding' || !canBrand}
            onClick={() => saveSection('branding', {
              logo_url: settings.logo_url,
              accent_color: settings.accent_color,
              email_footer: settings.email_footer,
            })}
          >
            {saving === 'branding' ? 'Saving...' : 'Save Personality'}
          </button>
        </>
      )
    }
    if (section === 'operations') {
      return (
        <>
          <div className="field">
            <label className="label">Venue Address</label>
            <input
              value={settings.venue_address || ''}
              onChange={e => update('venue_address', e.target.value)}
              placeholder="Full venue address"
              disabled={!canUseOperations}
            />
          </div>
          <div className="field">
            <label className="label">Maps URL</label>
            <input
              value={settings.maps_url || ''}
              onChange={e => update('maps_url', e.target.value)}
              placeholder="https://maps.google.com/..."
              disabled={!canUseOperations}
            />
          </div>
          <div className={styles.row2}>
            <div className="field">
              <label className="label">Venue Contact Name</label>
              <input value={settings.venue_contact_name || ''} onChange={e => update('venue_contact_name', e.target.value)} disabled={!canUseOperations} />
            </div>
            <div className="field">
              <label className="label">Venue Contact Phone</label>
              <input value={settings.venue_contact_phone || ''} onChange={e => update('venue_contact_phone', e.target.value)} disabled={!canUseOperations} />
            </div>
          </div>
          <div className="field">
            <label className="label">Venue Contact Email</label>
            <input
              type="email"
              value={settings.venue_contact_email || ''}
              onChange={e => update('venue_contact_email', e.target.value)}
              placeholder="ops@example.com"
              disabled={!canUseOperations}
            />
          </div>
          <div className={styles.row2}>
            <div className="field">
              <label className="label">Parking Instructions</label>
              <textarea value={settings.parking_instructions || ''} onChange={e => update('parking_instructions', e.target.value)} disabled={!canUseOperations} />
            </div>
            <div className="field">
              <label className="label">Default Load-In Notes</label>
              <textarea value={settings.default_load_in_notes || ''} onChange={e => update('default_load_in_notes', e.target.value)} disabled={!canUseOperations} />
            </div>
          </div>
          <div className={styles.row2}>
            <div className="field">
              <label className="label">Wi-Fi Info</label>
              <textarea value={settings.wifi_info || ''} onChange={e => update('wifi_info', e.target.value)} disabled={!canUseOperations} />
            </div>
            <div className="field">
              <label className="label">Green Room Notes</label>
              <textarea value={settings.green_room_notes || ''} onChange={e => update('green_room_notes', e.target.value)} disabled={!canUseOperations} />
            </div>
          </div>
          <div className="field">
            <label className="label">Accessibility Notes</label>
            <textarea value={settings.accessibility_notes || ''} onChange={e => update('accessibility_notes', e.target.value)} disabled={!canUseOperations} />
          </div>
          <button
            className="btn btn-primary"
            disabled={saving === 'operations' || !canUseOperations}
            onClick={() => saveSection('operations', {
              venue_address: settings.venue_address,
              maps_url: settings.maps_url,
              parking_instructions: settings.parking_instructions,
              default_load_in_notes: settings.default_load_in_notes,
              wifi_info: settings.wifi_info,
              green_room_notes: settings.green_room_notes,
              venue_contact_name: settings.venue_contact_name,
              venue_contact_phone: settings.venue_contact_phone,
              venue_contact_email: settings.venue_contact_email,
              accessibility_notes: settings.accessibility_notes,
            })}
          >
            {saving === 'operations' ? 'Saving...' : 'Save Operations Info'}
          </button>
          <div className={styles.row2} style={{ marginTop: 16 }}>
            <div>
              <label className="label">Venue Brief</label>
              <p className={styles.helpText}>
                A shareable link with your address, parking, load-in, Wi-Fi, and contact info — not tied to any show.
                Good for sending to an artist before a date is booked.
              </p>
            </div>
            <button className="btn btn-ghost" disabled={copyingVenueBrief} onClick={copyVenueBrief}>
              {copyingVenueBrief ? 'Copying...' : 'Copy Venue Brief Link'}
            </button>
          </div>
        </>
      )
    }
    if (section === 'integrations') {
      return (
        <>
          <div className={styles.syncBox}>
            <div>
              <strong>Event Source</strong>
              <span>Controls how future events are added. Existing events are unchanged.</span>
            </div>
            <div className={styles.modeGrid}>
              {[
                ['google_calendar', 'Google Calendar', 'Import future events from your connected calendar.'],
                ['rr_schedule', 'RR Schedule', 'Create future events directly in RR Schedule.'],
                ['undecided', 'Decide later', 'Keep the schedule empty until you choose.'],
              ].map(([value, title, body]) => (
                <button
                  key={value}
                  type="button"
                  className={`${styles.modeCard} ${settings.event_source === value ? styles.modeActive : ''}`}
                  onClick={() => saveEventSource(value as NonNullable<Settings['event_source']>)}
                  disabled={saving === 'event-source'}
                >
                  <strong>{title}</strong>
                  <span>{body}</span>
                </button>
              ))}
            </div>
          </div>

          {googleStatus?.enabled && !googleStatus.configured && (
            <div className={styles.upgradePrompt}>
              Google Calendar connection is not available yet.
            </div>
          )}
          {googleStatus?.enabled && googleStatus.configured && !googleStatus.connected && (
            <div className={styles.upgradePrompt}>
              <strong>Google Calendar disconnected</strong>
              <span>Existing events stay saved. Reconnect when you want future imports and change review to resume.</span>
            </div>
          )}

          <div className={styles.integrationHeader}>
            <div>
              <strong>Google Calendar</strong>
              <span>
                {googleStatus?.connected
                  ? `Connected${googleStatus.connection?.selected_calendar_summary ? ` to ${googleStatus.connection.selected_calendar_summary}` : ''}`
                  : 'Not connected'}
              </span>
            </div>
            <div className={styles.integrationActions}>
              {!googleStatus?.connected ? (
                <button
                  className="btn btn-primary"
                  disabled={googleLoading === 'google-connect' || googleStatus?.enabled === false}
                  onClick={connectGoogle}
                >
                  {googleLoading === 'google-connect' ? 'Opening Google...' : 'Reconnect'}
                </button>
              ) : (
                <>
                  <button className="btn btn-ghost" onClick={loadCalendars} disabled={googleLoading === 'calendars'}>
                    {googleLoading === 'calendars' ? 'Loading...' : 'Change Calendar'}
                  </button>
                  <button
                    className="btn btn-ghost"
                    disabled={googleLoading === 'google-connect'}
                    onClick={connectGoogle}
                  >
                    {googleLoading === 'google-connect' ? 'Opening Google...' : 'Reconnect Google'}
                  </button>
                  <button className="btn btn-danger" onClick={requestGoogleDisconnect} disabled={googleLoading === 'disconnect'}>
                    Disconnect Google Calendar
                  </button>
                </>
              )}
            </div>
          </div>

          {googleStatus?.connected && googleCalendars.length > 0 && (
            <div className={styles.calendarSelectRow}>
              <div className="field">
                <label className="label">Connected Calendar</label>
                <select value={selectedGoogleCalendar} onChange={e => setSelectedGoogleCalendar(e.target.value)}>
                  {googleCalendars.map(calendar => (
                    <option key={calendar.id} value={calendar.id}>
                      {calendar.summary}{calendar.primary ? ' (Primary)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <button className="btn btn-primary" onClick={saveGoogleCalendar} disabled={googleLoading === 'calendar' || !selectedGoogleCalendar}>
                {googleLoading === 'calendar' ? 'Saving...' : 'Save Calendar'}
              </button>
            </div>
          )}

          {googleStatus?.connected && (
            <div className={styles.syncBox}>
              <div>
                <strong>Import Mode</strong>
                <span>Controls what Event Operations does when you sync a month.</span>
              </div>
              <div className={styles.modeGrid}>
                <button
                  type="button"
                  className={`${styles.modeCard} ${googleStatus.connection?.import_mode === 'quick' ? styles.modeActive : ''}`}
                  onClick={() => saveGoogleImportMode('quick')}
                  disabled={googleLoading === 'import-mode'}
                >
                  <strong>This is our venue calendar.</strong>
                  <span>Automatically import new events.</span>
                </button>
                <button
                  type="button"
                  className={`${styles.modeCard} ${googleStatus.connection?.import_mode === 'review' ? styles.modeActive : ''}`}
                  onClick={() => saveGoogleImportMode('review')}
                  disabled={googleLoading === 'import-mode'}
                >
                  <strong>This calendar also contains personal events.</strong>
                  <span>Review events before importing.</span>
                </button>
              </div>
            </div>
          )}

          <div className={styles.syncBox}>
            <div>
              <strong>Hidden Calendar Entries</strong>
              <span>Entries marked “not a show” stay out of staffing until restored.</span>
            </div>
            {hiddenEvents.length === 0 ? (
              <p className={styles.inlineEmpty}>No hidden entries.</p>
            ) : (
              <div className={styles.restoreList}>
                {hiddenEvents.map(event => (
                  <div key={event.id} className={styles.restoreRow}>
                    <span>
                      <strong>{event.name}</strong>
                      <small>{event.date?.slice(0, 10)} · {eventSourceLabel(settings.event_source)}</small>
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={saving === `restore-event-${event.id}`}
                      onClick={() => restoreStaffingEvent(event)}
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )
    }
    return (
      <>
        <div className="field">
          <label className="label">New Passcode</label>
          <input
            type="password"
            value={passcode}
            onChange={e => setPasscode(e.target.value)}
            placeholder="At least 8 characters"
          />
        </div>
        <div className="field">
          <label className="label">Confirm Passcode</label>
          <input
            type="password"
            value={passcodeConfirm}
            onChange={e => setPasscodeConfirm(e.target.value)}
            placeholder="Type it again"
          />
        </div>
        <button
          className="btn btn-primary"
          disabled={saving === 'passcode'}
          onClick={savePasscode}
        >
          {saving === 'passcode' ? 'Saving...' : 'Update Passcode'}
        </button>
      </>
    )
  }

  return (
    <>
      <Nav />
      <main className={styles.main}>
        <div className={styles.header}>
          <div>
            <h1 className={styles.title}>Settings</h1>
            <p className={styles.subtitle}>Venue profile, staff defaults, notifications, and passcode.</p>
          </div>
          <div className={styles.headerBadges}>
            <span className={styles.planBadge}>{billingLabel(settings)}</span>
            <span className={styles.planBadge}>{planLabel(settings.plan)}</span>
            <span className={`${styles.statusBadge} ${statusClass}`}>{settings.status}</span>
          </div>
        </div>

        {healthStatus && healthStatus.ok === false && (
          <div className={`${styles.upgradePrompt} ${styles.wideCard}`}>
            Production schema is behind the current app. Run <code>railway ssh npm run db:migrate</code>
            {healthStatus.missing_columns?.length ? ` to add: ${healthStatus.missing_columns.join(', ')}.` : '.'}
          </div>
        )}

        <div className={styles.searchBox}>
          <span aria-hidden="true">⌕</span>
          <input
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
          />
        </div>

        <div className={styles.settingsGroups}>
          {filteredGroups.length === 0 ? (
            <p className={styles.emptyState}>No settings match <span>{search}</span>.</p>
          ) : filteredGroups.map(group => (
            <section key={group.label} className={styles.settingsGroup}>
              <h2>{group.label}</h2>
              <div className={group.label === 'Account' ? styles.quietList : styles.settingsList}>
                {group.rows.map(row => (
                  <SettingsRow
                    key={row.key}
                    row={row}
                    active={activePanel === row.key}
                    onClick={() => setActivePanel(row.key)}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>

        {activeRow && activePanel && (
          <SettingsPanel
            title={activeRow.title}
            icon={activeRow.icon}
            tone={activeRow.tone}
            onClose={() => setActivePanel(null)}
          >
            {renderPanelBody(activePanel)}
          </SettingsPanel>
        )}

        {dangerAction && (
          <DangerModal
            action={dangerAction}
            loading={googleLoading === 'disconnect'}
            onCancel={() => setDangerAction(null)}
            onConfirm={confirmDangerAction}
          />
        )}
      </main>
    </>
  )
}
