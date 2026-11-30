'use client'
import { Fragment, useEffect, useState, useCallback, useMemo, useRef } from 'react'
import Nav from '@/components/Nav'
import { useToast } from '@/components/Toast'
import { useConfirm } from '@/components/ConfirmDialog'
import RecurringSetupFlow, { RecurringRole } from '@/components/RecurringSetupFlow'
import SoundAssignModal, { PostAssignStandingPrompt } from '@/components/SoundAssignModal'
import RoleAssignFlow from '@/components/RoleAssignFlow'
import { Assignment, Event, EventNote, EventUpdate, Staff } from '@/lib/types'
import { detectArtistNamesFromTitle } from '@/lib/artistNameDetection'
import { isLikelyPersonalCalendarEvent, isStaffableEvent } from '@/lib/eventVisibility'
import { STAFFING_ROLE_OPTIONS, activeRoleOptions, filterActiveRoles, normalizeRoleList } from '@/lib/roles'
import styles from './events.module.css'

type WorkspaceTab = 'details' | 'staffing' | 'artist' | 'operations'
type NotifyQueueEntry = {
  staffId: number
  staffName: string
  role: string
  roleLabel: string
  eventIds: number[]
}
type PendingAssignmentRemoval = {
  assignment: Assignment
}

type EventForm = {
  name: string
  date: string
  time: string
  notes: string
  promoter_email: string
  band_contact_email: string
  event_schedule: string
  public_event_description: string
  ticket_url: string
  ticket_price_note: string
  hospitality_notes: string
  venue_rules: string
  venue_address: string
  maps_url: string
  parking_instructions: string
  load_in_notes: string
  green_room_notes: string
  venue_contact_name: string
  venue_contact_phone: string
  venue_contact_email: string
  accessibility_notes: string
  staffing_roles: string[]
  bar_notes: string
  door_notes: string
  assistant_prep_notes: string
  engineer_notes: string
  estimated_setup: string
  prep_confidence: 'low' | 'medium' | 'high'
  linked_artist_names: string
}

type DetectedArtist = {
  id: string
  name: string
  confirmed: boolean
  editing: boolean
}

const EMPTY = {
  name: '',
  date: '',
  time: '',
  notes: '',
  promoter_email: '',
  band_contact_email: '',
  event_schedule: '',
  public_event_description: '',
  ticket_url: '',
  ticket_price_note: '',
  hospitality_notes: '',
  venue_rules: '',
  venue_address: '',
  maps_url: '',
  parking_instructions: '',
  load_in_notes: '',
  green_room_notes: '',
  venue_contact_name: '',
  venue_contact_phone: '',
  venue_contact_email: '',
  accessibility_notes: '',
  staffing_roles: [] as string[],
  bar_notes: '',
  door_notes: '',
  assistant_prep_notes: '',
  engineer_notes: '',
  estimated_setup: '',
  prep_confidence: 'medium' as const,
  linked_artist_names: '',
}

function artistKey(name: string) {
  return name.trim().toLowerCase()
}

function namesFromLinkedArtists(value: string) {
  return value.split(',').map(item => item.trim()).filter(Boolean)
}

function artistNamesValue(artists: DetectedArtist[]) {
  return artists
    .filter(artist => artist.confirmed && artist.name.trim())
    .map(artist => artist.name.trim())
    .join(', ')
}

function detectedArtistsForEventName(name: string, linkedNames: string[] = []) {
  const detected = detectArtistNamesFromTitle(name)
  const combined = [
    ...linkedNames.map(item => ({ name: item, confirmed: true })),
    ...detected.map(item => ({ name: item, confirmed: false })),
  ]
  const seen = new Set<string>()
  return combined.flatMap((item, index) => {
    const cleanName = item.name.trim()
    const key = artistKey(cleanName)
    if (!cleanName || seen.has(key)) return []
    seen.add(key)
    return [{
      id: `${key || 'artist'}-${index}`,
      name: cleanName,
      confirmed: item.confirmed,
      editing: false,
    }]
  })
}

type GoogleStatus = {
  enabled: boolean
  plan: string
  configured: boolean
  connected: boolean
  connection: {
    google_account_email: string | null
    selected_calendar_id: string | null
    selected_calendar_summary: string | null
    token_expires_at: string | null
    last_synced_at: string | null
    last_change_checked_at: string | null
    last_change_check_status: string | null
    last_change_check_message: string | null
    pending_change_count: number
    import_mode: 'quick' | 'review' | null
  } | null
}

type GoogleCalendar = {
  id: string
  summary: string
  primary?: boolean
  accessRole?: string
}

type ImportedGoogleEvent = {
  id: number
  title: string
  description: string | null
  location: string | null
  google_status: string | null
  start_at: string | null
  end_at: string | null
  all_day: boolean
  import_status: string
  rrs_event_id: number | null
  classification: 'likely_venue_event' | 'personal_task' | 'hold_tba' | 'canceled' | 'already_imported'
}

type GoogleEventChange = {
  id: number
  event_id: number | null
  change_type: 'cancelled' | 'time_changed' | 'title_changed' | 'details_changed'
  summary: string
  status: 'pending' | 'resolved' | 'ignored'
  local_snapshot: {
    name?: string
    date?: string
    time?: string | null
  }
  google_snapshot: {
    title?: string
    event_date?: string | null
    event_time?: string | null
    status?: string | null
  }
  event_name: string | null
  event_date: string | null
  event_time: string | null
  google_sync_status: string | null
  assigned_count: number
  detected_at: string
  notified_count: number
}

type GoogleImportMode = 'undecided' | 'quick' | 'review'
type GoogleImportWindow = 'current_month' | 'next_month' | 'two_months'
type GoogleReviewFilter = 'recommended' | 'needs_review' | 'ignored' | 'all'
type EventListFilter = 'all' | 'needs_staffing'
type EventSource = 'google_calendar' | 'rr_schedule' | 'undecided' | null

function monthValue(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function isMonthValue(value: string | null) {
  return Boolean(value && /^\d{4}-\d{2}$/.test(value))
}

function initialMonthValue() {
  if (typeof window === 'undefined') return monthValue()
  const value = new URLSearchParams(window.location.search).get('month')
  return isMonthValue(value) ? value as string : monthValue()
}

function eventMonthValue(date: string) {
  return date.split('T')[0].slice(0, 7)
}

function eventDayKey(date: string) {
  return date.split('T')[0]
}

function splitDisplayTitle(name: string) {
  const value = String(name || '').trim()
  const match = value.match(/[~|]\s*|\s+-\s+/)
  if (!match || match.index === undefined) return { title: value, remainder: '' }
  return {
    title: value.slice(0, match.index).trim(),
    remainder: value.slice(match.index + match[0].length).trim(),
  }
}

function titleCaseWord(word: string, index: number) {
  const known = new Map([
    ['bff.fm', 'BFF.FM'],
    ['dj', 'DJ'],
    ['djs', 'DJs'],
    ['w/', 'w/'],
    ['r&b', 'R&B'],
    ['am', 'AM'],
    ['pm', 'PM'],
  ])
  const preserved = known.get(word.toLowerCase())
  if (preserved) return preserved
  if (index > 0 && ['and', 'or', 'the', 'a', 'an', 'of', 'to', 'for', 'in', 'on', 'at'].includes(word.toLowerCase())) {
    return word.toLowerCase()
  }
  if (word.includes('.')) {
    const lower = word.toLowerCase()
    if (lower.split('.').every(part => part.length <= 3)) return word.toUpperCase()
  }
  return word
    .split(/([/'’])/)
    .map(part => /^[A-Za-z]/.test(part) ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part)
    .join('')
}

function displayEventTitle(name: string) {
  const { title } = splitDisplayTitle(name)
  return title
    .replace(/\s+/g, ' ')
    .split(' ')
    .map(titleCaseWord)
    .join(' ')
    || String(name || '').trim()
}

function displayEventNote(ev: Event) {
  if (ev.notes?.trim()) return ev.notes
  return splitDisplayTitle(ev.name).remainder
}

function dayDividerLabel(date: string) {
  const parsed = new Date(`${eventDayKey(date)}T12:00:00`)
  const parts = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).formatToParts(parsed)
  const weekday = parts.find(part => part.type === 'weekday')?.value || ''
  const day = parts.find(part => part.type === 'day')?.value || ''
  const month = parts.find(part => part.type === 'month')?.value || ''
  return `${weekday} ${day} ${month}`.toUpperCase()
}

function addMonthsToValue(value: string, offset: number) {
  const [year, month] = value.split('-').map(Number)
  return monthValue(new Date(year, month - 1 + offset, 1))
}

function monthOptions(pastMonths = 6, futureMonths = 18) {
  const now = new Date()
  return Array.from({ length: pastMonths + futureMonths + 1 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - pastMonths + index, 1)
    return {
      value: monthValue(date),
      label: date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    }
  })
}

function parseBulkLine(line: string, year: number) {
  line = line.trim()
  if (!line) return null
  const parts = line.split(/\s*-\s*/)
  if (parts.length < 2) return null
  const datePart = parts[0].trim().replace(/(st|nd|rd|th)$/i, '')
  const namePart = parts[1].trim()
  const timePart = parts[2]?.trim() || ''
  const parsed = new Date(`${datePart} ${year}`)
  if (isNaN(parsed.getTime())) return null
  const dateStr = parsed.toISOString().split('T')[0]
  let timeStr = ''
  if (timePart) {
    const t = timePart.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i)
    if (t) {
      let h = parseInt(t[1])
      const m = t[2] ? parseInt(t[2]) : 0
      const ampm = t[3]?.toLowerCase()
      if (ampm === 'pm' && h < 12) h += 12
      if (ampm === 'am' && h === 12) h = 0
      timeStr = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    }
  }
  return { name: namePart, date: dateStr, time: timeStr, notes: '' }
}

function notifyScheduleChanged() {
  try {
    localStorage.setItem('rrs:schedule-updated', String(Date.now()))
  } catch {
    // Schedule also refreshes on focus; storage is just the cross-page signal.
  }
}

function notificationQueueStorageKey(venueKey: string, month: string) {
  return `rrs:${venueKey}:build-night-notification-queue:${month}`
}

function parseNotificationQueue(value: string | null): Record<number, NotifyQueueEntry> {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value)
    if (!parsed || typeof parsed !== 'object') return {}
    return Object.fromEntries(
      Object.values(parsed as Record<string, Partial<NotifyQueueEntry>>)
        .map(item => ({
          staffId: Number(item.staffId),
          staffName: String(item.staffName || ''),
          role: String(item.role || ''),
          roleLabel: String(item.roleLabel || ''),
          eventIds: Array.isArray(item.eventIds)
            ? Array.from(new Set(item.eventIds.map(Number).filter(Number.isInteger)))
            : [],
        }))
        .filter(item => Number.isInteger(item.staffId) && item.staffName && item.eventIds.length)
        .map(item => [item.staffId, item])
    )
  } catch {
    return {}
  }
}

export default function EventsPage() {
  const [events, setEvents]           = useState<Event[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [staff, setStaff]             = useState<Staff[]>([])
  const [form, setForm]               = useState<EventForm>(EMPTY)
  const [editing, setEditing]         = useState<number | null>(null)
  const [loading, setLoading]         = useState(false)
  const [bulkText, setBulkText]       = useState('')
  const [bulkLoading, setBulkLoading] = useState(false)
  const [tab, setTab]                 = useState<'single' | 'google'>('single')
  const [briefing, setBriefing]       = useState<Record<number, boolean>>({})
  const [linking, setLinking]         = useState<Record<number, boolean>>({})
  const [googleStatus, setGoogleStatus] = useState<GoogleStatus | null>(null)
  const [eventSource, setEventSource] = useState<EventSource>(null)
  const [venueStorageKey, setVenueStorageKey] = useState('default')
  const [googleCalendars, setGoogleCalendars] = useState<GoogleCalendar[]>([])
  const [selectedGoogleCalendar, setSelectedGoogleCalendar] = useState('')
  const [importedGoogleEvents, setImportedGoogleEvents] = useState<ImportedGoogleEvent[]>([])
  const [googleEventChanges, setGoogleEventChanges] = useState<GoogleEventChange[]>([])
  const [googleLoading, setGoogleLoading] = useState('')
  const [roleSaving, setRoleSaving] = useState<Record<string, boolean>>({})
  const [googleReconnectNeeded, setGoogleReconnectNeeded] = useState(false)
  const [googleImportMode, setGoogleImportMode] = useState<GoogleImportMode>('undecided')
  const [onboardingImportMode, setOnboardingImportMode] = useState<'quick' | 'review' | ''>('')
  const googleImportWindow: GoogleImportWindow = 'current_month'
  const [googleImportMonth, setGoogleImportMonth] = useState(initialMonthValue)
  const [googleReviewFilter, setGoogleReviewFilter] = useState<GoogleReviewFilter>('recommended')
  const [googleImportSummary, setGoogleImportSummary] = useState('')
  const [autoCheckKey, setAutoCheckKey] = useState('')
  const [calendarLoadAttempted, setCalendarLoadAttempted] = useState(false)
  const [reuseSource, setReuseSource] = useState<{ id: number; name: string } | null>(null)
  const [copyStaffFromReuse, setCopyStaffFromReuse] = useState(false)
  const [venueDefaultRoles, setVenueDefaultRoles] = useState<string[]>(['sound_engineer'])
  const [staffingSetupEvent, setStaffingSetupEvent] = useState<Event | null>(null)
  const [staffingSetupRoles, setStaffingSetupRoles] = useState<string[]>([])
  const [staffingSetupSaving, setStaffingSetupSaving] = useState(false)
  const [assistantPrepLoading, setAssistantPrepLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [eventListFilter, setEventListFilter] = useState<EventListFilter>('all')
  const [bulkOpen, setBulkOpen] = useState(false)
  const [focusIndex, setFocusIndex] = useState(0)
  const [importMenuOpen, setImportMenuOpen] = useState(false)
  const [personalBannerDismissed, setPersonalBannerDismissed] = useState(false)
  const [activeWorkspaceModal, setActiveWorkspaceModal] = useState<WorkspaceTab | null>(null)
  const [assignmentDraft, setAssignmentDraft] = useState<Record<string, string>>({})
  const [soundAssignEventId, setSoundAssignEventId] = useState<number | null>(null)
  const [soundOfferEvent, setSoundOfferEvent] = useState<Event | null>(null)
  const [soundOfferStaffId, setSoundOfferStaffId] = useState('')
  const [soundOfferSending, setSoundOfferSending] = useState(false)
  const [roleAssignTarget, setRoleAssignTarget] = useState<{ role: 'bar_staff' | 'door_staff'; eventId: number } | null>(null)
  const [notificationQueue, setNotificationQueue] = useState<Record<number, NotifyQueueEntry>>({})
  const [notificationOpen, setNotificationOpen] = useState(false)
  const [notificationSending, setNotificationSending] = useState(false)
  const [notificationStandingNames, setNotificationStandingNames] = useState<string[]>([])
  const [pendingRemovals, setPendingRemovals] = useState<Record<number, PendingAssignmentRemoval>>({})
  const [focusStaffingEventId, setFocusStaffingEventId] = useState<number | null>(null)
  const [focusStaffingRole, setFocusStaffingRole] = useState<string | null>(null)
  const [recurringSetupStaffId, setRecurringSetupStaffId] = useState<number | null>(null)
  const [recurringSetupRole, setRecurringSetupRole] = useState<RecurringRole | null>(null)
  const [recurringSetupDay, setRecurringSetupDay] = useState<number | null>(null)
  const [postAssignStandingPrompt, setPostAssignStandingPrompt] = useState<PostAssignStandingPrompt | null>(null)
  const [detectedArtists, setDetectedArtists] = useState<DetectedArtist[]>([])
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('details')
  const [eventNotes, setEventNotes] = useState<EventNote[]>([])
  const [eventUpdates, setEventUpdates] = useState<EventUpdate[]>([])
  const [workspaceLoading, setWorkspaceLoading] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [updateDraft, setUpdateDraft] = useState({
    category: 'venue_ops',
    message: '',
    target_scope: 'all_staff',
    target_roles: [] as string[],
    notify: false,
  })
  const removalTimers = useRef<Record<number, number>>({})
  const [dataLoaded, setDataLoaded] = useState(false)

  const load = useCallback(async () => {
    const [data, settings, google, imported, googleChanges, assignmentData, staffData] = await Promise.all([
      fetch('/api/events', { cache: 'no-store' }).then(r => r.json()),
      fetch('/api/venue-settings').then(r => r.json()).catch(() => null),
      fetch('/api/integrations/google/status').then(r => r.json()).catch(() => null),
      fetch('/api/integrations/google/imported').then(r => r.ok ? r.json() : []).catch(() => []),
      fetch(`/api/integrations/google/changes?month=${encodeURIComponent(googleImportMonth)}`).then(r => r.ok ? r.json() : []).catch(() => []),
      fetch('/api/assignments', { cache: 'no-store' }).then(r => r.ok ? r.json() : []).catch(() => []),
      fetch('/api/staff', { cache: 'no-store' }).then(r => r.ok ? r.json() : []).catch(() => []),
    ])
    setEvents(data)
    setDataLoaded(true)
    setAssignments(Array.isArray(assignmentData) ? assignmentData : [])
    setStaff(Array.isArray(staffData) ? staffData : [])
    const defaults = normalizeRoleList(settings?.default_shift_roles)
    const activeDefaults = defaults.length
      ? defaults
      : ['sound_engineer']
    setVenueDefaultRoles(activeDefaults)
    setForm(current => {
      const roles = current.staffing_roles.length
        ? filterActiveRoles(current.staffing_roles, activeDefaults)
        : activeDefaults
      return { ...current, staffing_roles: roles }
    })
    setGoogleStatus(google)
    setEventSource(settings?.event_source ?? google?.event_source ?? null)
    setVenueStorageKey(settings?.slug || 'default')
    setImportedGoogleEvents(Array.isArray(imported) ? imported : [])
    setGoogleEventChanges(Array.isArray(googleChanges) ? googleChanges : [])
    if (google?.connection?.selected_calendar_id) setSelectedGoogleCalendar(google.connection.selected_calendar_id)
    setGoogleImportMode(google?.connection?.import_mode === 'quick' ? 'quick' : google?.connection?.import_mode === 'review' ? 'review' : 'undecided')
  }, [googleImportMonth])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const timers = removalTimers.current
    return () => {
      Object.values(timers).forEach(timer => window.clearTimeout(timer))
    }
  }, [])

  useEffect(() => {
    try {
      setPersonalBannerDismissed(localStorage.getItem(`rrs:${venueStorageKey}:personal-calendar-banner-dismissed`) === '1')
    } catch {
      setPersonalBannerDismissed(false)
    }
  }, [venueStorageKey])

  useEffect(() => {
    try {
      setNotificationQueue(parseNotificationQueue(sessionStorage.getItem(notificationQueueStorageKey(venueStorageKey, googleImportMonth))))
    } catch {
      setNotificationQueue({})
    }
  }, [venueStorageKey, googleImportMonth])

  useEffect(() => {
    if (!notificationOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [notificationOpen])

  const loadWorkspace = useCallback(async (eventId: number) => {
    setWorkspaceLoading(true)
    try {
      const [notes, updates] = await Promise.all([
        fetch(`/api/events/${eventId}/workspace/notes`).then(r => r.ok ? r.json() : []),
        fetch(`/api/events/${eventId}/workspace/updates`).then(r => r.ok ? r.json() : []),
      ])
      setEventNotes(Array.isArray(notes) ? notes : [])
      setEventUpdates(Array.isArray(updates) ? updates : [])
    } finally {
      setWorkspaceLoading(false)
    }
  }, [])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const eventId = Number(params.get('event'))
    if (params.get('create') === '1') {
      openCreate()
      params.delete('create')
      window.history.replaceState({}, '', params.toString() ? `${window.location.pathname}?${params.toString()}` : window.location.pathname)
      return
    }
    if (Number.isInteger(eventId) && eventId > 0) {
      setEditing(eventId)
      setCreateOpen(false)
      setWorkspaceTab('details')
    }
    const google = params.get('google')
    if (google === 'connected') {
      setTab('google')
      showToast('Google Calendar connected')
      window.history.replaceState({}, '', `${window.location.pathname}?month=${googleImportMonth}`)
      load()
    }
    if (google === 'failed') {
      setTab('google')
      showToast('Google Calendar connection failed', { variant: 'error' })
      window.history.replaceState({}, '', `${window.location.pathname}?month=${googleImportMonth}`)
    }
    // This effect only consumes one-time URL handoffs after navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, googleImportMonth])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const eventId = Number(params.get('event'))
    if (!Number.isInteger(eventId) || eventId <= 0 || !events.length) return
    const linkedEvent = events.find(event => event.id === eventId)
    if (!linkedEvent) return
    const linkedMonth = eventMonthValue(linkedEvent.date)
    if (linkedMonth === googleImportMonth) return
    setGoogleImportMonth(linkedMonth)
    params.set('month', linkedMonth)
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`)
  }, [events, googleImportMonth])

  function fmtDate(d: string) {
    return new Date(d.split('T')[0] + 'T12:00:00').toLocaleDateString('en-GB', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
    })
  }

  function eventWeekdayValue(date: string) {
    return new Date(date.split('T')[0] + 'T12:00:00').getDay()
  }

  function fmtTime(value: string | null) {
    if (!value) return ''
    const [hours = '0', minutes = '0'] = value.split(':')
    const date = new Date()
    date.setHours(Number(hours), Number(minutes), 0, 0)
    return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  }

  const { showToast } = useToast()
  const confirmAction = useConfirm()
  const [notifyingAssignmentId, setNotifyingAssignmentId] = useState<number | null>(null)
  const activeStaffingRoles = activeRoleOptions(venueDefaultRoles)
  const notificationPeople = useMemo(
    () => Object.values(notificationQueue).sort((a, b) => a.staffName.localeCompare(b.staffName)),
    [notificationQueue]
  )
  const pendingNotificationCount = notificationPeople.length
  const managerAnnouncementTargets = [
    { value: 'all_staff', label: 'All Staff' },
    ...activeStaffingRoles.map(role => ({ value: role.value, label: role.label.replace(' Engineer', '') })),
  ]
  const googleImportMonths = monthOptions()
  const selectedGoogleMonthLabel =
    googleImportMonths.find(option => option.value === googleImportMonth)?.label || googleImportMonth

  function selectWorkingMonth(value: string, options: { closeWorkspace?: boolean } = {}) {
    if (!isMonthValue(value)) return
    setGoogleImportMonth(value)
    if (options.closeWorkspace) {
      closeWorkspace()
    }
    const params = new URLSearchParams(window.location.search)
    params.set('month', value)
    if (options.closeWorkspace) params.delete('event')
    const query = params.toString()
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
  }

  function rolesForEvent(ev: Event) {
    return ev.staffing_roles !== null && ev.staffing_roles !== undefined
      ? filterActiveRoles(ev.staffing_roles, venueDefaultRoles)
      : normalizeRoleList(venueDefaultRoles)
  }

  function roleShortLabel(role: string) {
    switch (role) {
      case 'sound_engineer': return 'Sound'
      case 'bar_staff': return 'Bar'
      case 'door_staff': return 'Door'
      case 'security': return 'Security'
      default: return role
    }
  }

  function roleLongLabel(role: string) {
    return STAFFING_ROLE_OPTIONS.find(item => item.value === role)?.label || roleShortLabel(role)
  }

  function roleNotificationLabel(role: string) {
    if (role === 'bar_staff') return 'Bar Staff'
    if (role === 'door_staff') return 'Door Staff'
    if (role === 'security') return 'Security'
    return roleLongLabel(role)
  }

  function avatarStyle(seed: number) {
    const palette = [
      ['rgba(156, 122, 201, 0.2)', '#bb9ce0'],
      ['rgba(103, 184, 148, 0.2)', '#67b894'],
      ['rgba(90, 150, 201, 0.2)', '#78b4e0'],
      ['rgba(201, 136, 90, 0.2)', '#dba578'],
      ['rgba(220, 178, 79, 0.18)', '#dcb24f'],
    ]
    const [background, color] = palette[Math.abs(seed) % palette.length]
    return { background, color }
  }

  function persistNotificationQueue(next: Record<number, NotifyQueueEntry>) {
    setNotificationQueue(next)
    try {
      const key = notificationQueueStorageKey(venueStorageKey, googleImportMonth)
      if (Object.keys(next).length) {
        sessionStorage.setItem(key, JSON.stringify(next))
      } else {
        sessionStorage.removeItem(key)
      }
    } catch {
      // Session state is a convenience; the saved assignments remain the source of truth.
    }
  }

  function clearNotificationQueue() {
    persistNotificationQueue({})
  }

  function standingStaffNamesForEvent(eventId: number) {
    return Array.from(new Set(assignments
      .filter(assignment => assignment.event_id === eventId && assignment.standing_assignment_id)
      .map(assignment => assignment.staff_name)
      .filter((name): name is string => Boolean(name))))
  }

  function queueManualAssignments(items: Array<{ staffId: number; role: string; eventId: number }>) {
    if (!items.length) return {}
    const next = { ...notificationQueue }
    for (const item of items) {
      const staffMember = staff.find(member => member.id === item.staffId)
      const event = events.find(currentEvent => currentEvent.id === item.eventId)
      if (!staffMember || !event || eventMonthValue(event.date) !== googleImportMonth) continue
      const current = next[item.staffId] || {
        staffId: item.staffId,
        staffName: staffMember.name,
        role: item.role,
        roleLabel: roleNotificationLabel(item.role),
        eventIds: [],
      }
      next[item.staffId] = {
        ...current,
        staffName: staffMember.name,
        role: item.role,
        roleLabel: roleNotificationLabel(item.role),
        eventIds: Array.from(new Set([...current.eventIds, item.eventId])),
      }
    }
    persistNotificationQueue(next)
    return next
  }

  function returnToEvents() {
    setNotificationOpen(false)
    setNotificationStandingNames([])
    closeWorkspace()
  }

  async function sendQueuedSchedules() {
    if (!notificationPeople.length) {
      returnToEvents()
      return
    }
    setNotificationSending(true)
    try {
      const res = await fetch('/api/assignments/batch-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staff_ids: notificationPeople.map(person => person.staffId),
          month: googleImportMonth,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not send schedules', { variant: 'error' })
        return
      }
      const sentCount = Number(data.sent_count || 0)
      clearNotificationQueue()
      returnToEvents()
      await load()
      notifyScheduleChanged()
      showToast(`${sentCount} schedule${sentCount === 1 ? '' : 's'} sent.`)
    } finally {
      setNotificationSending(false)
    }
  }

  function keepAddingShowsFirst() {
    setNotificationOpen(false)
    setNotificationStandingNames([])
    closeWorkspace()
  }

  function skipNotificationForNow() {
    clearNotificationQueue()
    returnToEvents()
    showToast("Night saved — notify from Schedule page", { variant: 'info' })
  }

  async function finalizeRemoveAssignment(assignment: Assignment) {
    delete removalTimers.current[assignment.id]
    setPendingRemovals(current => {
      const next = { ...current }
      delete next[assignment.id]
      return next
    })
    try {
      const notifySound = assignment.role === 'sound_engineer' ? '?notify_sound_removed=1' : ''
      const res = await fetch(`/api/assignments/${assignment.id}${notifySound}`, { method: 'DELETE' })
      const data: { error?: string; email_status?: 'sent' | 'off' | 'failed' } = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not remove assignment', { variant: 'error' })
        await load()
        return
      }
      await load()
      notifyScheduleChanged()
      if (assignment.role === 'sound_engineer' && data.email_status === 'failed') {
        showToast('Removed. Sound email failed.', { variant: 'warning' })
      }
    } catch {
      showToast('Could not remove assignment', { variant: 'error' })
      await load()
    }
  }

  function beginRemoveAssignment(assignment: Assignment) {
    if (pendingRemovals[assignment.id]) return
    const timeoutId = window.setTimeout(() => {
      void finalizeRemoveAssignment(assignment)
    }, 5000)
    removalTimers.current[assignment.id] = timeoutId
    setPendingRemovals(current => ({
      ...current,
      [assignment.id]: { assignment },
    }))
    setAssignmentDraft(current => ({ ...current, [assignment.role]: '' }))
  }

  function undoRemoveAssignment(assignmentId: number) {
    const pending = pendingRemovals[assignmentId]
    const timer = removalTimers.current[assignmentId]
    if (timer) window.clearTimeout(timer)
    delete removalTimers.current[assignmentId]
    if (pending?.assignment) {
      setAssignmentDraft(current => ({
        ...current,
        [pending.assignment.role]: String(pending.assignment.staff_id),
      }))
    }
    setPendingRemovals(current => {
      const next = { ...current }
      delete next[assignmentId]
      return next
    })
  }

  function removeLinkLabel(assignment: Assignment) {
    return assignment.standing_assignment_id ? 'Remove for this show only' : 'Remove'
  }

  function renderRemoveControl(assignment: Assignment, className = styles.removeAssignmentLink) {
    if (pendingRemovals[assignment.id]) {
      return (
        <span className={styles.removedUndo}>
          Removed. <button type="button" onClick={() => undoRemoveAssignment(assignment.id)}>Undo?</button>
        </span>
      )
    }
    return (
      <button type="button" className={className} onClick={() => beginRemoveAssignment(assignment)}>
        {removeLinkLabel(assignment)}
      </button>
    )
  }

  function assignmentForRole(eventId: number, role: string) {
    return assignments.find(assignment => assignment.event_id === eventId && assignment.role === role)
  }

  function staffMatchesRole(staffRole: string | null | undefined, assignmentRole: string) {
    return staffRole === assignmentRole || (assignmentRole === 'sound_engineer' && staffRole === 'sound engineer')
  }

  function staffOptionsForRole(role: string) {
    return staff.filter(member => member.status === 'active' && staffMatchesRole(member.role, role))
  }

  const soundEngineerOptions = staffOptionsForRole('sound_engineer')

  function soundIsOpen(ev: Event | null | undefined) {
    return Boolean(ev && rolesForEvent(ev).includes('sound_engineer') && !assignmentForRole(ev.id, 'sound_engineer'))
  }

  function openSoundOfferModal(ev: Event) {
    setSoundOfferEvent(ev)
    setSoundOfferStaffId(soundEngineerOptions[0]?.id ? String(soundEngineerOptions[0].id) : '')
  }

  async function sendSoundOffer() {
    if (!soundOfferEvent || !soundOfferStaffId) return
    setSoundOfferSending(true)
    try {
      const res = await fetch('/api/shift-offers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_id: soundOfferEvent.id, staff_id: Number(soundOfferStaffId) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not notify engineer', { variant: 'error' })
        return
      }
      showToast(`Offer sent to ${data.staff_name || 'engineer'}`)
      setSoundOfferEvent(null)
      setSoundOfferStaffId('')
      await loadWorkspace(soundOfferEvent.id)
    } finally {
      setSoundOfferSending(false)
    }
  }

  async function importGoogleEventForSoundOffer(item: ImportedGoogleEvent) {
    if (item.rrs_event_id) {
      const existingEvent = events.find(ev => ev.id === item.rrs_event_id)
      if (existingEvent && soundIsOpen(existingEvent)) openSoundOfferModal(existingEvent)
      return
    }
    setGoogleLoading(`offer-${item.id}`)
    try {
      const res = await fetch(`/api/integrations/google/imported/${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'import' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.event) {
        showToast(data.error || 'Could not import event before notifying engineer', { variant: 'error' })
        return
      }
      showToast('Event imported. Choose an engineer.')
      await Promise.all([load(), loadGoogleIntegration()])
      notifyScheduleChanged()
      openSoundOfferModal(data.event as Event)
    } finally {
      setGoogleLoading('')
    }
  }

  function orderedRoles(roles: string[]) {
    return activeRoleOptions(venueDefaultRoles)
      .map(role => role.value)
      .filter(role => roles.includes(role))
  }

  async function toggleEventRole(ev: Event, role: string) {
    const key = `${ev.id}:${role}`
    if (roleSaving[key]) return
    const currentRoles = rolesForEvent(ev)
    const isActive = currentRoles.includes(role)
    const assignment = assignmentForRole(ev.id, role)
    if (isActive && assignment) {
      const staffName = assignment.staff_name || 'A staff member'
      const confirmed = await confirmAction({
        title: 'Remove this role?',
        body: `${staffName} is assigned as ${roleLongLabel(role)}.`,
        detail: `${staffName} will be unassigned from this show. They are not notified automatically.`,
        confirmLabel: 'Remove & Unassign',
      })
      if (!confirmed) return
    }
    const nextRoles = isActive
      ? currentRoles.filter(item => item !== role)
      : orderedRoles([...currentRoles, role])
    setRoleSaving(current => ({ ...current, [key]: true }))
    try {
      const res = await fetch(`/api/events/${ev.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffing_roles: nextRoles }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not update event roles', { variant: 'error' })
        return
      }
      setEvents(current => current.map(event =>
        event.id === ev.id ? { ...event, staffing_roles: nextRoles } : event
      ))
      if (isActive) {
        setAssignments(current => current.filter(item => !(item.event_id === ev.id && item.role === role)))
      }
      notifyScheduleChanged()
      showToast(`${roleShortLabel(role)} ${isActive ? 'removed from' : 'added to'} ${ev.name}`)
    } finally {
      setRoleSaving(current => ({ ...current, [key]: false }))
    }
  }

  function googleNeedsReconnect(message: unknown) {
    return typeof message === 'string' && message.toLowerCase().includes('connection expired')
  }

  async function loadGoogleIntegration() {
    const [google, imported, googleChanges] = await Promise.all([
      fetch('/api/integrations/google/status').then(r => r.json()).catch(() => null),
      fetch('/api/integrations/google/imported').then(r => r.ok ? r.json() : []).catch(() => []),
      fetch(`/api/integrations/google/changes?month=${encodeURIComponent(googleImportMonth)}`).then(r => r.ok ? r.json() : []).catch(() => []),
    ])
    setGoogleStatus(google)
    setImportedGoogleEvents(Array.isArray(imported) ? imported : [])
    setGoogleEventChanges(Array.isArray(googleChanges) ? googleChanges : [])
    if (google?.connection?.selected_calendar_id) setSelectedGoogleCalendar(google.connection.selected_calendar_id)
    setGoogleImportMode(google?.connection?.import_mode === 'quick' ? 'quick' : google?.connection?.import_mode === 'review' ? 'review' : 'undecided')
  }

  async function loadCalendars() {
    setGoogleLoading('calendars')
    setCalendarLoadAttempted(true)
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

  async function saveGoogleCalendarSelection(calendar: GoogleCalendar) {
    if (!calendar) return false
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
        return false
      }
      const cleanup = data.cleanup || {}
      const cleanedCount = Number(cleanup.removed_events || 0) + Number(cleanup.cleared_imported_rows || 0) + Number(cleanup.cleared_synced_months || 0)
      showToast(data.calendar_changed && cleanedCount > 0
        ? 'Google Calendar selected. Previous calendar sync cleared.'
        : 'Google Calendar selected')
      await loadGoogleIntegration()
      return true
    } finally {
      setGoogleLoading('')
    }
  }

  async function saveGoogleCalendar() {
    const calendar = googleCalendars.find(item => item.id === selectedGoogleCalendar)
    if (!calendar) return
    await saveGoogleCalendarSelection(calendar)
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
        return false
      }
      setGoogleImportMode(importMode)
      showToast('Google import mode saved')
      await loadGoogleIntegration()
      return true
    } finally {
      setGoogleLoading('')
    }
  }

  async function finishGoogleOnboarding() {
    const needsCalendar = !googleStatus?.connection?.selected_calendar_id
    const needsMode = !googleStatus?.connection?.import_mode
    const mode = googleStatus?.connection?.import_mode || onboardingImportMode

    if (needsCalendar) {
      const calendar = googleCalendars.find(item => item.id === selectedGoogleCalendar)
      if (!calendar) {
        showToast('Choose a calendar first', { variant: 'warning' })
        return
      }
      const savedCalendar = await saveGoogleCalendarSelection(calendar)
      if (!savedCalendar) return
    }

    if (needsMode) {
      if (!mode) {
        showToast('Choose how this calendar is used', { variant: 'warning' })
        return
      }
      const savedMode = await saveGoogleImportMode(mode)
      if (!savedMode) return
    }

    showToast('Google Calendar setup complete')
    await loadGoogleIntegration()
  }

  async function syncGoogleEvents(mode: 'quick' | 'review') {
    setGoogleLoading('sync')
    setGoogleImportSummary('')
    try {
      const res = await fetch('/api/integrations/google/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, window: googleImportWindow, month: googleImportMonth }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (googleNeedsReconnect(data.error)) setGoogleReconnectNeeded(true)
        showToast(data.error || 'Google sync failed', { variant: 'error' })
        return
      }
      setGoogleReconnectNeeded(false)
      if (mode === 'quick') {
        const summary = data.summary || {}
        const pageText = summary.pages > 1 ? ` across ${summary.pages} Google pages` : ''
        setGoogleImportSummary(
          `${selectedGoogleMonthLabel}: scanned ${summary.scanned || 0}${pageText}. Imported ${summary.imported || 0}. Skipped ${summary.skipped_duplicates || 0} duplicates. Failed ${summary.failed || 0}.`
        )
        showToast(`Quick imported ${summary.imported || 0} ${selectedGoogleMonthLabel} events`)
      } else {
        const summary = data.summary || {}
        const pageText = summary.pages > 1 ? ` across ${summary.pages} Google pages` : ''
        setGoogleImportSummary(
          `${selectedGoogleMonthLabel}: synced ${summary.scanned || 0} events${pageText}. Recommended ${summary.recommended || 0}. Needs review ${summary.needs_review || 0}. Already imported ${summary.skipped_duplicates || 0}.`
        )
        showToast(`Synced ${summary.queued || data.count || 0} ${selectedGoogleMonthLabel} events for review`)
      }
      await loadGoogleIntegration()
      if (mode === 'quick') {
        await load()
        notifyScheduleChanged()
      }
    } finally {
      setGoogleLoading('')
    }
  }

  async function checkGoogleChanges() {
    setGoogleLoading('google-change-check')
    setGoogleImportSummary('')
    try {
      const res = await fetch('/api/integrations/google/changes/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ window: googleImportWindow, month: googleImportMonth }),
      })
      const data = await res.json()
      if (!res.ok) {
        if (googleNeedsReconnect(data.error)) setGoogleReconnectNeeded(true)
        showToast(data.error || 'Google change check failed', { variant: 'error' })
        return
      }
      setGoogleReconnectNeeded(false)
      const summary = data.summary || {}
      const pageText = summary.pages > 1 ? ` across ${summary.pages} Google pages` : ''
      setGoogleImportSummary(
        `${selectedGoogleMonthLabel}: checked ${summary.scanned || 0} Google events${pageText}. Found ${summary.pending_changes || 0} pending change${summary.pending_changes === 1 ? '' : 's'}.`
      )
      showToast(
        summary.pending_changes
          ? `Google Calendar changed. ${summary.pending_changes} update${summary.pending_changes === 1 ? '' : 's'} need review.`
          : 'Google Calendar is up to date'
      )
      await loadGoogleIntegration()
    } finally {
      setGoogleLoading('')
    }
  }

  async function resolveGoogleChange(id: number, action: 'apply' | 'apply_notify' | 'ignore') {
    const confirmed = await confirmAction(
      action === 'ignore'
        ? {
            title: 'Ignore this change?',
            body: 'The Google Calendar change will be dismissed and your event stays as it is.',
            confirmLabel: 'Ignore Change',
            tone: 'primary',
          }
        : action === 'apply_notify'
          ? {
              title: 'Apply change and notify staff?',
              body: 'Your event will be updated to match Google Calendar.',
              detail: 'Assigned staff get an email about the change.',
              confirmLabel: 'Apply & Notify',
              tone: 'primary',
            }
          : {
              title: 'Apply this change?',
              body: 'Your event will be updated to match Google Calendar.',
              detail: 'Staff are not notified. You can notify them later from Schedule.',
              confirmLabel: 'Apply Change',
              tone: 'primary',
            }
    )
    if (!confirmed) return
    setGoogleLoading(`google-change-${id}`)
    try {
      const res = await fetch(`/api/integrations/google/changes/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Could not resolve Google change', { variant: 'error' })
        return
      }
      showToast(action === 'ignore'
        ? 'Google change ignored'
        : data.notified_count
          ? `Google change applied. ${data.notified_count} staff notified.`
          : 'Google change applied')
      await Promise.all([load(), loadGoogleIntegration()])
      notifyScheduleChanged()
    } finally {
      setGoogleLoading('')
    }
  }

  async function clearGoogleReviewQueue() {
    const confirmed = await confirmAction({
      title: 'Clear the review queue?',
      body: 'All pending Google review items will be removed.',
      detail: 'Events already imported into Rock & Roll Schedule stay untouched.',
      confirmLabel: 'Clear Queue',
    })
    if (!confirmed) return
    setGoogleLoading('clear-google-queue')
    try {
      const res = await fetch('/api/integrations/google/imported', { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Could not clear Google review queue', { variant: 'error' })
        return
      }
      showToast(`Cleared ${data.deleted || 0} queued Google event${data.deleted === 1 ? '' : 's'}`)
      setGoogleImportSummary('')
      await loadGoogleIntegration()
    } finally {
      setGoogleLoading('')
    }
  }

  async function reviewImportedEvent(id: number, action: 'import' | 'ignore') {
    setGoogleLoading(String(id))
    try {
      const res = await fetch(`/api/integrations/google/imported/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Could not update imported event', { variant: 'error' })
        return
      }
      showToast(action === 'import' ? 'Event imported' : 'Event ignored')
      await Promise.all([load(), loadGoogleIntegration()])
      if (action === 'import') notifyScheduleChanged()
    } finally {
      setGoogleLoading('')
    }
  }

  function connectGoogle() {
    const returnTo = `${window.location.pathname}?month=${encodeURIComponent(googleImportMonth)}`
    window.location.href = `/api/integrations/google/connect?returnTo=${encodeURIComponent(returnTo)}`
  }

  function formatGoogleDate(value: string | null) {
    if (!value) return 'No date'
    return new Date(value).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  function formatGoogleTime(value: string | null, allDay: boolean) {
    if (!value) return ''
    if (allDay) return 'All day'
    return new Date(value).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    })
  }

  function formatGoogleTimestamp(value?: string | null, empty = 'Not yet') {
    if (!value) return empty
    return new Date(value).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  }

  function googleCheckAgeHours(value?: string | null) {
    if (!value) return null
    const checkedAt = new Date(value).getTime()
    if (Number.isNaN(checkedAt)) return null
    return (Date.now() - checkedAt) / (1000 * 60 * 60)
  }

  function scrollToGoogleChanges() {
    document.getElementById('google-changes-review')?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    })
  }

  function classificationLabel(item: ImportedGoogleEvent) {
    if (item.import_status === 'ignored') return 'Ignored'
    switch (item.classification) {
      case 'likely_venue_event': return 'Likely venue event'
      case 'personal_task': return 'Personal/task'
      case 'hold_tba': return 'Hold/TBA'
      case 'canceled': return 'Canceled'
      case 'already_imported': return 'Already Imported'
      default: return 'Needs Review'
    }
  }

  function googleChangeLabel(change: GoogleEventChange) {
    switch (change.change_type) {
      case 'cancelled': return 'Canceled on Google'
      case 'time_changed': return 'Time changed'
      case 'title_changed': return 'Title changed'
      case 'details_changed': return 'Details changed'
      default: return 'Google changed'
    }
  }

  function googleChangeWhen(change: GoogleEventChange) {
    const date = change.google_snapshot.event_date || change.event_date
    const time = change.google_snapshot.event_time || change.event_time
    if (!date) return 'No date'
    return `${fmtDate(date)}${time ? ` at ${fmtTime(time)}` : ''}`
  }

  const selectedMonthGoogleEvents = importedGoogleEvents.filter(item => item.start_at?.slice(0, 7) === googleImportMonth)
  const filteredGoogleEvents = selectedMonthGoogleEvents.filter(item => {
    if (googleReviewFilter === 'all') return true
    if (googleReviewFilter === 'ignored') return item.import_status === 'ignored'
    if (googleReviewFilter === 'recommended') {
      return item.import_status !== 'ignored' && item.classification === 'likely_venue_event'
    }
    return item.import_status !== 'ignored' && (
      item.classification === 'personal_task' ||
      item.classification === 'hold_tba' ||
      item.classification === 'canceled'
    )
  })
  const hasQueuedGoogleReviewItems = selectedMonthGoogleEvents.some(item => item.import_status !== 'imported')
  const pendingGoogleChanges = googleEventChanges.filter(change => change.status === 'pending')
  const googleReviewQueueCount = selectedMonthGoogleEvents.filter(item => item.import_status !== 'imported' && item.import_status !== 'ignored').length
  const googleSetupComplete = Boolean(googleStatus?.connected && googleStatus.connection?.selected_calendar_id && googleStatus.connection?.import_mode)
  const googleNeedsOnboarding = Boolean(googleStatus?.connected && !googleSetupComplete)
  const onboardingNeedsCalendar = Boolean(googleNeedsOnboarding && !googleStatus?.connection?.selected_calendar_id)
  const onboardingNeedsMode = Boolean(googleNeedsOnboarding && !googleStatus?.connection?.import_mode)
  const onboardingCanFinish = (!onboardingNeedsCalendar || Boolean(selectedGoogleCalendar)) && (!onboardingNeedsMode || Boolean(onboardingImportMode))
  const pendingImportReviewCount = selectedMonthGoogleEvents.filter(item => item.import_status !== 'imported' && item.import_status !== 'ignored').length
  const googleChangeSummary = pendingGoogleChanges.reduce((summary, change) => {
    summary.total += 1
    if (change.change_type === 'cancelled') summary.cancelled += 1
    if (change.change_type === 'time_changed') summary.time_changed += 1
    if (change.change_type === 'title_changed' || change.change_type === 'details_changed') summary.details_changed += 1
    return summary
  }, { total: 0, cancelled: 0, time_changed: 0, details_changed: 0 })
  const googleCalendarChangesNeeded = googleChangeSummary.total > 0
  const recentGoogleActivity = [
    googleImportSummary || null,
    googleStatus?.connection?.last_change_checked_at
      ? `Checked Google Calendar ${formatGoogleTimestamp(googleStatus.connection.last_change_checked_at)}`
      : null,
    !googleCalendarChangesNeeded && googleSetupComplete ? 'Previous changes reviewed' : null,
  ].filter(Boolean)

  useEffect(() => {
    if (tab !== 'google' || !googleNeedsOnboarding || googleLoading) return
    if (googleCalendars.length === 0 && !calendarLoadAttempted) {
      loadCalendars()
    }
    // Auto-load choices only once during Google onboarding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, googleNeedsOnboarding, googleCalendars.length, googleLoading, calendarLoadAttempted])

  useEffect(() => {
    if (!googleNeedsOnboarding || googleLoading || googleStatus?.connection?.selected_calendar_id) return
    if (googleCalendars.length !== 1) return
    saveGoogleCalendarSelection(googleCalendars[0])
    // Auto-select only when Google exposes exactly one calendar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [googleNeedsOnboarding, googleLoading, googleStatus?.connection?.selected_calendar_id, googleCalendars])

  useEffect(() => {
    const savedMode = googleStatus?.connection?.import_mode
    if (savedMode === 'quick' || savedMode === 'review') setOnboardingImportMode(savedMode)
  }, [googleStatus?.connection?.import_mode])

  useEffect(() => {
    if (tab !== 'google' || !googleSetupComplete || googleCalendarChangesNeeded || googleLoading) return
    const checkedAt = googleStatus?.connection?.last_change_checked_at
    const age = googleCheckAgeHours(checkedAt)
    if (age !== null && age <= 6) return
    const key = `${googleImportMonth}:${checkedAt || 'never'}`
    if (autoCheckKey === key) return
    setAutoCheckKey(key)
    checkGoogleChanges()
    // Keep the page-open check bounded to visible month/status changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, googleSetupComplete, googleCalendarChangesNeeded, googleLoading, googleStatus?.connection?.last_change_checked_at, googleImportMonth, autoCheckKey])

  async function saveEventForm() {
    if (!form.name || !form.date) return
    const payload = { ...form, linked_artist_names: artistNamesValue(detectedArtists) }
    setForm(payload)
    setLoading(true)
    let nextEditing = editing
    try {
      if (editing !== null) {
        await fetch(`/api/events/${editing}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
        showToast('Event updated')
      } else {
        const res = await fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...payload,
            ...(reuseSource && copyStaffFromReuse ? { copy_staff_from_event_id: reuseSource.id } : {}),
          }),
        })
        const created = await res.json()
        nextEditing = created.id
        showToast(
          created.copied_assignments
            ? `Event created. Copied ${created.copied_assignments} staff assignment${created.copied_assignments === 1 ? '' : 's'}.`
            : 'Event created'
        )
      }
      setEditing(nextEditing)
      setCreateOpen(false)
      setReuseSource(null)
      setCopyStaffFromReuse(false)
      await load()
      notifyScheduleChanged()
    } finally {
      setLoading(false)
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    await saveEventForm()
  }

  async function del(id: number) {
    const confirmed = await confirmAction({
      title: 'Delete this event?',
      body: 'The event and its staff assignments will be removed.',
      detail: 'This cannot be undone. Staff are not notified automatically.',
      confirmLabel: 'Delete Event',
    })
    if (!confirmed) return
    await fetch(`/api/events/${id}`, { method: 'DELETE' })
    await load()
    notifyScheduleChanged()
    showToast('Event deleted')
  }

  function formFromEvent(ev: Event, options: { clearDate?: boolean } = {}) {
    return {
      name: ev.name,
      date: options.clearDate ? '' : ev.date.split('T')[0],
      time: ev.time || '',
      notes: ev.notes || '',
      promoter_email: ev.promoter_email || '',
      band_contact_email: ev.band_contact_email || '',
      event_schedule: ev.event_schedule || '',
      public_event_description: ev.public_event_description || '',
      ticket_url: ev.ticket_url || '',
      ticket_price_note: ev.ticket_price_note || '',
      hospitality_notes: ev.hospitality_notes || '',
      venue_rules: ev.venue_rules || '',
      venue_address: ev.venue_address || '',
      maps_url: ev.maps_url || '',
      parking_instructions: ev.parking_instructions || '',
      load_in_notes: ev.load_in_notes || '',
      green_room_notes: ev.green_room_notes || '',
      venue_contact_name: ev.venue_contact_name || '',
      venue_contact_phone: ev.venue_contact_phone || '',
      venue_contact_email: ev.venue_contact_email || '',
      accessibility_notes: ev.accessibility_notes || '',
      staffing_roles: ev.staffing_roles !== null && ev.staffing_roles !== undefined
        ? ev.staffing_roles
        : venueDefaultRoles,
      bar_notes: ev.bar_notes || '',
      door_notes: ev.door_notes || '',
      assistant_prep_notes: ev.assistant_prep_notes || '',
      engineer_notes: ev.engineer_notes || '',
      estimated_setup: ev.estimated_setup || '',
      prep_confidence: ev.prep_confidence || 'medium',
      linked_artist_names: ev.linked_artists?.map(artist => artist.name).join(', ') || '',
    }
  }

  function syncDetectedArtistsFromForm(nextForm: EventForm) {
    setDetectedArtists(detectedArtistsForEventName(nextForm.name, namesFromLinkedArtists(nextForm.linked_artist_names)))
  }

  function changeEventName(name: string) {
    setForm(current => ({ ...current, name }))
    if (createOpen && editing === null) {
      const currentConfirmed = detectedArtists.filter(artist => artist.confirmed).map(artist => artist.name)
      setDetectedArtists(detectedArtistsForEventName(name, currentConfirmed))
    }
  }

  function setDetectedArtistName(id: string, name: string) {
    setDetectedArtists(current => current.map(artist => artist.id === id ? { ...artist, name } : artist))
  }

  function confirmDetectedArtist(id: string) {
    setDetectedArtists(current => {
      const next = current.map(artist => artist.id === id ? { ...artist, confirmed: true, editing: false } : artist)
      setForm(formCurrent => ({ ...formCurrent, linked_artist_names: artistNamesValue(next) }))
      return next
    })
  }

  function editDetectedArtist(id: string) {
    setDetectedArtists(current => current.map(artist => artist.id === id ? { ...artist, editing: true } : artist))
  }

  function removeDetectedArtist(id: string) {
    setDetectedArtists(current => {
      const next = current.filter(artist => artist.id !== id)
      setForm(formCurrent => ({ ...formCurrent, linked_artist_names: artistNamesValue(next) }))
      return next
    })
  }

  function redetectArtistsFromTitle() {
    const confirmedNames = detectedArtists.filter(artist => artist.confirmed).map(artist => artist.name)
    setDetectedArtists(detectedArtistsForEventName(form.name, confirmedNames))
  }

  function hasBriefInfo(ev: Event) {
    return Boolean(ev.promoter_email || ev.band_contact_email || ev.event_schedule)
  }


  function openStaffingSetup(ev: Event) {
    setStaffingSetupEvent(ev)
    setStaffingSetupRoles(rolesForEvent(ev))
  }

  function toggleStaffingSetupRole(role: string) {
    setStaffingSetupRoles(current =>
      current.includes(role)
        ? current.filter(item => item !== role)
        : [...current, role]
    )
  }

  async function saveStaffingSetup() {
    if (!staffingSetupEvent) return
    setStaffingSetupSaving(true)
    try {
      const res = await fetch(`/api/events/${staffingSetupEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffing_roles: staffingSetupRoles }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not save staffing setup', { variant: 'error' })
        return
      }
      await load()
      notifyScheduleChanged()
      setStaffingSetupEvent(null)
      setStaffingSetupRoles([])
      showToast('Staffing setup saved')
    } finally {
      setStaffingSetupSaving(false)
    }
  }

  function startEdit(ev: Event) {
    setEditing(ev.id)
    setTab('single')
    setCreateOpen(false)
    setWorkspaceTab('details')
    setReuseSource(null)
    setCopyStaffFromReuse(false)
    const nextForm = formFromEvent(ev)
    setForm(nextForm)
    syncDetectedArtistsFromForm(nextForm)
  }

  function reuseSetup(ev: Event) {
    setEditing(null)
    setTab('single')
    setCreateOpen(true)
    setWorkspaceTab('details')
    setReuseSource({ id: ev.id, name: ev.name })
    setCopyStaffFromReuse(true)
    const nextForm = {
      ...formFromEvent(ev, { clearDate: true }),
      name: ev.name,
    }
    setForm(nextForm)
    syncDetectedArtistsFromForm(nextForm)
    showToast('Setup copied. Pick the new date and create the event.', { variant: 'info' })
  }

  async function generateAssistantPrep() {
    if (editing === null) {
      showToast('Save the event first, then generate prep notes.', { variant: 'warning' })
      return
    }
    setAssistantPrepLoading(true)
    try {
      const res = await fetch(`/api/events/${editing}/assistant-prep`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Could not generate prep notes', { variant: 'error' })
        return
      }
      const updated = data.event as Event
      const nextArtistNames = (data.matched_artists?.length ? data.matched_artists : data.suggested_artists || [])
        .map((item: { name?: string } | string) => typeof item === 'string' ? item : item.name)
        .filter(Boolean)
        .join(', ')
      setForm(current => ({
        ...current,
        assistant_prep_notes: updated.assistant_prep_notes || '',
        estimated_setup: updated.estimated_setup || current.estimated_setup,
        prep_confidence: updated.prep_confidence || current.prep_confidence,
        linked_artist_names: nextArtistNames,
      }))
      setDetectedArtists(detectedArtistsForEventName(updated.name, namesFromLinkedArtists(nextArtistNames)))
      await load()
      showToast('Assistant prep notes drafted. Review and save when ready.', { variant: 'info' })
    } finally {
      setAssistantPrepLoading(false)
    }
  }

  async function sendBrief(id: number) {
    const event = events.find(ev => ev.id === id)
    if (event && !event.promoter_email) {
      startEdit(event)
      showToast('Add a brief recipient email before sending the brief', { variant: 'warning' })
      return
    }
    setBriefing(current => ({ ...current, [id]: true }))
    try {
      const res = await fetch(`/api/events/${id}/brief`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok || data.email_status !== 'sent') {
        showToast(data.error || 'Brief email failed', { variant: 'error' })
        return
      }
      showToast(`Event brief sent to ${data.to}`)
      await load()
    } finally {
      setBriefing(current => ({ ...current, [id]: false }))
    }
  }

  async function getBriefLink(id: number) {
    const res = await fetch(`/api/events/${id}/brief-link`, { method: 'POST' })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Could not create brief link')
    return data.url as string
  }

  async function copyBriefLink(id: number) {
    setLinking(current => ({ ...current, [id]: true }))
    try {
      const url = await getBriefLink(id)
      await navigator.clipboard.writeText(url)
      showToast('Event Brief link copied')
      await load()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Copy failed', { variant: 'error' })
    } finally {
      setLinking(current => ({ ...current, [id]: false }))
    }
  }

  async function openBriefLink(id: number) {
    setLinking(current => ({ ...current, [id]: true }))
    try {
      const url = await getBriefLink(id)
      window.open(url, '_blank', 'noopener,noreferrer')
      await load()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not open brief', { variant: 'error' })
    } finally {
      setLinking(current => ({ ...current, [id]: false }))
    }
  }

  function notificationChip(assignment: Assignment) {
    if (assignment.notification_status === 'failed' && !assignment.notification_sent) {
      return { tone: 'failed' as const, label: 'Email failed' }
    }
    if (assignment.notification_sent) {
      const when = assignment.notification_sent_at
        ? ` ${new Date(assignment.notification_sent_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
        : ''
      return { tone: 'sent' as const, label: `Notified${when}` }
    }
    return { tone: 'pending' as const, label: 'Not notified yet' }
  }

  async function resendAssignmentEmail(assignment: Assignment) {
    setNotifyingAssignmentId(assignment.id)
    try {
      const res = await fetch('/api/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_id: assignment.event_id,
          staff_id: assignment.staff_id,
          role: assignment.role,
          sub_role: assignment.sub_role || undefined,
          notify: true,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not send the email', { variant: 'error' })
        return
      }
      if (data.email_status === 'sent') showToast(`${assignment.staff_name || 'Staff'} notified.`)
      else if (data.email_status === 'failed') showToast(`Email to ${assignment.staff_name || 'staff'} failed again. Check their email address.`, { variant: 'error' })
      else showToast('Email notifications are off for this venue.', { variant: 'warning' })
      await load()
    } finally {
      setNotifyingAssignmentId(null)
    }
  }

  function staffThisEvent(id: number) {
    const event = events.find(item => item.id === id)
    if (!event) {
      showToast('Could not open staffing for that event', { variant: 'error' })
      return
    }
    openEventWorkspace(event, 'staffing')
  }

  function openSoundAssignModal(eventId: number) {
    setActiveWorkspaceModal(null)
    setSoundAssignEventId(eventId)
  }

  function openRoleAssignFlow(eventId: number, role: string) {
    if (role === 'bar_staff' || role === 'door_staff') {
      setRoleAssignTarget({ role, eventId })
    }
  }

  function openFocusRoleStaffing(ev: Event, role: string, assigned: boolean) {
    if (role === 'sound_engineer') {
      openSoundAssignModal(ev.id)
      return
    }
    if (assigned) return
    setFocusStaffingEventId(ev.id)
    setFocusStaffingRole(role)
    openEventWorkspace(ev, 'staffing')
  }

  function openFocusStaffingModal(ev: Event) {
    setFocusStaffingEventId(ev.id)
    setFocusStaffingRole(openRolesForEvent(ev).find(role => role !== 'sound_engineer') || null)
    openEventWorkspace(ev, 'staffing')
  }

  function dismissPersonalBanner() {
    setPersonalBannerDismissed(true)
    try {
      localStorage.setItem(`rrs:${venueStorageKey}:personal-calendar-banner-dismissed`, '1')
    } catch {
      // The banner can still dismiss for this session if localStorage is unavailable.
    }
  }

  async function markAsNotShow(ev: Event) {
    const res = await fetch(`/api/events/${ev.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hidden_from_staffing: true }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not hide this entry', { variant: 'error' })
      return
    }
    setEvents(current => current.map(event =>
      event.id === ev.id ? { ...event, hidden_from_staffing: true } : event
    ))
    if (editing === ev.id) closeWorkspace()
    showToast('Hidden from staffing. You can restore it in Settings.', { variant: 'info' })
  }

  async function bulkImport() {
    const lines = bulkText.split('\n').filter(l => l.trim())
    if (!lines.length) return
    const year = new Date().getFullYear()
    const parsed = lines.map(l => parseBulkLine(l, year)).filter(Boolean)
    if (!parsed.length) {
      showToast('No valid lines. Format: Apr 3 - Event Name - 8pm', { variant: 'warning' })
      return
    }
    setBulkLoading(true)
    try {
      await Promise.all(parsed.map(ev =>
        fetch('/api/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(ev),
        })
      ))
      setBulkText('')
      setBulkOpen(false)
      await load()
      notifyScheduleChanged()
      showToast(`${parsed.length} events imported`)
    } finally {
      setBulkLoading(false)
    }
  }

  function openCreate() {
    setEditing(null)
    setCreateOpen(true)
    setTab('single')
    setWorkspaceTab('details')
    const nextForm = { ...EMPTY, staffing_roles: venueDefaultRoles }
    setForm(nextForm)
    syncDetectedArtistsFromForm(nextForm)
    setReuseSource(null)
    setCopyStaffFromReuse(false)
  }

  const closeWorkspace = useCallback(() => {
    setEditing(null)
    setCreateOpen(false)
    setActiveWorkspaceModal(null)
    setForm({ ...EMPTY, staffing_roles: venueDefaultRoles })
    setDetectedArtists([])
    setReuseSource(null)
    setCopyStaffFromReuse(false)
    setEventNotes([])
    setEventUpdates([])
    setNoteDraft('')
    setUpdateDraft({
      category: 'venue_ops',
      message: '',
      target_scope: 'all_staff',
      target_roles: [],
      notify: false,
    })
  }, [venueDefaultRoles])

  async function addWorkspaceNote() {
    if (editing === null || !noteDraft.trim()) return
    const res = await fetch(`/api/events/${editing}/workspace/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: noteDraft, visibility: 'internal' }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not add note', { variant: 'error' })
      return
    }
    setNoteDraft('')
    await loadWorkspace(editing)
    showToast('Manager note added')
  }

  async function addWorkspaceUpdate() {
    if (editing === null || !updateDraft.message.trim()) return
    const res = await fetch(`/api/events/${editing}/workspace/updates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updateDraft),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not post update', { variant: 'error' })
      return
    }
    setUpdateDraft(current => ({ ...current, message: '', notify: false }))
    await loadWorkspace(editing)
    showToast(data.notified_count ? `Announcement published. ${data.notified_count} staff notified.` : 'Announcement published')
  }

  function setAnnouncementTarget(target: string) {
    setUpdateDraft(current => target === 'all_staff'
      ? { ...current, target_scope: 'all_staff', target_roles: [] }
      : { ...current, target_scope: 'roles', target_roles: [target] }
    )
  }

  function updateTargetLabel(update: EventUpdate) {
    if (update.target_scope === 'all_staff') return 'All assigned staff'
    return update.target_roles
      .map(role => STAFFING_ROLE_OPTIONS.find(item => item.value === role)?.label || role)
      .join(', ')
  }

  function updateDeliveryLabel(update: EventUpdate) {
    if (!update.notify) return 'In-app only'
    return update.notified_at ? 'Email sent' : 'Email requested'
  }

  function formatWorkspaceDate(value: string) {
    return new Date(value).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  }

  const selectedEvent = editing !== null ? events.find(ev => ev.id === editing) || null : null
  const selectedEventId = selectedEvent?.id
  const createWorkspaceOpen = createOpen

  useEffect(() => {
    if (selectedEventId) {
      loadWorkspace(selectedEventId)
    }
  }, [selectedEventId, loadWorkspace])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (activeWorkspaceModal) {
        setActiveWorkspaceModal(null)
        return
      }
      if (selectedEvent && !createOpen) closeWorkspace()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeWorkspaceModal, selectedEvent, createOpen, closeWorkspace])

  const eventSearch = search.trim().toLowerCase()
  const visibleEvents = [...events]
    .filter(ev => {
      if (eventMonthValue(ev.date) !== googleImportMonth) return false
      if (ev.hidden_from_staffing) return false
      if (!eventSearch) return true
      return [
        ev.name,
        ev.notes,
        ev.promoter_email,
        ev.band_contact_email,
        ev.bar_notes,
        ev.door_notes,
        ev.assistant_prep_notes,
        ev.engineer_notes,
        ...(ev.linked_artists?.map(artist => artist.name) || []),
      ].filter(Boolean).join(' ').toLowerCase().includes(eventSearch)
    })
    .filter(ev => {
      if (eventListFilter === 'all') return true
      if (eventListFilter === 'needs_staffing') {
        const roles = rolesForEvent(ev)
        return roles.length > 0 && roles.some(role => !assignmentForRole(ev.id, role))
      }
      return true
    })
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))
  const monthEvents = events.filter(ev => eventMonthValue(ev.date) === googleImportMonth && !ev.hidden_from_staffing)
  const monthEventCount = monthEvents.length
  const activeEventCount = events.filter(event => !event.hidden_from_staffing).length
  const todayDate = new Date()
  const todayValue = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`
  const tonightEvents = events.filter(ev =>
    ev.date.split('T')[0] === todayValue
    && isStaffableEvent(ev)
    && !isLikelyPersonalCalendarEntry(ev)
  )
  const tonightEvent = tonightEvents[0] || null
  const tonightOpenRoles = tonightEvent
    ? rolesForEvent(tonightEvent).filter(role => !assignmentForRole(tonightEvent.id, role))
    : []

  const showManualEmptyState = tab === 'single'
    && dataLoaded
    && !createWorkspaceOpen
    && !eventSearch
    && activeEventCount === 0
    && eventSource !== 'google_calendar'
  const focusEvents = monthEvents
    .filter(ev => {
      const roles = rolesForEvent(ev)
      return !isLikelyPersonalCalendarEntry(ev) && roles.length > 0 && roles.some(role => !assignmentForRole(ev.id, role))
    })
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))
  const focusEvent = focusEvents[Math.min(focusIndex, Math.max(focusEvents.length - 1, 0))] || null
  const needsStaffingCount = monthEvents.filter(ev => {
    const roles = rolesForEvent(ev)
    return roles.length > 0 && roles.some(role => !assignmentForRole(ev.id, role))
  }).length

  function briefStatus(ev: Event) {
    if (ev.promoter_email || ev.band_contact_email || ev.event_schedule || ev.brief_token) return 'Brief ready'
    return 'Brief draft'
  }

  function staffingStatus(ev: Event) {
    const roles = rolesForEvent(ev)
    if (!roles.length) return 'No staffing needs'
    return `${roles.length} role${roles.length === 1 ? '' : 's'} needed`
  }

  function assignedRoleCount(ev: Event) {
    return rolesForEvent(ev).filter(role => assignmentForRole(ev.id, role)).length
  }

  function openRolesForEvent(ev: Event) {
    return orderedRoles(rolesForEvent(ev)).filter(role => !assignmentForRole(ev.id, role))
  }

  function eventNeedsReview(ev: Event) {
    return ev.google_sync_status === 'google_cancelled'
  }

  function listSignalClass(ev: Event) {
    if (isLikelyPersonalCalendarEntry(ev)) return styles.cueDim
    const roles = rolesForEvent(ev)
    const assigned = assignedRoleCount(ev)
    if (!roles.length || assigned >= roles.length) return styles.cueOk
    if (assigned > 0) return styles.cueWarn
    return styles.cueSignal
  }

  function isLikelyPersonalCalendarEntry(ev: Event) {
    const imported = importedGoogleEvents.find(item => item.rrs_event_id === ev.id)
    return isLikelyPersonalCalendarEvent(ev, imported?.classification ?? null)
  }

  function eventListMeta(ev: Event) {
    return `${fmtDate(ev.date)}${ev.time ? ` at ${fmtTime(ev.time)}` : ''}`
  }

  function openEventWorkspace(ev: Event, modal?: WorkspaceTab) {
    startEdit(ev)
    if (modal === 'staffing') {
      setAssignmentDraft(Object.fromEntries(
        activeStaffingRoles.map(role => [
          role.value,
          String(assignmentForRole(ev.id, role.value)?.staff_id || ''),
        ])
      ))
    }
    setActiveWorkspaceModal(modal || null)
  }

  function openWorkspaceTile(tab: WorkspaceTab) {
    setWorkspaceTab(tab)
    setActiveWorkspaceModal(tab)
    if (selectedEvent && tab === 'staffing') {
      setAssignmentDraft(Object.fromEntries(
        activeStaffingRoles.map(role => [
          role.value,
          String(assignmentForRole(selectedEvent.id, role.value)?.staff_id || ''),
        ])
      ))
    }
  }

  function closeWorkspaceModal() {
    setActiveWorkspaceModal(null)
    setFocusStaffingEventId(null)
    setFocusStaffingRole(null)
  }

  function advanceFocusShow() {
    if (!focusEvents.length) return
    setFocusIndex(current => Math.min(current + 1, Math.max(focusEvents.length - 1, 0)))
  }

  function showNeedsStaffingList() {
    setEventListFilter('needs_staffing')
    setSearch('')
    setFocusIndex(0)
  }

  function eventFullyStaffedAfterDraft(ev: Event, roles: string[]) {
    return roles.length > 0 && roles.every(role => {
      if (role === 'sound_engineer') return Boolean(assignmentForRole(ev.id, role))
      return Number(assignmentDraft[role] || 0) > 0
    })
  }

  function focusProgressLabel() {
    if (!focusEvents.length) return 'All covered'
    const current = Math.min(focusIndex + 1, focusEvents.length)
    return `${current} of ${focusEvents.length}`
  }

  function tileStateDone(ev: Event, tab: WorkspaceTab) {
    if (tab === 'staffing') return rolesForEvent(ev).length === 0 || assignedRoleCount(ev) >= rolesForEvent(ev).length
    if (tab === 'details') return Boolean(ev.name && ev.date && ev.time)
    if (tab === 'artist') return briefStatus(ev) !== 'Brief draft'
    return Boolean(ev.bar_notes || ev.door_notes || ev.assistant_prep_notes || ev.engineer_notes || ev.linked_artists?.length)
  }

  function workspaceModalLabel(tab: WorkspaceTab | null) {
    if (tab === 'staffing') return "Who's working"
    if (tab === 'details') return 'Show details'
    if (tab === 'artist') return 'Artist brief'
    if (tab === 'operations') return 'Ops notes'
    return 'Event workspace'
  }

  function workspaceTileSubtitle(ev: Event, tab: WorkspaceTab, done: boolean) {
    if (tab === 'staffing') {
      const openCount = openRolesForEvent(ev).length
      if (openCount === 0) return 'All roles covered'
      return `${openCount} role${openCount === 1 ? '' : 's'} still need someone`
    }
    if (tab === 'details') return done ? 'Looks good' : 'Needs show basics'
    if (tab === 'artist') return done ? 'Brief ready' : 'Needs brief info'
    return done ? 'Engineer prepped' : 'Needs ops notes'
  }

  function workspaceTileIcon(tab: WorkspaceTab, done: boolean) {
    if (done) return '✓'
    if (tab === 'staffing') return '👥'
    if (tab === 'artist') return '📄'
    if (tab === 'operations') return '✦'
    return '•'
  }

  async function saveFocusedEventDetails() {
    if (!selectedEvent) return
    await saveEventForm()
    if (noteDraft.trim()) await addWorkspaceNote()
    closeWorkspaceModal()
  }

  async function saveFocusedStaffing() {
    if (!selectedEvent) return
    setLoading(true)
    const manualAssignments: Array<{ staffId: number; role: string; eventId: number }> = []
    const eventId = selectedEvent.id
    const standingNames = standingStaffNamesForEvent(eventId)
    try {
      const roles = orderedRoles(form.staffing_roles)
      const eventRes = await fetch(`/api/events/${selectedEvent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffing_roles: roles }),
      })
      const eventData = await eventRes.json().catch(() => ({}))
      if (!eventRes.ok) {
        showToast(eventData.error || 'Could not save roles', { variant: 'error' })
        return
      }

      for (const role of activeStaffingRoles.map(item => item.value)) {
        const existing = assignmentForRole(selectedEvent.id, role)
        const nextStaffId = Number(assignmentDraft[role] || 0)
        if (!roles.includes(role)) {
          if (existing) {
            const res = await fetch(`/api/assignments/${existing.id}`, { method: 'DELETE' })
            if (!res.ok) throw new Error('Could not remove assignment')
          }
          continue
        }
        if (role === 'sound_engineer') continue
        if (nextStaffId > 0 && existing?.staff_id !== nextStaffId) {
          const res = await fetch('/api/assignments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ event_id: selectedEvent.id, staff_id: nextStaffId, role }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(data.error || 'Could not save assignment')
          if (role === 'bar_staff' || role === 'door_staff' || role === 'security') {
            manualAssignments.push({ staffId: nextStaffId, role, eventId })
          }
        }
        if (!nextStaffId && existing) {
          const res = await fetch(`/api/assignments/${existing.id}`, { method: 'DELETE' })
          if (!res.ok) throw new Error('Could not remove assignment')
        }
      }
      await load()
      notifyScheduleChanged()
      if (manualAssignments.length) {
        queueManualAssignments(manualAssignments)
        setNotificationStandingNames(standingNames)
        closeWorkspaceModal()
        closeWorkspace()
        setNotificationOpen(true)
        return
      }
      showToast('Night saved.')
      closeWorkspace()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not save staffing', { variant: 'error' })
    } finally {
      setLoading(false)
    }
  }

  async function saveFocusedForm() {
    await saveEventForm()
    closeWorkspaceModal()
  }

  function standingSkipForRole(ev: Event, role: string) {
    return ev.standing_assignment_skips?.find(skip => skip.role === role) || null
  }

  function eventAttentionLabel(ev: Event) {
    const roles = rolesForEvent(ev)
    if (ev.google_sync_status === 'google_cancelled') return 'Calendar issue'
    if (roles.length && assignedRoleCount(ev) < roles.length) return 'Needs staffing'
    if (briefStatus(ev) === 'Brief draft') return 'Brief draft'
    return 'Ready'
  }

  const likelyPersonalEvents = visibleEvents.filter(isLikelyPersonalCalendarEntry)
  const showPersonalBanner = likelyPersonalEvents.length > 0 && !personalBannerDismissed

  return (
    <>
      <Nav />
      <main className={styles.main}>
        <div className={styles.eventsHeader}>
          <div className={styles.managerHero}>
            <span className={styles.managerKicker}>Venue command center</span>
            <h1>Event Operations</h1>
            <p className={styles.managerVenue}>Rock &amp; Roll Schedule · {selectedGoogleMonthLabel}</p>
          </div>
          <div className={styles.managerLead} aria-label="Monthly operations summary">
            <strong>{needsStaffingCount} shows still need someone this month.</strong>
            <div className={styles.managerSummary}>
              <button type="button" className={eventListFilter === 'needs_staffing' ? styles.summaryLinkActive : ''} onClick={() => setEventListFilter('needs_staffing')}>
                {needsStaffingCount} need staffing
              </button>
              <span>·</span>
              <button type="button" className={eventListFilter === 'all' ? styles.summaryLinkActive : ''} onClick={() => setEventListFilter('all')}>
                show all {monthEventCount}
              </button>
            </div>
            {pendingNotificationCount > 0 && (
              <button type="button" className={styles.pendingNotifyBadge} onClick={() => setNotificationOpen(true)}>
                {pendingNotificationCount} {pendingNotificationCount === 1 ? 'person' : 'people'} waiting to be notified → Send now
              </button>
            )}
          </div>
        </div>

        {(tab === 'single' || showManualEmptyState) && (
        <div className={styles.toolbar}>
          <button
            className={`btn ${tab === 'single' && createOpen ? 'btn-primary' : 'btn-ghost'}`}
            onClick={openCreate}
          >
            Add Event
          </button>
          <div className={styles.importMenu}>
            <button
              type="button"
              className={`btn ${bulkOpen ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setImportMenuOpen(open => !open)}
              aria-expanded={importMenuOpen}
            >
              Import ▾
            </button>
            {importMenuOpen && (
              <div className={styles.importMenuPanel}>
                <button
                  type="button"
                  onClick={() => { setBulkOpen(true); setImportMenuOpen(false) }}
                >
                  Bulk import CSV
                </button>
                <button
                  type="button"
                  onClick={() => { setTab('google'); setCreateOpen(false); setEditing(null); setImportMenuOpen(false) }}
                >
                  Sync Google Calendar
                </button>
                <button type="button" disabled>
                  Import .ics file
                </button>
              </div>
            )}
          </div>
          <input
            className={styles.searchInput}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search events, bands, notes..."
          />
        </div>
        )}

        {tab === 'single' && dataLoaded && !createWorkspaceOpen && (pendingGoogleChanges.length > 0 || googleReviewQueueCount > 0) && (
          <button
            type="button"
            className={styles.googleInboxChip}
            onClick={() => { setTab('google'); setCreateOpen(false); setEditing(null) }}
          >
            <span>Google Calendar</span>
            {[
              pendingGoogleChanges.length ? `${pendingGoogleChanges.length} change${pendingGoogleChanges.length === 1 ? '' : 's'} need review` : '',
              googleReviewQueueCount ? `${googleReviewQueueCount} imported event${googleReviewQueueCount === 1 ? '' : 's'} to review` : '',
            ].filter(Boolean).join(' · ')} →
          </button>
        )}

        {tab === 'single' && dataLoaded && tonightEvent && !createWorkspaceOpen && (
          <section className={styles.tonightHero} aria-label="Tonight's show">
            <div className={styles.tonightInfo}>
              <span className={styles.tonightEyebrow}>Tonight</span>
              <h2>{displayEventTitle(tonightEvent.name)}</h2>
              <p>
                {fmtDate(tonightEvent.date)}
                {tonightEvent.time ? ` · Doors ${fmtTime(tonightEvent.time)}` : ''}
                {tonightEvents.length > 1 ? ` · +${tonightEvents.length - 1} more show${tonightEvents.length > 2 ? 's' : ''} today` : ''}
              </p>
              <div className={styles.tonightRoles}>
                {tonightOpenRoles.length === 0 ? (
                  <span className={styles.tonightStaffed}>Fully staffed ✓</span>
                ) : (
                  tonightOpenRoles.map(role => (
                    <span key={role} className={styles.tonightOpenRole}>{roleShortLabel(role)} needed</span>
                  ))
                )}
              </div>
            </div>
            <div className={styles.tonightActions}>
              {tonightOpenRoles.length > 0 ? (
                <button type="button" className="btn btn-primary" onClick={() => staffThisEvent(tonightEvent.id)}>
                  Staff this show
                </button>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={() => openEventWorkspace(tonightEvent, 'details')}>
                  Open event
                </button>
              )}
            </div>
          </section>
        )}

        {!dataLoaded && tab === 'single' && (
          <div className="skeleton-stack" aria-hidden="true">
            {[0, 1, 2].map(i => (
              <div key={i} className="skeleton-card">
                <div className="skeleton skeleton-line skeleton-line-wide" />
                <div className="skeleton skeleton-line skeleton-line-mid" />
                <div className="skeleton skeleton-line skeleton-line-narrow" />
              </div>
            ))}
          </div>
        )}

        {showManualEmptyState && (
          <section className={styles.noShowsEmpty}>
            <h2>No shows yet.</h2>
            <p>Add your first event to get started.</p>
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              + Add event
            </button>
          </section>
        )}

        {notificationOpen && pendingNotificationCount > 0 && (
          <section className={styles.notificationScreen} aria-labelledby="night-notification-title">
            <div className={styles.notificationInner}>
              <span className={styles.notificationEyebrow}>NIGHT SAVED ✓</span>
              <h2 id="night-notification-title">Want to let everyone know?</h2>
              <p className={styles.notificationSubtitle}>These people were assigned tonight. One email each — not one per show.</p>

              <div className={styles.notificationPeople}>
                {notificationPeople.map(person => {
                  const style = avatarStyle(person.staffId)
                  const showCount = person.eventIds.length
                  return (
                    <article key={person.staffId} className={styles.notificationPerson}>
                      <span className={styles.notificationAvatar} style={style}>{person.staffName.charAt(0).toUpperCase()}</span>
                      <span className={styles.notificationPersonText}>
                        <strong>{person.staffName}</strong>
                        <em>{person.roleLabel} · {showCount} show{showCount === 1 ? '' : 's'} this month</em>
                      </span>
                      <b>{showCount} show{showCount === 1 ? '' : 's'}</b>
                    </article>
                  )
                })}
              </div>

              {notificationStandingNames.length > 0 && (
                <p className={styles.notificationNote}>
                  <span>{notificationStandingNames.join(notificationStandingNames.length === 2 ? ' and ' : ', ')}</span> already know — they have recurring shifts and were notified when those were set up.
                </p>
              )}

              <div className={styles.notificationActions}>
                <button type="button" className={styles.notificationSendButton} onClick={sendQueuedSchedules} disabled={notificationSending}>
                  {notificationSending ? 'Sending schedules...' : 'Send schedules →'}
                </button>
                <button type="button" className={styles.notificationKeepButton} onClick={keepAddingShowsFirst} disabled={notificationSending}>
                  Keep adding shows first
                </button>
                <button type="button" className={styles.notificationSkipButton} onClick={skipNotificationForNow} disabled={notificationSending}>
                  Skip — I&apos;ll notify them later
                </button>
              </div>
            </div>
          </section>
        )}

        {tab === 'google' && !createWorkspaceOpen && (
          <section className={styles.importPanel}>
            <div className={styles.formSection}>
              <h3>Google Calendar</h3>
              <p>Rock &amp; Roll Schedule quietly watches Google Calendar and surfaces only what needs attention.</p>
            </div>
                {!googleStatus?.connected && (
                  <div className={styles.googleConnectState}>
                    <div className={styles.googleMark} aria-hidden="true">
                      <span />
                      <span />
                      <span />
                      <span />
                    </div>
                    <h3>Connect your Google Calendar</h3>
                    <p>Import your events and holds automatically.</p>
                    <button
                      className="btn btn-primary"
                      disabled={!googleStatus?.configured}
                      onClick={connectGoogle}
                    >
                      Connect Google Calendar
                    </button>
                  </div>
                )}

                {googleStatus?.connected && googleSetupComplete && (
                  <>
                    <div className={styles.googleOpsGrid}>
                      <section className={styles.googleOpsCard}>
                        <div className={styles.googleOpsCardHeader}>
                          <h3>Google Calendar</h3>
                          <span className={`${styles.statusPill} ${googleCalendarChangesNeeded ? styles.statusPillWarning : styles.statusPillGood}`}>
                            {googleCalendarChangesNeeded ? 'Needs review' : 'Up to date'}
                          </span>
                        </div>
                        <div className={styles.googleStatusRow}>
                          <span className={styles.statusIcon} aria-hidden="true">✓</span>
                          <div>
                            <strong>Connected</strong>
                            <small>{googleStatus.connection?.selected_calendar_summary || 'Selected calendar'}</small>
                          </div>
                          <div>
                            <strong>Last synced</strong>
                            <small>{formatGoogleTimestamp(googleStatus.connection?.last_synced_at, 'not yet')}</small>
                          </div>
                          <div>
                            <strong>Calendar changes</strong>
                            <small>{googleCalendarChangesNeeded ? `${googleChangeSummary.total} waiting for review` : 'Up to date'}</small>
                          </div>
                        </div>
                      </section>

                      <section className={styles.googleOpsCard}>
                        <div className={styles.googleOpsCardHeader}>
                          <h3>Import Events</h3>
                        </div>
                        <p>{googleImportMode === 'quick' ? 'New Google events become Rock & Roll Schedule events.' : 'New Google events go to review before importing.'}</p>
                        <div className={styles.dailyImportControls}>
                          <label>
                            Month
                            <select value={googleImportMonth} onChange={e => selectWorkingMonth(e.target.value)}>
                              {googleImportMonths.map(option => (
                                <option key={option.value} value={option.value}>{option.label}</option>
                              ))}
                            </select>
                          </label>
                          <button
                            className="btn btn-primary"
                            onClick={() => syncGoogleEvents(googleImportMode === 'quick' ? 'quick' : 'review')}
                            disabled={googleLoading === 'sync'}
                          >
                            {googleLoading === 'sync' ? 'Syncing...' : 'Sync Month'}
                          </button>
                        </div>
                      </section>

                      {googleCalendarChangesNeeded && (
                        <section className={`${styles.googleOpsCard} ${styles.googleOpsCardWarning}`}>
                          <div className={styles.googleOpsCardHeader}>
                            <h3>Calendar Changes</h3>
                            <span className={`${styles.statusPill} ${styles.statusPillWarning}`}>
                              Needs review
                            </span>
                          </div>
                          <div className={styles.reviewNeededPanel}>
                            <strong>{selectedGoogleMonthLabel} has Google Calendar changes waiting for review.</strong>
                            <ul>
                              <li>{googleChangeSummary.cancelled} cancellation{googleChangeSummary.cancelled === 1 ? '' : 's'}</li>
                              <li>{googleChangeSummary.time_changed} schedule change{googleChangeSummary.time_changed === 1 ? '' : 's'}</li>
                              <li>{googleChangeSummary.details_changed} description/title update{googleChangeSummary.details_changed === 1 ? '' : 's'}</li>
                            </ul>
                            <button type="button" className="btn btn-primary" onClick={scrollToGoogleChanges}>
                              Review Updates
                            </button>
                          </div>
                        </section>
                      )}

                      <section className={styles.googleOpsCard}>
                        <div className={styles.googleOpsCardHeader}>
                          <h3>Recent Activity</h3>
                          <button
                            type="button"
                            className={styles.quietAction}
                            onClick={checkGoogleChanges}
                            disabled={googleLoading === 'google-change-check'}
                          >
                            {googleLoading === 'google-change-check' ? 'Checking...' : 'Check now'}
                          </button>
                        </div>
                        {recentGoogleActivity.length === 0 ? (
                          <p className={styles.empty}>No Google activity yet.</p>
                        ) : (
                          <ul className={styles.googleActivityList}>
                            {recentGoogleActivity.map((item, index) => (
                              <li key={`${item}-${index}`}>✓ {item}</li>
                            ))}
                          </ul>
                        )}
                      </section>
                    </div>

                    {googleImportSummary && <div className={styles.summaryBox}>{googleImportSummary}</div>}

                    {googleReconnectNeeded && (
                      <div className={styles.upgradePrompt}>
                        <strong>Google Calendar needs attention.</strong>
                        <span>Your Google authorization expired or was revoked. Reconnect Google from Settings, then sync again.</span>
                        <button className="btn btn-primary" onClick={() => { window.location.href = '/settings' }}>
                          Open Settings
                        </button>
                      </div>
                    )}

                    {googleCalendarChangesNeeded && (
                      <div className={styles.reviewTableWrap} id="google-changes-review">
                        <h3 className={styles.reviewTitle}>Google Changes Needing Review</h3>
                        <div className={styles.changeList}>
                          {pendingGoogleChanges.map(change => (
                            (() => {
                              const linkedEvent = change.event_id ? events.find(ev => ev.id === change.event_id) : null
                              return (
                                <article className={styles.changeCard} key={change.id}>
                                  <div>
                                    <strong>{displayEventTitle(change.event_name || change.local_snapshot.name || 'Linked event')}</strong>
                                    <span>{googleChangeLabel(change)} · {googleChangeWhen(change)} · {change.assigned_count} assigned</span>
                                    <p>{change.summary}</p>
                                    {soundIsOpen(linkedEvent) && (
                                      <button type="button" className={styles.soundOfferInline} onClick={() => openSoundOfferModal(linkedEvent!)}>
                                        Sound open · Notify engineer
                                      </button>
                                    )}
                                  </div>
                                  <div className={styles.changeActions}>
                                    <button
                                      className="btn btn-primary"
                                      disabled={googleLoading === `google-change-${change.id}`}
                                      onClick={() => resolveGoogleChange(change.id, 'apply')}
                                    >
                                      Apply
                                    </button>
                                    <button
                                      className="btn btn-ghost"
                                      disabled={googleLoading === `google-change-${change.id}` || change.assigned_count === 0}
                                      onClick={() => resolveGoogleChange(change.id, 'apply_notify')}
                                    >
                                      Apply + Notify
                                    </button>
                                    <button
                                      className="btn btn-ghost"
                                      disabled={googleLoading === `google-change-${change.id}`}
                                      onClick={() => resolveGoogleChange(change.id, 'ignore')}
                                    >
                                      Ignore
                                    </button>
                                  </div>
                                </article>
                              )
                            })()
                          ))}
                        </div>
                      </div>
                    )}

                    {googleImportMode === 'review' && (
                    <div className={styles.reviewTableWrap}>
                      <h3 className={styles.reviewTitle}>Review Imported Events for {selectedGoogleMonthLabel}</h3>
                      <div className={styles.filterBar}>
                        {[
                          ['recommended', 'Recommended'],
                          ['needs_review', 'Needs Review'],
                          ['ignored', 'Ignored'],
                          ['all', 'All'],
                        ].map(([value, label]) => (
                          <button
                            key={value}
                            type="button"
                            className={`${styles.filterBtn} ${googleReviewFilter === value ? styles.filterActive : ''}`}
                            onClick={() => setGoogleReviewFilter(value as GoogleReviewFilter)}
                          >
                            {label}
                          </button>
                        ))}
                        {hasQueuedGoogleReviewItems && (
                          <button
                            type="button"
                            className={`${styles.filterBtn} ${styles.clearQueueBtn}`}
                            onClick={clearGoogleReviewQueue}
                            disabled={googleLoading === 'clear-google-queue'}
                          >
                            {googleLoading === 'clear-google-queue' ? 'Clearing...' : 'Clear Review Queue'}
                          </button>
                        )}
                      </div>
                      {filteredGoogleEvents.length === 0 ? (
                        <p className={styles.empty}>No Google events synced yet.</p>
                      ) : (
                        <div className={styles.reviewTable}>
                          <div className={styles.reviewHead}>
                            <span>Event</span>
                            <span>Date</span>
                            <span>Time</span>
                            <span>Location</span>
                            <span>Status</span>
                            <span>Actions</span>
                          </div>
                          {filteredGoogleEvents.map(item => (
                            (() => {
                              const importedEvent = item.rrs_event_id ? events.find(ev => ev.id === item.rrs_event_id) : null
                              const canOfferSound = item.classification === 'likely_venue_event' && item.import_status !== 'ignored' && (item.import_status !== 'imported' || soundIsOpen(importedEvent))
                              return (
                                <div className={styles.reviewRow} key={item.id}>
                                  <span>
                                    <strong>{item.title}</strong>
                                    {item.description && <small>{item.description}</small>}
                                  </span>
                                  <span>{formatGoogleDate(item.start_at)}</span>
                                  <span>{formatGoogleTime(item.start_at, item.all_day)}{item.end_at && !item.all_day ? ` - ${formatGoogleTime(item.end_at, item.all_day)}` : ''}</span>
                                  <span>{item.location || '-'}</span>
                                  <span>
                                    <em>{classificationLabel(item)}</em>
                                    {item.google_status && <small>Google: {item.google_status}</small>}
                                    {canOfferSound && (
                                      <button
                                        type="button"
                                        className={styles.soundOfferInline}
                                        disabled={googleLoading === `offer-${item.id}`}
                                        onClick={() => importGoogleEventForSoundOffer(item)}
                                      >
                                        Sound open · Notify engineer
                                      </button>
                                    )}
                                  </span>
                                  <span className={styles.reviewActions}>
                                    <button
                                      className="btn btn-primary"
                                      disabled={item.import_status === 'imported' || googleLoading === String(item.id)}
                                      onClick={() => reviewImportedEvent(item.id, 'import')}
                                    >
                                      Import
                                    </button>
                                    <button
                                      className="btn btn-ghost"
                                      disabled={item.import_status === 'imported' || item.import_status === 'ignored' || googleLoading === String(item.id)}
                                      onClick={() => reviewImportedEvent(item.id, 'ignore')}
                                    >
                                      Ignore
                                    </button>
                                  </span>
                                </div>
                              )
                            })()
                          ))}
                        </div>
                      )}
                    </div>
                    )}
                  </>
                )}
          </section>
        )}

        {tab === 'google' && !createWorkspaceOpen && googleNeedsOnboarding && (
          <div className={styles.modalBackdrop}>
            <section className={`${styles.modalPanel} ${styles.googleSetupPanel}`} role="dialog" aria-modal="true" aria-labelledby="google-onboarding-title">
              <div className={styles.googleSetupHeader}>
                <div>
                  <h3 id="google-onboarding-title">Google Calendar Setup</h3>
                  <p>Finish this once. Daily operations will stay clean after setup.</p>
                </div>
                <span>{onboardingNeedsCalendar ? 'Step 1 of 2' : 'Step 2 of 2'}</span>
              </div>
              <div className={styles.setupProgress}>
                <span style={{ width: onboardingNeedsCalendar ? '50%' : '100%' }} />
              </div>

              {onboardingNeedsCalendar && (
                <div className={styles.onboardingStep}>
                  <strong>Calendar</strong>
                  {googleLoading === 'calendars' && googleCalendars.length === 0 ? (
                    <p className={styles.modalIntro}>Loading calendars...</p>
                  ) : googleCalendars.length === 0 ? (
                    <div className={styles.calendarSelectRow}>
                      <p className={styles.modalIntro}>No calendars loaded yet.</p>
                      <button className="btn btn-primary" onClick={loadCalendars} disabled={googleLoading === 'calendars'}>
                        Load Calendars
                      </button>
                    </div>
                  ) : googleCalendars.length === 1 ? (
                    <p className={styles.modalIntro}>Using {googleCalendars[0].summary}.</p>
                  ) : (
                    <div className="field">
                      <label className="label">Choose Calendar</label>
                      <select value={selectedGoogleCalendar} onChange={e => setSelectedGoogleCalendar(e.target.value)}>
                        {googleCalendars.map(calendar => (
                          <option key={calendar.id} value={calendar.id}>
                            {calendar.summary}{calendar.primary ? ' (Primary)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {onboardingNeedsMode && (
                <div className={styles.onboardingStep}>
                  <strong>How do you use this calendar?</strong>
                  <p className={styles.setupHint}>This choice controls the default month sync behavior.</p>
                  <div className={styles.modeGrid}>
                    <button
                      type="button"
                      className={`${styles.modeCard} ${styles.setupChoiceCard} ${onboardingImportMode === 'quick' ? styles.modeActive : ''}`}
                      onClick={() => setOnboardingImportMode('quick')}
                    >
                      <span className={styles.choiceRadio} aria-hidden="true" />
                      <span className={styles.choiceIcon} aria-hidden="true" />
                      <span>
                        <strong>This is our venue calendar.</strong>
                        <em>Automatically import new events.</em>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.modeCard} ${styles.setupChoiceCard} ${onboardingImportMode === 'review' ? styles.modeActive : ''}`}
                      onClick={() => setOnboardingImportMode('review')}
                    >
                      <span className={styles.choiceRadio} aria-hidden="true" />
                      <span className={styles.choiceIcon} aria-hidden="true" />
                      <span>
                        <strong>This calendar also contains personal events.</strong>
                        <em>Review events before importing.</em>
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <div className={styles.modalActions}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={finishGoogleOnboarding}
                  disabled={!onboardingCanFinish || googleLoading === 'calendar' || googleLoading === 'import-mode'}
                >
                  {googleLoading === 'calendar' || googleLoading === 'import-mode' ? 'Saving...' : 'Finish'}
                </button>
              </div>
            </section>
          </div>
        )}

        {bulkOpen && (
          <div className={styles.modalBackdrop} onMouseDown={() => !bulkLoading && setBulkOpen(false)}>
          <section className={styles.importPanel} style={{ width: 'min(560px, 94vw)' }} onMouseDown={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="bulk-import-title">
            <div className={styles.formSection}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <h3 id="bulk-import-title">Bulk Import</h3>
                <button type="button" className="btn btn-ghost" onClick={() => setBulkOpen(false)} disabled={bulkLoading}>Close</button>
              </div>
              <p>Paste a simple list of events. You can tune staffing, briefs, and show prep after import.</p>
            </div>
            <div className="field">
              <label className="label">Paste event list</label>
              <textarea
                style={{ minHeight: 200 }}
                placeholder={"Apr 3 - Jazz Night - 8pm\nApr 4 - DJ Set - 9pm\nApr 5 - Live Band"}
                value={bulkText}
                onChange={e => setBulkText(e.target.value)}
              />
            </div>
            <p className={styles.bulkHint}>
              Format: <code>Month Day - Event Name - Time (optional)</code>
            </p>
            <button
              className="btn btn-primary"
              onClick={bulkImport}
              disabled={bulkLoading || !bulkText.trim()}
            >
              {bulkLoading ? 'Importing…' : 'Import Events'}
            </button>
          </section>
          </div>
        )}

        {tab === 'single' && !showManualEmptyState && (
        <div className={`${styles.workspaceLayout} ${createWorkspaceOpen ? styles.workspaceActive : ''}`}>
          <section className={styles.eventsSurface}>
            <div className={styles.listHeader}>
              <div>
                <h2>{selectedGoogleMonthLabel} Events ({visibleEvents.length})</h2>
                <p>
                  {monthEventCount
                    ? `Showing ${selectedGoogleMonthLabel}. Earlier months stay saved in history.`
                    : `No saved events for ${selectedGoogleMonthLabel} yet.`}
                </p>
              </div>
              <div className={styles.monthControl}>
                <button type="button" className="btn btn-ghost" onClick={() => selectWorkingMonth(addMonthsToValue(googleImportMonth, -1), { closeWorkspace: true })}>
                  ←
                </button>
                <select value={googleImportMonth} onChange={e => selectWorkingMonth(e.target.value, { closeWorkspace: true })}>
                  {googleImportMonths.map(option => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <button type="button" className="btn btn-ghost" onClick={() => selectWorkingMonth(addMonthsToValue(googleImportMonth, 1), { closeWorkspace: true })}>
                  →
                </button>
              </div>
            </div>
            {visibleEvents.length === 0 ? (
              <p className={styles.empty}>{eventSearch ? 'No events match that search for this month.' : `No events saved for ${selectedGoogleMonthLabel}.`}</p>
            ) : (
              <div className={styles.eventList}>
                {showPersonalBanner && (
                  <div className={styles.personalCalendarBanner}>
                    <span>{likelyPersonalEvents.length} entries look like personal calendar events — the ones that look personal are dimmed below.</span>
                    <button type="button" onClick={dismissPersonalBanner}>Dismiss</button>
                  </div>
                )}
                {visibleEvents.map((ev, index) => {
                  const roles = rolesForEvent(ev)
                  const assigned = assignedRoleCount(ev)
                  const openRoles = openRolesForEvent(ev)
                  const personalCalendarEntry = isLikelyPersonalCalendarEntry(ev)
                  const dayChanged = index === 0 || eventDayKey(visibleEvents[index - 1].date) !== eventDayKey(ev.date)
                  return (
                  <Fragment key={ev.id}>
                    {dayChanged && <div className={styles.dayDivider}>{dayDividerLabel(ev.date)}</div>}
                  <article
                    className={`${styles.eventRow} ${editing === ev.id ? styles.itemEditing : ''} ${personalCalendarEntry ? styles.personalCalendarRow : ''}`}
                    onClick={() => openEventWorkspace(ev)}
                  >
                    <div className={styles.eventCue}>
                      <span className={`${styles.cueDot} ${listSignalClass(ev)}`} aria-hidden="true" />
                      <span className={styles.cueCount}>{assigned}/{roles.length}</span>
                    </div>
                    <div className={styles.rowMain}>
                      <div className={styles.rowTopline}>
                        <h2 title={ev.name}>{displayEventTitle(ev.name)}</h2>
                        {personalCalendarEntry && <span className={styles.notShowTag}>Not a show?</span>}
                      </div>
                      <div className={styles.rowMeta}>{eventListMeta(ev)}</div>
                      {openRoles.length > 0 && (
                        <div className={styles.missingRoles}>
                          {openRoles.map(role => (
                            <button
                              key={role}
                              type="button"
                              disabled={roleSaving[`${ev.id}:${role}`]}
                              onClick={event => {
                                event.stopPropagation()
                                toggleEventRole(ev, role)
                              }}
                              title={`Turn off ${roleLongLabel(role)} for this event`}
                            >
                              {roleShortLabel(role)} open
                            </button>
                          ))}
                        </div>
                      )}
                      {displayEventNote(ev) && <p className={styles.notePreview}>{displayEventNote(ev)}</p>}
                    </div>
                    <div className={styles.rowAction}>
                      {personalCalendarEntry ? (
                        <button
                          type="button"
                          className={styles.notShowLink}
                          onClick={event => {
                            event.stopPropagation()
                            markAsNotShow(ev)
                          }}
                        >
                          Mark as not a show
                        </button>
                      ) : (
                        <>
                        <button
                          type="button"
                          className={styles.editTimeLink}
                          onClick={event => {
                            event.stopPropagation()
                            openEventWorkspace(ev, 'details')
                          }}
                        >
                          Edit time
                        </button>
                        {openRoles.length > 0 && (
                          <button className="btn btn-primary" onClick={e => { e.stopPropagation(); staffThisEvent(ev.id) }}>
                            Staff This Event
                          </button>
                        )}
                        </>
                      )}
                    </div>
                  </article>
                  </Fragment>
                  )
                })}
              </div>
            )}
          </section>

        </div>
        )}

        {selectedEvent && (
          <>
            <button type="button" className={styles.workspaceScrim} aria-label="Close workspace" onClick={closeWorkspace} />
            <aside className={styles.workspaceSlideOver} aria-label="Event workspace">
              <div className={styles.slideOverTopbar}>
                <span>Event Workspace</span>
                <button type="button" onClick={closeWorkspace} aria-label="Close workspace">×</button>
              </div>
              <h2>{displayEventTitle(selectedEvent.name)}</h2>
              <p>{fmtDate(selectedEvent.date)}{selectedEvent.time ? ` · ${fmtTime(selectedEvent.time)}` : ''}</p>
              <div className={styles.slideStatusStrip}>
                <span><i className={listSignalClass(selectedEvent)} />{eventAttentionLabel(selectedEvent)}</span>
                <span><i className={briefStatus(selectedEvent) === 'Brief draft' ? styles.cueSignal : styles.cueOk} />{briefStatus(selectedEvent)}</span>
              </div>
              <div className={styles.workspaceTiles}>
                {([
                  ['staffing', "Who's working"],
                  ['details', 'Show details'],
                  ['artist', 'Artist brief'],
                  ['operations', 'Ops notes'],
                ] as [WorkspaceTab, string][]).map(([tabValue, label]) => {
                  const done = tileStateDone(selectedEvent, tabValue)
                  return (
                    <button
                      type="button"
                      key={tabValue}
                      className={done ? styles.workspaceTileDone : styles.workspaceTileNeeds}
                      onClick={() => openWorkspaceTile(tabValue)}
                    >
                      <em className={done ? styles.workspaceTileIconDone : styles.workspaceTileIconNeeds} aria-hidden="true">
                        {workspaceTileIcon(tabValue, done)}
                      </em>
                      <span className={styles.workspaceTileText}>
                        <strong>{label}</strong>
                        <small>{workspaceTileSubtitle(selectedEvent, tabValue, done)}</small>
                      </span>
                      <i aria-hidden="true">›</i>
                    </button>
                  )
                })}
              </div>
              <div className={styles.slideOverActions}>
                {openRolesForEvent(selectedEvent).length > 0 && (
                  <button className="btn btn-primary" onClick={() => staffThisEvent(selectedEvent.id)}>Staff This Event</button>
                )}
                <button type="button" className="btn btn-ghost" onClick={() => reuseSetup(selectedEvent)}>Reuse Setup</button>
                <button type="button" className="btn btn-danger" onClick={() => del(selectedEvent.id)}>Delete</button>
              </div>
            </aside>
          </>
        )}

        {(createOpen || (selectedEvent && activeWorkspaceModal)) && (
          <div className={activeWorkspaceModal ? styles.focusModalBackdrop : undefined} onClick={activeWorkspaceModal ? closeWorkspaceModal : undefined}>
            <aside className={`${styles.workspacePanel} ${activeWorkspaceModal ? styles.focusModalPanel : ''}`} onClick={event => event.stopPropagation()}>
              {activeWorkspaceModal && selectedEvent ? (
                <section className={styles.tileModalShell}>
                  <header className={styles.tileModalHeader}>
                    <div>
                      <span>{workspaceModalLabel(activeWorkspaceModal)}</span>
                      <h2>{displayEventTitle(selectedEvent.name)}</h2>
                      <p>{fmtDate(selectedEvent.date)}{selectedEvent.time ? ` at ${fmtTime(selectedEvent.time)}` : ''}</p>
                    </div>
                    <button type="button" onClick={closeWorkspaceModal} aria-label="Close modal">×</button>
                  </header>

                  <div className={styles.tileModalBody}>
                    {activeWorkspaceModal === 'staffing' && (
                      <>
                        <div className={styles.roleAssignList}>
                          {activeStaffingRoles.map(role => {
                            const roleEnabled = form.staffing_roles.includes(role.value)
                            const assignment = assignmentForRole(selectedEvent.id, role.value)
                            const selectedStaffId = assignmentDraft[role.value] ?? String(assignment?.staff_id || '')
                            const options = staffOptionsForRole(role.value)
                            const soundRole = role.value === 'sound_engineer'
                            const removing = Boolean(assignment && pendingRemovals[assignment.id])
                            return (
                              <div key={role.value} className={`${styles.roleAssignRow} ${selectedStaffId ? styles.roleAssignFilled : ''} ${!roleEnabled ? styles.roleAssignDisabled : ''} ${focusStaffingRole === role.value ? styles.roleAssignFocused : ''} ${removing ? styles.assignmentRemoving : ''}`}>
                                <div>
                                  <span className={selectedStaffId ? styles.roleDotDone : styles.roleDotOpen} />
                                  <strong>{role.label}</strong>
                                  <small>{roleEnabled ? selectedStaffId ? 'Assigned' : 'Open role' : 'Not needed'}</small>
                                </div>
                                {assignment && removing ? (
                                  <div className={styles.roleAssignControls}>{renderRemoveControl(assignment)}</div>
                                ) : soundRole ? (
                                  <div className={styles.roleAssignControls}>
                                    <button
                                      type="button"
                                      className={styles.roleAssignAction}
                                      disabled={!roleEnabled}
                                      onClick={() => openSoundAssignModal(selectedEvent.id)}
                                    >
                                      {assignment ? `Assigned: ${assignment.staff_name || 'Sound'}` : 'Assign sound'}
                                    </button>
                                    {assignment && renderRemoveControl(assignment)}
                                  </div>
                                ) : (
                                  <div className={styles.roleAssignControls}>
                                    <select
                                      value={roleEnabled ? selectedStaffId : ''}
                                      disabled={!roleEnabled}
                                      onChange={event => setAssignmentDraft(current => ({ ...current, [role.value]: event.target.value }))}
                                    >
                                      <option value="">Open</option>
                                      {options.map(member => (
                                        <option key={member.id} value={member.id}>{member.name}</option>
                                      ))}
                                    </select>
                                    {assignment && renderRemoveControl(assignment)}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>

                        <details className={styles.modalDivider}>
                          <summary>Send an announcement to staff</summary>
                          <p className={styles.fieldHint}>Post a one-way manager announcement for this event.</p>
                          <div className={styles.updateRoleGrid}>
                            {managerAnnouncementTargets.map(target => {
                              const checked = target.value === 'all_staff'
                                ? updateDraft.target_scope === 'all_staff'
                                : updateDraft.target_scope === 'roles' && updateDraft.target_roles.includes(target.value)
                              return (
                                <label key={target.value} className={styles.updateRoleOption}>
                                  <input
                                    type="radio"
                                    name="focused-manager-announcement-target"
                                    checked={checked}
                                    onChange={() => setAnnouncementTarget(target.value)}
                                  />
                                  <span>{target.label}</span>
                                </label>
                              )
                            })}
                          </div>
                          <textarea
                            value={updateDraft.message}
                            onChange={e => setUpdateDraft(current => ({ ...current, message: e.target.value }))}
                            placeholder="Write the announcement staff should see..."
                          />
                          <label className={styles.notifyOption}>
                            <input
                              type="checkbox"
                              checked={updateDraft.notify}
                              onChange={e => setUpdateDraft(current => ({ ...current, notify: e.target.checked }))}
                            />
                            <span>Notify selected roles by email</span>
                          </label>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={addWorkspaceUpdate}
                            disabled={!updateDraft.message.trim() || (updateDraft.target_scope === 'roles' && updateDraft.target_roles.length === 0)}
                          >
                            Post
                          </button>
                        </details>

                        <details className={styles.modalDivider}>
                          <summary>Which roles does this show need?</summary>
                          <div className={styles.staffingRoleGrid}>
                            {activeStaffingRoles.map(role => (
                              <label key={role.value} className={styles.staffingRole}>
                                <input
                                  type="checkbox"
                                  checked={form.staffing_roles.includes(role.value)}
                                  onChange={() => setForm(f => ({
                                    ...f,
                                    staffing_roles: f.staffing_roles.includes(role.value)
                                      ? f.staffing_roles.filter(item => item !== role.value)
                                      : orderedRoles([...f.staffing_roles, role.value]),
                                  }))}
                                />
                                <span>{role.label}</span>
                              </label>
                            ))}
                          </div>
                        </details>
                      </>
                    )}

                    {activeWorkspaceModal === 'details' && (
                      <>
                        <div className="field">
                          <label className="label">Event Name</label>
                          <input value={form.name} onChange={e => changeEventName(e.target.value)} />
                        </div>
                        <div className={styles.row2}>
                          <div className="field">
                            <label className="label">Date</label>
                            <input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
                          </div>
                          <div className="field">
                            <label className="label">Time</label>
                            <input type="time" value={form.time} onChange={e => setForm(f => ({ ...f, time: e.target.value }))} />
                          </div>
                        </div>
                        <div className="field">
                          <label className="label">Internal Notes</label>
                          <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Internal show summary or one-off details." />
                        </div>
                        <div className="field">
                          <label className="label">Manager Notes <span className={styles.privateLabel}>Private</span></label>
                          <textarea value={noteDraft} onChange={e => setNoteDraft(e.target.value)} placeholder="Private manager note. Not sent to staff." />
                        </div>
                      </>
                    )}

                    {activeWorkspaceModal === 'artist' && (
                      <>
                        <div className={styles.primaryActionRow}>
                          <button type="button" className="btn btn-primary" onClick={() => sendBrief(selectedEvent.id)} disabled={briefing[selectedEvent.id]}>
                            {briefing[selectedEvent.id] ? 'Sending...' : 'Send brief'}
                          </button>
                          <button type="button" className="btn btn-ghost" onClick={() => copyBriefLink(selectedEvent.id)} disabled={linking[selectedEvent.id]}>
                            {linking[selectedEvent.id] ? 'Copying...' : 'Copy link'}
                          </button>
                          <button type="button" className="btn btn-ghost" onClick={() => openBriefLink(selectedEvent.id)} disabled={linking[selectedEvent.id]}>
                            Preview
                          </button>
                        </div>
                        <details className={styles.modalDivider}>
                          <summary>Edit brief content</summary>
                          <div className="field">
                            <label className="label">Event Schedule</label>
                            <textarea value={form.event_schedule} onChange={e => setForm(f => ({ ...f, event_schedule: e.target.value }))} placeholder={"5:00 PM Load-in\n7:00 PM Doors\n8:00 PM Show"} />
                          </div>
                          <div className="field">
                            <label className="label">Public Description</label>
                            <textarea value={form.public_event_description} onChange={e => setForm(f => ({ ...f, public_event_description: e.target.value }))} />
                          </div>
                          <div className={styles.row2}>
                            <div className="field">
                              <label className="label">Recipient Email</label>
                              <input type="email" value={form.promoter_email} onChange={e => setForm(f => ({ ...f, promoter_email: e.target.value }))} />
                            </div>
                            <div className="field">
                              <label className="label">Band Contact</label>
                              <input type="email" value={form.band_contact_email} onChange={e => setForm(f => ({ ...f, band_contact_email: e.target.value }))} />
                            </div>
                          </div>
                          <div className="field">
                            <label className="label">Contact Phone</label>
                            <input value={form.venue_contact_phone} onChange={e => setForm(f => ({ ...f, venue_contact_phone: e.target.value }))} />
                          </div>
                        </details>
                      </>
                    )}

                    {activeWorkspaceModal === 'operations' && (
                      <>
                        <div className="field">
                          <label className="label">Engineer Notes</label>
                          <textarea value={form.engineer_notes} onChange={e => setForm(f => ({ ...f, engineer_notes: e.target.value }))} placeholder="Internal engineer notes..." />
                        </div>
                        <button type="button" className="btn btn-ghost" onClick={generateAssistantPrep} disabled={assistantPrepLoading || editing === null}>
                          {assistantPrepLoading ? 'Drafting...' : 'Generate AI prep notes'}
                        </button>
                        <div className="field">
                          <label className="label">Assistant Prep</label>
                          <textarea value={form.assistant_prep_notes} onChange={e => setForm(f => ({ ...f, assistant_prep_notes: e.target.value }))} placeholder="Assistant prep notes for the engineer..." />
                        </div>
                        <details className={styles.modalDivider}>
                          <summary>Bar notes</summary>
                          <textarea value={form.bar_notes} onChange={e => setForm(f => ({ ...f, bar_notes: e.target.value }))} placeholder="Bar setup, tabs, drink tickets, inventory..." />
                        </details>
                        <details className={styles.modalDivider}>
                          <summary>Door notes</summary>
                          <textarea value={form.door_notes} onChange={e => setForm(f => ({ ...f, door_notes: e.target.value }))} placeholder="Door list, will call, age policy, handoff notes..." />
                        </details>
                        <details className={styles.modalDivider}>
                          <summary>Artist Memory</summary>
                          <button type="button" className="btn btn-ghost" onClick={redetectArtistsFromTitle}>Detect from title</button>
                          {detectedArtists.length ? (
                            <div className={styles.detectedArtistList}>
                              {detectedArtists.map(artist => (
                                <div key={artist.id} className={`${styles.detectedArtistCard} ${artist.confirmed ? styles.detectedArtistConfirmed : ''}`}>
                                  <div className={styles.detectedArtistMain}>
                                    {artist.editing ? (
                                      <input value={artist.name} onChange={e => setDetectedArtistName(artist.id, e.target.value)} onBlur={() => confirmDetectedArtist(artist.id)} autoFocus />
                                    ) : (
                                      <strong>{artist.name}</strong>
                                    )}
                                    <small>{artist.confirmed ? 'Connected on save' : 'Detected from title'}</small>
                                  </div>
                                  <div className={styles.detectedArtistActions}>
                                    {!artist.confirmed && <button type="button" className="btn btn-primary" onClick={() => confirmDetectedArtist(artist.id)}>Confirm</button>}
                                    <button type="button" className="btn btn-ghost" onClick={() => editDetectedArtist(artist.id)}>Edit</button>
                                    <button type="button" className="btn btn-ghost" onClick={() => removeDetectedArtist(artist.id)}>Remove</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className={styles.defaultNote}>No artist names detected yet.</div>
                          )}
                        </details>
                      </>
                    )}
                  </div>

                  <footer className={styles.tileModalFooter}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={loading}
                      onClick={
                        activeWorkspaceModal === 'staffing'
                          ? saveFocusedStaffing
                          : activeWorkspaceModal === 'details'
                            ? saveFocusedEventDetails
                            : saveFocusedForm
                      }
                    >
                      {loading
                        ? 'Saving...'
                        : activeWorkspaceModal === 'staffing'
                          ? 'Save the night'
                          : 'Save changes'}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={closeWorkspaceModal}>Cancel</button>
                  </footer>
                </section>
              ) : (
              <>
              <div className={styles.workspaceHeader}>
                <div className={styles.workspaceHeaderContent}>
                  <span className={styles.workspaceEyebrow}>{createOpen ? 'Create Event' : 'Event Workspace'}</span>
                  <h2>{createOpen ? 'New Event' : selectedEvent ? displayEventTitle(selectedEvent.name) : ''}</h2>
                  {!createOpen && selectedEvent ? (
                    <>
                      <p className={styles.workspaceHeaderMeta}>
                        {fmtDate(selectedEvent.date)}{selectedEvent.time ? ` at ${fmtTime(selectedEvent.time)}` : ''} · {selectedEvent.source || 'manual'}
                      </p>
                      <div className={styles.workspaceHeaderChips}>
                        <span>{staffingStatus(selectedEvent)}</span>
                        <span>{briefStatus(selectedEvent)}</span>
                        <span>{selectedEvent.google_event_id ? 'Calendar linked' : 'Manual event'}</span>
                      </div>
                    </>
                  ) : (
                    <p className={styles.workspaceHeaderMeta}>Create the show folder, then add staffing, artist brief, and internal prep.</p>
                  )}
                </div>
                <button className={styles.workspaceClose} onClick={activeWorkspaceModal ? closeWorkspaceModal : closeWorkspace} aria-label="Close event workspace">
                  <span className={styles.closeDesktop}>×</span>
                  <span className={styles.closeMobile}>← Events</span>
                </button>
              </div>

              {!createOpen && selectedEvent && (
                <div className={styles.workspaceActionBar}>
                  <button className="btn btn-primary" onClick={() => staffThisEvent(selectedEvent.id)}>Staff This Event</button>
                  <details className={styles.workspaceMoreActions}>
                    <summary>More</summary>
                    <div>
                      <button type="button" className="btn btn-ghost" onClick={() => reuseSetup(selectedEvent)}>Reuse Setup</button>
                      <button type="button" className="btn btn-danger" onClick={() => del(selectedEvent.id)}>Delete</button>
                    </div>
                  </details>
                </div>
              )}

              <div className={styles.workspaceTabs}>
                {([
                  ['details', 'Show details'],
                  ['staffing', "Who's working"],
                  ...(createOpen || (selectedEvent && hasBriefInfo(selectedEvent)) ? [['artist', 'Artist']] : []),
                  ...(createOpen || (selectedEvent && (selectedEvent.bar_notes || selectedEvent.door_notes || selectedEvent.assistant_prep_notes || selectedEvent.engineer_notes || selectedEvent.linked_artists?.length)) ? [['operations', 'Operations']] : []),
                ] as [WorkspaceTab, string][]).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={workspaceTab === value ? styles.workspaceTabActive : ''}
                    onClick={() => setWorkspaceTab(value as typeof workspaceTab)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <form onSubmit={submit} className={styles.workspaceForm}>
                <div key={workspaceTab} className={styles.workspaceTabBody}>
                {workspaceTab === 'details' && (
                  <>
                    <div className={styles.formSection}>
                      <h3>Details</h3>
                      <p>What this show is: identity, timing, and core notes.</p>
                    </div>
                    {!createOpen && selectedEvent && (
                      <div className={styles.workspaceStatusStrip}>
                        <span>{fmtDate(selectedEvent.date)}{selectedEvent.time ? ` at ${fmtTime(selectedEvent.time)}` : ''}</span>
                        <span>{eventAttentionLabel(selectedEvent)}</span>
                        <span>{assignedRoleCount(selectedEvent)}/{rolesForEvent(selectedEvent).length || 0} roles covered</span>
                      </div>
                    )}
                    <details className={styles.binderSection} open>
                      <summary>
                        <span>Event Identity</span>
                        <em>Name, date, time, and core notes</em>
                      </summary>
                      <div className="field">
                        <label className="label">Event Name *</label>
                        <input
                          placeholder="e.g. Jazz Night"
                          value={form.name}
                          onChange={e => changeEventName(e.target.value)}
                          required
                        />
                      </div>
                      <div className={styles.row2}>
                        <div className="field">
                          <label className="label">Date *</label>
                          <input
                            type="date"
                            value={form.date}
                            onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                            required
                          />
                        </div>
                        <div className="field">
                          <label className="label">Time</label>
                          <input
                            type="time"
                            value={form.time}
                            onChange={e => setForm(f => ({ ...f, time: e.target.value }))}
                          />
                        </div>
                      </div>
                      <div className="field">
                        <label className="label">Event Notes</label>
                        <textarea
                          placeholder="Internal show summary or one-off details."
                          value={form.notes}
                          onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                        />
                      </div>
                    </details>
                    <details className={styles.binderSection} open>
                      <summary>
                        <span>Manager Notes</span>
                        <em>{editing === null ? 'Save event first' : `${eventNotes.length} notes`}</em>
                      </summary>
                      <p className={styles.fieldHint}>Private internal notes for managers. These are not sent to staff and are not part of the Artist Brief.</p>
                      {editing === null ? (
                        <div className={styles.defaultNote}>Create the event first, then add manager notes.</div>
                      ) : (
                        <>
                          {workspaceLoading && <div className={styles.defaultNote}>Loading notes...</div>}
                          <textarea
                            value={noteDraft}
                            onChange={e => setNoteDraft(e.target.value)}
                            placeholder="Add a private manager note..."
                          />
                          <button type="button" className="btn btn-primary" onClick={addWorkspaceNote} disabled={!noteDraft.trim()}>
                            Add Manager Note
                          </button>
                          {eventNotes.length ? (
                            <div className={styles.noteList}>
                              {eventNotes.map(note => (
                                <article key={note.id} className={styles.noteItem}>
                                  <p>{note.body}</p>
                                  <span>{formatWorkspaceDate(note.created_at)}</span>
                                </article>
                              ))}
                            </div>
                          ) : (
                            <div className={styles.emptyWorkspaceState}>No manager notes yet.</div>
                          )}
                        </>
                      )}
                    </details>
                  </>
                )}

                {workspaceTab === 'staffing' && (
                  <>
                    <div className={styles.formSection}>
                      <h3>Staffing</h3>
                      <p>Who is working, what is still open, and where to finish coverage.</p>
                    </div>
                    {!createOpen && selectedEvent && (
                      <div className={styles.staffingCommand}>
                        <div className={styles.staffingCommandHeader}>
                          <div>
                            <strong>{assignedRoleCount(selectedEvent)}/{rolesForEvent(selectedEvent).length || 0} roles covered</strong>
                            <span>{eventAttentionLabel(selectedEvent)}</span>
                          </div>
                        </div>
                        <div className={styles.staffingSnapshot}>
                          {orderedRoles(rolesForEvent(selectedEvent)).map(role => {
                            const assignment = assignmentForRole(selectedEvent.id, role)
                            const standingSkip = standingSkipForRole(selectedEvent, role)
                            const removing = Boolean(assignment && pendingRemovals[assignment.id])
                            return (
                              <div key={role} className={`${assignment ? styles.staffingSnapshotFilled : styles.staffingSnapshotOpen} ${removing ? styles.assignmentRemoving : ''}`}>
                                <strong>{roleLongLabel(role)}</strong>
                                <span>
                                  {assignment?.staff_name || 'Open shift'}
                                  {assignment?.standing_assignment_id && (
                                    <em className={styles.autoAssignmentTag}>AUTO</em>
                                  )}
                                </span>
                                {(assignment?.standing_shift_start_time || assignment?.standing_shift_end_time) && (
                                  <small>
                                    {`${fmtTime(assignment.standing_shift_start_time || null)} - ${fmtTime(assignment.standing_shift_end_time || null)}`}
                                  </small>
                                )}
                                {assignment?.staff_email && <small>{assignment.staff_email}</small>}
                                {assignment && (() => {
                                  const chip = notificationChip(assignment)
                                  return (
                                    <span className={styles.notifyRow}>
                                      <em className={`${styles.notifyChip} ${styles[`notifyChip_${chip.tone}`]}`}>{chip.label}</em>
                                      {chip.tone !== 'sent' && (
                                        <button
                                          type="button"
                                          className={styles.notifyResend}
                                          onClick={() => resendAssignmentEmail(assignment)}
                                          disabled={notifyingAssignmentId === assignment.id}
                                        >
                                          {notifyingAssignmentId === assignment.id ? 'Sending…' : chip.tone === 'failed' ? 'Resend' : 'Notify'}
                                        </button>
                                      )}
                                    </span>
                                  )
                                })()}
                                {!assignment && standingSkip && (
                                  <small className={styles.standingSkipTag}>{standingSkip.message}</small>
                                )}
                                {!assignment && role === 'sound_engineer' && (
                                  <button type="button" className="btn btn-primary" onClick={() => openSoundAssignModal(selectedEvent.id)}>
                                    Assign sound
                                  </button>
                                )}
                                {!assignment && (role === 'bar_staff' || role === 'door_staff') && (
                                  <button type="button" className="btn btn-primary" onClick={() => openRoleAssignFlow(selectedEvent.id, role)}>
                                    Assign {role === 'bar_staff' ? 'bar' : 'door'}
                                  </button>
                                )}
                                {assignment && renderRemoveControl(assignment)}
                              </div>
                            )
                          })}
                          {!rolesForEvent(selectedEvent).length && (
                            <div className={styles.defaultNote}>This event has no staffing roles enabled.</div>
                          )}
                        </div>
                      </div>
                    )}
                    <div className={styles.formSection}>
                      <h3>Role Requirements</h3>
                      <p>These switches control which roles appear on the Schedule page for this event.</p>
                    </div>
                    <div className={styles.staffingRoleGrid}>
                      {activeStaffingRoles.map(role => (
                        <label key={role.value} className={styles.staffingRole}>
                          <input
                            type="checkbox"
                            checked={form.staffing_roles.includes(role.value)}
                            onChange={() => setForm(f => ({
                              ...f,
                              staffing_roles: f.staffing_roles.includes(role.value)
                                ? f.staffing_roles.filter(item => item !== role.value)
                                : [...f.staffing_roles, role.value],
                            }))}
                          />
                          <span>{role.label}</span>
                        </label>
                      ))}
                    </div>
                    {!createOpen && selectedEvent && (
                      <details className={styles.binderSection} open>
                        <summary>
                          <span>Manager Announcements</span>
                          <em>{eventUpdates.length} posted</em>
                        </summary>
                        <p className={styles.fieldHint}>One-way announcements from managers to selected staff roles.</p>
                        {workspaceLoading && <div className={styles.defaultNote}>Loading announcements...</div>}
                        <div className={styles.updateComposer}>
                          <div className={styles.updateComposerHeader}>
                            <div>
                              <strong>New Announcement</strong>
                              <span>Staff can see published announcements for this event.</span>
                            </div>
                            <em>To: {updateDraft.target_scope === 'all_staff'
                              ? 'All Staff'
                              : updateDraft.target_roles.map(role => STAFFING_ROLE_OPTIONS.find(item => item.value === role)?.label || role).join(', ') || 'No role selected'}</em>
                          </div>
                          <textarea
                            value={updateDraft.message}
                            onChange={e => setUpdateDraft(current => ({ ...current, message: e.target.value }))}
                            placeholder="Write the announcement staff should see..."
                          />
                          <div className={styles.updateRoleGrid}>
                            {managerAnnouncementTargets.map(target => {
                              const checked = target.value === 'all_staff'
                                ? updateDraft.target_scope === 'all_staff'
                                : updateDraft.target_scope === 'roles' && updateDraft.target_roles.includes(target.value)
                              return (
                                <label key={target.value} className={styles.updateRoleOption}>
                                  <input
                                    type="radio"
                                    name="manager-announcement-target"
                                    checked={checked}
                                    onChange={() => setAnnouncementTarget(target.value)}
                                  />
                                  <span>{target.label}</span>
                                </label>
                              )
                            })}
                          </div>
                          <label className={styles.notifyOption}>
                            <input
                              type="checkbox"
                              checked={updateDraft.notify}
                              onChange={e => setUpdateDraft(current => ({ ...current, notify: e.target.checked }))}
                            />
                            <span>Notify selected roles by email</span>
                          </label>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={addWorkspaceUpdate}
                            disabled={!updateDraft.message.trim() || (updateDraft.target_scope === 'roles' && updateDraft.target_roles.length === 0)}
                          >
                            Publish
                          </button>
                        </div>
                        {eventUpdates.length ? (
                          <div className={styles.postedUpdates}>
                            <div className={styles.postedUpdatesHeader}>
                              <strong>Posted Announcements</strong>
                              <span>{eventUpdates.length} saved</span>
                            </div>
                            {eventUpdates.map(update => (
                              <article key={update.id} className={styles.updateItem}>
                                <div className={styles.updateItemHeader}>
                                  <strong>Manager Announcement</strong>
                                  <span>{formatWorkspaceDate(update.created_at)}</span>
                                </div>
                                <p>{update.message}</p>
                                <div className={styles.updateBadges}>
                                  <span>To: {updateTargetLabel(update)}</span>
                                  <span>{updateDeliveryLabel(update)}</span>
                                </div>
                              </article>
                            ))}
                          </div>
                        ) : (
                          <div className={styles.emptyWorkspaceState}>No posted announcements yet.</div>
                        )}
                      </details>
                    )}
                  </>
                )}

                {workspaceTab === 'artist' && (
                  <>
                    <div className={styles.formSection}>
                      <h3>Artist Brief</h3>
                      <p>External production information only. This is the polished brief area before anything is shared.</p>
                    </div>
                    {!createOpen && selectedEvent && (
                      <section className={styles.workspaceBlock}>
                        <div className={styles.workspaceBlockHeader}>
                          <div>
                            <h4>Brief Actions</h4>
                            <p>Preview the artist-facing brief, copy the link, or send it when ready.</p>
                          </div>
                          <span>{selectedEvent.brief_token ? 'Link ready' : 'Draft'}</span>
                        </div>
                        <div className={styles.workspaceActions}>
                          <button type="button" className="btn btn-ghost" onClick={() => openBriefLink(selectedEvent.id)} disabled={linking[selectedEvent.id]}>
                            Open Brief
                          </button>
                          <button type="button" className="btn btn-ghost" onClick={() => copyBriefLink(selectedEvent.id)} disabled={linking[selectedEvent.id]}>
                            {linking[selectedEvent.id] ? 'Copying...' : 'Copy Brief Link'}
                          </button>
                          <button type="button" className="btn btn-primary" onClick={() => sendBrief(selectedEvent.id)} disabled={briefing[selectedEvent.id]}>
                            {briefing[selectedEvent.id] ? 'Sending...' : 'Send Brief'}
                          </button>
                        </div>
                      </section>
                    )}
                    <details className={styles.binderSection} open>
                      <summary>
                        <span>Schedule</span>
                        <em>Artist-facing show flow and public description</em>
                      </summary>
                      <div className="field">
                        <label className="label">Event Schedule</label>
                        <textarea
                          placeholder={"e.g. 5:00 PM Load-in\n7:00 PM Doors\n8:00 PM Show"}
                          value={form.event_schedule}
                          onChange={e => setForm(f => ({ ...f, event_schedule: e.target.value }))}
                        />
                      </div>
                      <div className="field">
                        <label className="label">Public Event Description</label>
                        <textarea
                          placeholder="Artist-facing show description. This appears only on Artist Brief surfaces."
                          value={form.public_event_description}
                          onChange={e => setForm(f => ({ ...f, public_event_description: e.target.value }))}
                        />
                      </div>
                    </details>
                    <details className={styles.binderSection}>
                      <summary>
                        <span>Tickets</span>
                        <em>Ticket links and public price notes</em>
                      </summary>
                      <div className="field">
                        <label className="label">Ticket Link</label>
                        <input
                          value={form.ticket_url}
                          onChange={e => setForm(f => ({ ...f, ticket_url: e.target.value }))}
                          placeholder="https://..."
                        />
                      </div>
                      <div className="field">
                        <label className="label">Ticket Price / Note</label>
                        <input
                          value={form.ticket_price_note}
                          onChange={e => setForm(f => ({ ...f, ticket_price_note: e.target.value }))}
                          placeholder="$15 advance / $20 door"
                        />
                      </div>
                    </details>
                    <details className={styles.binderSection} open>
                      <summary>
                        <span>Venue Information</span>
                        <em>Address, maps, and location details</em>
                      </summary>
                      <div className={styles.defaultNote}>
                          Leave these blank to use Settings. Anything entered here appears only on this event brief.
                        </div>
                      <div className="field">
                        <label className="label">Venue Address</label>
                        <input
                          value={form.venue_address}
                          onChange={e => setForm(f => ({ ...f, venue_address: e.target.value }))}
                          placeholder="Leave blank to use venue default"
                        />
                      </div>
                      <div className="field">
                        <label className="label">Maps URL</label>
                        <input
                          value={form.maps_url}
                          onChange={e => setForm(f => ({ ...f, maps_url: e.target.value }))}
                          placeholder="Leave blank to use venue default"
                        />
                      </div>
                    </details>
                    <details className={styles.binderSection} open>
                      <summary>
                        <span>Contacts</span>
                        <em>Day-of-show artist-facing contact info</em>
                      </summary>
                      <div className={styles.row2}>
                        <div className="field">
                          <label className="label">Brief Recipient Email</label>
                          <input
                            type="email"
                            value={form.promoter_email}
                            onChange={e => setForm(f => ({ ...f, promoter_email: e.target.value }))}
                            placeholder="recipient@example.com"
                          />
                        </div>
                        <div className="field">
                          <label className="label">Band Contact Email</label>
                          <input
                            type="email"
                            value={form.band_contact_email}
                            onChange={e => setForm(f => ({ ...f, band_contact_email: e.target.value }))}
                            placeholder="Optional CC"
                          />
                        </div>
                      </div>
                      <div className={styles.row2}>
                        <div className="field">
                          <label className="label">Event Contact Name</label>
                          <input
                            value={form.venue_contact_name}
                            onChange={e => setForm(f => ({ ...f, venue_contact_name: e.target.value }))}
                            placeholder="Use default contact"
                          />
                        </div>
                        <div className="field">
                          <label className="label">Event Contact Phone</label>
                          <input
                            value={form.venue_contact_phone}
                            onChange={e => setForm(f => ({ ...f, venue_contact_phone: e.target.value }))}
                            placeholder="Use default phone"
                          />
                        </div>
                      </div>
                      <div className="field">
                        <label className="label">Event Contact Email</label>
                        <input
                          type="email"
                          value={form.venue_contact_email}
                          onChange={e => setForm(f => ({ ...f, venue_contact_email: e.target.value }))}
                          placeholder="Use default email"
                        />
                        <p className={styles.fieldHint}>
                          This is the day-of-show venue contact shown to artists. Leave blank to use the default contact from Settings.
                        </p>
                      </div>
                    </details>
                    <details className={styles.binderSection}>
                      <summary>
                        <span>Hospitality</span>
                        <em>Guest list, green room, food, drink, and settlement notes</em>
                      </summary>
                      <div className="field">
                        <label className="label">Hospitality Notes</label>
                        <textarea
                          value={form.hospitality_notes}
                          onChange={e => setForm(f => ({ ...f, hospitality_notes: e.target.value }))}
                          placeholder="Guest list, green room, drink tickets, meals, settlement notes if needed."
                        />
                      </div>
                    </details>
                    <details className={styles.binderSection}>
                      <summary>
                        <span>Rules</span>
                        <em>Artist-facing venue policies and house expectations</em>
                      </summary>
                      <div className="field">
                        <label className="label">Venue Rules / Artist-Facing Notes</label>
                        <textarea
                          value={form.venue_rules}
                          onChange={e => setForm(f => ({ ...f, venue_rules: e.target.value }))}
                          placeholder="Artist-facing rules, reminders, or house policies."
                        />
                      </div>
                    </details>
                    </>
                  )}

                {workspaceTab === 'operations' && (
                  <>
                    <div className={styles.formSection}>
                      <h3>Operations</h3>
                      <p>Internal venue prep, department notes, and artist memory. Nothing here is sent on the Artist Brief.</p>
                    </div>
                      <div className={styles.workspaceGrid}>
                        {editing === null && reuseSource && (
                          <details className={styles.binderSection} open>
                            <summary>
                              <span>Setup Reuse</span>
                              <em>Internal setup copy</em>
                            </summary>
                            <div className={styles.memoryBox}>
                              <strong>Using setup from {reuseSource.name}</strong>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={copyStaffFromReuse}
                                  onChange={e => setCopyStaffFromReuse(e.target.checked)}
                                />
                                Reuse the same staff assignments
                              </label>
                              <small>Same staff and roles will appear on the schedule. Assignment emails are not sent automatically.</small>
                            </div>
                          </details>
                        )}
                        <details className={styles.binderSection} open>
                          <summary>
                            <span>Bar</span>
                            <em>{form.staffing_roles.includes('bar_staff') ? 'Active role' : 'Not needed'}</em>
                          </summary>
                          {form.staffing_roles.includes('bar_staff') ? (
                            <div className="field">
                              <label className="label">Bar Notes</label>
                              <textarea
                                value={form.bar_notes}
                                onChange={e => setForm(f => ({ ...f, bar_notes: e.target.value }))}
                                placeholder="Bar setup, staffing, inventory, tabs, drink tickets, or settlement notes..."
                              />
                            </div>
                          ) : (
                            <div className={styles.defaultNote}>Bar is off for this event.</div>
                          )}
                        </details>

                        <details className={styles.binderSection} open>
                          <summary>
                            <span>Door</span>
                            <em>{form.staffing_roles.includes('door_staff') ? 'Active role' : 'Not needed'}</em>
                          </summary>
                          {form.staffing_roles.includes('door_staff') ? (
                            <div className="field">
                              <label className="label">Door Notes</label>
                              <textarea
                                value={form.door_notes}
                                onChange={e => setForm(f => ({ ...f, door_notes: e.target.value }))}
                                placeholder="Door list, guest list, ticketing, will call, age policy, or security handoff notes..."
                              />
                            </div>
                          ) : (
                            <div className={styles.defaultNote}>Door is off for this event.</div>
                          )}
                        </details>

                        <details className={styles.binderSection} open>
                          <summary>
                            <span>Engineer Prep</span>
                            <em>Assistant and engineer notes</em>
                          </summary>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={generateAssistantPrep}
                            disabled={assistantPrepLoading || editing === null}
                          >
                            {assistantPrepLoading ? 'Drafting...' : 'Generate Assistant Prep Notes'}
                          </button>
                          {editing === null && (
                            <p className={styles.fieldHint}>Create or save the event first, then use Assistant Prep.</p>
                          )}
                          <div className="field">
                            <label className="label">AI / Assistant Prep</label>
                            <textarea
                              value={form.assistant_prep_notes}
                              onChange={e => setForm(f => ({ ...f, assistant_prep_notes: e.target.value }))}
                              placeholder="Assistant prep notes for the engineer..."
                            />
                          </div>
                          <div className="field">
                            <label className="label">Engineer Notes</label>
                            <textarea
                              value={form.engineer_notes}
                              onChange={e => setForm(f => ({ ...f, engineer_notes: e.target.value }))}
                              placeholder="Internal engineer notes..."
                            />
                          </div>
                        </details>

                        <details className={styles.binderSection} open>
                          <summary>
                            <span>Artist Memory</span>
                            <em>{selectedEvent?.linked_artists?.length || 0} linked artists</em>
                          </summary>
                          <p className={styles.fieldHint}>Detected from the event title. Confirmed artists connect to Artist Memory when you save.</p>
                          <button type="button" className="btn btn-ghost" onClick={redetectArtistsFromTitle}>
                            Detect From Title
                          </button>
                          {detectedArtists.length ? (
                            <div className={styles.detectedArtistList}>
                              {detectedArtists.map(artist => {
                                const memory = selectedEvent?.linked_artists?.find(item => artistKey(item.name) === artistKey(artist.name))
                                return (
                                  <div key={artist.id} className={`${styles.detectedArtistCard} ${artist.confirmed ? styles.detectedArtistConfirmed : ''}`}>
                                    <div className={styles.detectedArtistMain}>
                                      {artist.editing ? (
                                        <input
                                          value={artist.name}
                                          onChange={e => setDetectedArtistName(artist.id, e.target.value)}
                                          onBlur={() => confirmDetectedArtist(artist.id)}
                                          autoFocus
                                        />
                                      ) : (
                                        <strong>{artist.name}</strong>
                                      )}
                                      <small>
                                        {artist.confirmed
                                          ? memory ? 'Artist Memory Found' : 'Will create/connect Artist Memory on save'
                                          : 'Detected from title'}
                                      </small>
                                    </div>
                                    <div className={styles.detectedArtistActions}>
                                      {!artist.confirmed && (
                                        <button type="button" className="btn btn-primary" onClick={() => confirmDetectedArtist(artist.id)}>
                                          Confirm
                                        </button>
                                      )}
                                      <button type="button" className="btn btn-ghost" onClick={() => editDetectedArtist(artist.id)}>
                                        Edit Name
                                      </button>
                                      <button type="button" className="btn btn-ghost" onClick={() => removeDetectedArtist(artist.id)}>
                                        Remove
                                      </button>
                                    </div>
                                  </div>
                                )
                              })}
                            </div>
                          ) : (
                            <div className={styles.defaultNote}>No artist names detected yet. Add artist names to the event title using +, w/, with, or /.</div>
                          )}
                          {selectedEvent?.linked_artists?.length ? (
                            selectedEvent.linked_artists.map(artist => (
                              <div key={artist.id} className={styles.memoryBox}>
                                <strong>{artist.name}</strong>
                                <div className={styles.artistLinks}>
                                  {artist.instagram_handle && <a href={artist.instagram_handle.startsWith('http') ? artist.instagram_handle : `https://instagram.com/${artist.instagram_handle.replace(/^@/, '')}`} target="_blank" rel="noreferrer">Instagram</a>}
                                  {artist.tiktok_url && <a href={artist.tiktok_url} target="_blank" rel="noreferrer">TikTok</a>}
                                  {artist.spotify_url && <a href={artist.spotify_url} target="_blank" rel="noreferrer">Spotify</a>}
                                  {artist.bandcamp_url && <a href={artist.bandcamp_url} target="_blank" rel="noreferrer">Bandcamp</a>}
                                  {artist.website_url && <a href={artist.website_url} target="_blank" rel="noreferrer">Website</a>}
                                </div>
                                <small>{artist.usual_setup || 'No usual setup saved yet.'}</small>
                                {artist.usual_setup && (
                                  <button type="button" className="btn btn-ghost" onClick={() => reuseSetup(selectedEvent)}>
                                    Reuse Setup
                                  </button>
                                )}
                              </div>
                            ))
                          ) : null}
                        </details>
                      </div>
                    </>
                  )}

                </div>

                <div className={styles.formActions}>
                  <button type="submit" className="btn btn-primary" disabled={loading}>
                    {loading ? 'Saving...' : editing !== null ? 'Save Changes' : 'Create Event'}
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={activeWorkspaceModal ? closeWorkspaceModal : closeWorkspace}>Close</button>
                </div>
              </form>
              </>
              )}
            </aside>
          </div>
          )}
      </main>
      {recurringSetupStaffId && recurringSetupRole && (
        <RecurringSetupFlow
          staff={staff}
          staffId={recurringSetupStaffId}
          role={recurringSetupRole}
          initialDay={recurringSetupDay ?? undefined}
          returnTo="events"
          onClose={() => {
            setRecurringSetupStaffId(null)
            setRecurringSetupRole(null)
            setRecurringSetupDay(null)
          }}
          onComplete={async () => {
            await load()
            setRecurringSetupStaffId(null)
            setRecurringSetupRole(null)
            setRecurringSetupDay(null)
          }}
        />
      )}
      {postAssignStandingPrompt && (
        <RecurringSetupFlow
          staff={staff}
          staffId={postAssignStandingPrompt.staffId}
          role={postAssignStandingPrompt.role}
          initialDay={postAssignStandingPrompt.patternDay}
          returnTo="events"
          postAssignment={postAssignStandingPrompt}
          onClose={() => setPostAssignStandingPrompt(null)}
          onComplete={async () => {
            await load()
            setPostAssignStandingPrompt(null)
          }}
        />
      )}
      {soundOfferEvent && (
        <div className={styles.modalBackdrop} onMouseDown={() => !soundOfferSending && setSoundOfferEvent(null)}>
          <div className={styles.modalPanel} onMouseDown={event => event.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div>
                <h3>Notify engineer</h3>
                <p>{soundOfferEvent.name} needs Sound. Send one offer email with accept and decline links.</p>
              </div>
              <button type="button" className={styles.modalClose} onClick={() => setSoundOfferEvent(null)} aria-label="Close">×</button>
            </div>
            {soundEngineerOptions.length === 0 ? (
              <p className={styles.modalIntro}>No active Sound Engineers are available to notify.</p>
            ) : (
              <div className={styles.soundOfferList}>
                {soundEngineerOptions.map(member => (
                  <label key={member.id} className={`${styles.soundOfferOption} ${soundOfferStaffId === String(member.id) ? styles.soundOfferSelected : ''}`}>
                    <input
                      type="radio"
                      name="sound-offer-staff"
                      value={member.id}
                      checked={soundOfferStaffId === String(member.id)}
                      onChange={event => setSoundOfferStaffId(event.target.value)}
                    />
                    <span>{member.name.charAt(0).toUpperCase()}</span>
                    <strong>{member.name}</strong>
                    <em>{member.email || 'No email'}</em>
                  </label>
                ))}
              </div>
            )}
            <div className={styles.modalActions}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={sendSoundOffer}
                disabled={soundOfferSending || !soundOfferStaffId || soundEngineerOptions.length === 0}
              >
                {soundOfferSending ? 'Sending...' : 'Send offer'}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setSoundOfferEvent(null)} disabled={soundOfferSending}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {soundAssignEventId !== null && (
        <SoundAssignModal
          events={events}
          staff={staff}
          assignments={assignments}
          defaultRoles={venueDefaultRoles}
          initialMonth={new Date((events.find(event => event.id === soundAssignEventId)?.date || `${googleImportMonth}-01`).split('T')[0] + 'T12:00:00').getMonth()}
          initialYear={new Date((events.find(event => event.id === soundAssignEventId)?.date || `${googleImportMonth}-01`).split('T')[0] + 'T12:00:00').getFullYear()}
          initialEventId={soundAssignEventId}
          onClose={() => setSoundAssignEventId(null)}
          onAssigned={async () => {
            await load()
            notifyScheduleChanged()
          }}
          onPostAssignPattern={setPostAssignStandingPrompt}
          onRemoveAssignment={beginRemoveAssignment}
          removedAssignmentIds={Object.keys(pendingRemovals).map(Number)}
          renderRemovalUndo={assignment => renderRemoveControl(assignment)}
          showToast={showToast}
        />
      )}
      {roleAssignTarget !== null && (
        <RoleAssignFlow
          events={events}
          staff={staff}
          assignments={assignments}
          defaultRoles={venueDefaultRoles}
          role={roleAssignTarget.role}
          initialMonth={new Date((events.find(event => event.id === roleAssignTarget.eventId)?.date || `${googleImportMonth}-01`).split('T')[0] + 'T12:00:00').getMonth()}
          initialYear={new Date((events.find(event => event.id === roleAssignTarget.eventId)?.date || `${googleImportMonth}-01`).split('T')[0] + 'T12:00:00').getFullYear()}
          initialEventId={roleAssignTarget.eventId}
          onClose={() => setRoleAssignTarget(null)}
          onAssigned={async () => {
            await load()
            notifyScheduleChanged()
          }}
          showToast={showToast}
        />
      )}
    </>
  )
}
