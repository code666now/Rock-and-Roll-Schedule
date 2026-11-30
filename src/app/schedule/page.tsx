'use client'
import { useEffect, useRef, useState, useCallback } from 'react'
import AppLogo from '@/components/AppLogo'
import Nav from '@/components/Nav'
import { useToast } from '@/components/Toast'
import { useConfirm } from '@/components/ConfirmDialog'
import RecurringSetupFlow, { RecurringRole } from '@/components/RecurringSetupFlow'
import SoundAssignModal, { PostAssignStandingPrompt } from '@/components/SoundAssignModal'
import RoleAssignFlow from '@/components/RoleAssignFlow'
import { Event, Staff, Assignment } from '@/lib/types'
import { STAFFING_ROLE_OPTIONS, activeRoleOptions, filterActiveRoles, normalizeRoleList, type StaffingRoleValue } from '@/lib/roles'
import { displayBarSubRole, normalizeBarSubRole, type BarSubRole } from '@/lib/barSubRoles'
import { isStaffableEvent } from '@/lib/eventVisibility'
import styles from './schedule.module.css'

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

type ScheduleRole = StaffingRoleValue
type PendingAssignmentRemoval = {
  assignment: Assignment
}

type VenueSettings = {
  default_shift_roles?: string[]
  event_source?: 'google_calendar' | 'rr_schedule' | 'undecided' | null
  reminder_hours_before?: number
  batch_notify_threshold?: number
}

type GoogleSyncStatus = {
  connected: boolean
  connection: {
    selected_calendar_id: string | null
  } | null
  synced_months?: Array<{ month_value: string; synced_at: string }>
}

function googleNeedsReconnect(message: unknown) {
  return typeof message === 'string' && message.toLowerCase().includes('connection expired')
}

type ShiftRequest = {
  id: number
  shift_id: number
  staff_id: number
  role: string
  status: 'requested' | 'approved' | 'declined'
  staff_name: string
  staff_email: string
  event_name: string
  event_date: string
  event_time: string | null
}

type CoverageRequest = {
  id: number
  assignment_id: number | null
  event_id: number
  role: string
  note: string | null
  status: 'coverage_needed' | 'resolved' | 'cancelled'
  original_staff_name: string | null
  original_staff_email: string | null
  event_name: string
  event_date: string
  event_time: string | null
  volunteers: Array<{
    id: number
    staff_id: number
    staff_name: string
    staff_email: string
    status: 'volunteer' | 'approved' | 'declined'
    created_at: string
  }>
}

type UpcomingReminder = {
  assignment_id: number
  event_id: number
  role: string
  role_label: string
  staff_name: string
  staff_email: string
  event_name: string
  event_date: string
  event_time: string | null
  reminder_hours_before: number
  shift_at: string
  due_at: string
  is_due: boolean
}

type SentReminder = {
  id: number
  event_id: number
  message: string
  created_at: string
  event_name: string
  event_date: string
  event_time: string | null
}

type ReminderPreview = {
  upcoming: UpcomingReminder[]
  recently_sent: SentReminder[]
}

type ReminderEmailPreview = {
  id: number
  created_at: string
  message: string
  from: string
  to: string
  subject: string
  html: string
}

type ScheduleActivity = {
  id: number
  activity_type: string
  message: string
  created_at: string
}

type StandingBanner = {
  id: string
  staffName: string
  assignedCount: number
  dayText: string
}

type NotifySessionState = {
  session_assignment_count: number
  notified_this_session: number[]
  assigned_this_session: number[]
}

type MultiAssignTarget = {
  role: ScheduleRole
  eventId: number | null
}

type RoleFlowTarget = {
  role: 'bar_staff' | 'door_staff'
  eventId: number | null
}

type BatchNotifyStaff = {
  staff: Staff
  shifts: Array<{
    assignment: Assignment
    event: Event
  }>
}

type BatchNotifyReceipt = {
  staff_id: number
  staff_name: string
  shift_count: number
  email_status: 'sent' | 'off' | 'failed'
}

type AssignmentTarget = {
  event: Event
  role: ScheduleRole
  subRole?: BarSubRole | null
  replaceAssignmentId?: number | null
}

type RoleCard = {
  key: string
  role: ScheduleRole
  subRole?: BarSubRole | null
  label: string
  icon: string
  noun: string
  assignLabel: string
  openCount: number
  assignedCount: number
  totalCount: number
  openShifts: Array<{ event: Event; assignment: Assignment | undefined }>
  assignedShifts: Array<{ event: Event; assignment: Assignment }>
  allSet: boolean
}

function fmtDate(dateStr: string) {
  const d = new Date(dateStr.split('T')[0] + 'T12:00:00')
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
}

function fmtShiftDate(dateStr: string) {
  const d = new Date(dateStr.split('T')[0] + 'T12:00:00')
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

function fmtModalDate(dateStr: string) {
  const d = new Date(dateStr.split('T')[0] + 'T12:00:00')
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase()
}

function fmtMonthTitle(year: number, month: number) {
  return new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function fmtShortDateTime(value: string) {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function fmtTime(t: string | null) {
  if (!t) return ''
  const [h, m] = t.split(':')
  const hr = parseInt(h)
  return `${hr > 12 ? hr - 12 : hr || 12}:${m}${hr >= 12 ? 'pm' : 'am'}`
}

function roleLabel(role: string) {
  return STAFFING_ROLE_OPTIONS.find(item => item.value === role)?.label ?? role
}

function roleShortLabel(role: string) {
  if (role === 'sound_engineer') return 'Sound'
  if (role === 'bar_staff') return 'Bar'
  if (role === 'door_staff') return 'Door'
  return roleLabel(role)
}

function roleSentenceNoun(role: string) {
  if (role === 'sound_engineer') return 'sound engineer'
  if (role === 'bar_staff') return 'bartender'
  if (role === 'door_staff') return 'door person'
  return 'security person'
}

function roleQuestion(role: string) {
  if (role === 'sound_engineer') return "Who's running sound?"
  if (role === 'bar_staff') return "Who's working the bar?"
  if (role === 'door_staff') return "Who's working the door?"
  return "Who's working security?"
}

function roleIcon(role: string) {
  if (role === 'sound_engineer') return '♪'
  if (role === 'bar_staff') return 'B'
  if (role === 'door_staff') return 'D'
  return 'S'
}

function normalizeRoleValue(role: string): ScheduleRole | '' {
  const normalized = role.toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_')
  if (normalized === 'sound' || normalized === 'sound_engineer' || normalized === 'engineer') return 'sound_engineer'
  if (normalized === 'bar' || normalized === 'bar_staff') return 'bar_staff'
  if (normalized === 'door' || normalized === 'door_staff') return 'door_staff'
  if (normalized === 'security') return 'security'
  return ''
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || '?'
}

function notifyScheduleChanged() {
  try {
    localStorage.setItem('rrs:schedule-updated', String(Date.now()))
  } catch {
    // Ignore browsers that block storage; the current page still refreshes directly.
  }
}

function monthValue(year: number, month: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

function isWeekLandingView() {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  return params.get('view') === 'week'
}

function monthName(value: string) {
  const [year, month] = value.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' })
}

function notifySessionKey() {
  if (typeof window === 'undefined') return 'rrs:schedule-notify-session'
  return `rrs:schedule-notify-session:${window.location.pathname}`
}

function freshNotifySession(): NotifySessionState {
  return {
    session_assignment_count: 0,
    notified_this_session: [],
    assigned_this_session: [],
  }
}

function parseNotifySession(raw: string | null): NotifySessionState {
  if (!raw) return freshNotifySession()
  try {
    const parsed = JSON.parse(raw) as Partial<NotifySessionState>
    return {
      session_assignment_count: Number.isInteger(parsed.session_assignment_count) ? parsed.session_assignment_count as number : 0,
      notified_this_session: Array.isArray(parsed.notified_this_session) ? parsed.notified_this_session.filter(Number.isInteger) : [],
      assigned_this_session: Array.isArray(parsed.assigned_this_session) ? parsed.assigned_this_session.filter(Number.isInteger) : [],
    }
  } catch {
    return freshNotifySession()
  }
}

function isBatchNotifyRole(role: string) {
  return role === 'bar_staff' || role === 'door_staff' || role === 'security'
}

function parseMonthParam(value: string | null) {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return null
  const [year, month] = value.split('-').map(Number)
  return { year, month: month - 1 }
}

function initialScheduleMonth() {
  const now = new Date()
  if (typeof window === 'undefined') return { month: now.getMonth(), year: now.getFullYear() }
  const params = new URLSearchParams(window.location.search)
  if (params.get('event') || params.get('view') === 'week') {
    const handoffMonth = parseMonthParam(params.get('month'))
    if (handoffMonth) return handoffMonth
  }
  return {
    month: now.getMonth(),
    year: now.getFullYear(),
  }
}

function eventDateValue(event: Event) {
  return new Date(event.date.split('T')[0] + 'T12:00:00')
}

function startOfWeek(date: Date) {
  const value = new Date(date)
  value.setHours(0, 0, 0, 0)
  value.setDate(value.getDate() - value.getDay())
  return value
}

function addDays(date: Date, days: number) {
  const value = new Date(date)
  value.setDate(value.getDate() + days)
  return value
}

function dateRangeLabel(start: Date, endExclusive: Date) {
  const end = addDays(endExclusive, -1)
  return `${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}

async function fetchJson<T>(url: string, fallback: T, init?: RequestInit): Promise<T> {
  try {
    const response = await fetch(url, init)
    if (!response.ok) return fallback
    return await response.json() as T
  } catch {
    return fallback
  }
}

type StandingRuleLite = {
  id: number
  staff_id: number
  role: string
  day_of_week: number
  active_from: string | null
  active_until: string | null
}

function greetingFor(date: Date) {
  const hour = date.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export default function SchedulePage() {
  const initialMonth = initialScheduleMonth()
  const initialMonthSet = useRef(false)
  const [month, setMonth] = useState(initialMonth.month)
  const [year, setYear]   = useState(initialMonth.year)
  const [focusedEventId, setFocusedEventId] = useState<number | null>(null)
  const [scheduleLayout] = useState<'month' | 'week'>(() => isWeekLandingView() ? 'week' : 'month')
  const [viewMode, setViewMode] = useState<'role' | 'team'>('role')
  const [events, setEvents]           = useState<Event[]>([])
  const [staff, setStaff]             = useState<Staff[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [shiftRequests, setShiftRequests] = useState<ShiftRequest[]>([])
  const [coverageRequests, setCoverageRequests] = useState<CoverageRequest[]>([])
  const [reminderPreview, setReminderPreview] = useState<ReminderPreview>({ upcoming: [], recently_sent: [] })
  const [scheduleActivity, setScheduleActivity] = useState<ScheduleActivity[]>([])
  const [standingBanner, setStandingBanner] = useState<StandingBanner | null>(null)
  const [standingRules, setStandingRules] = useState<StandingRuleLite[]>([])
  const [defaultRoles, setDefaultRoles] = useState<ScheduleRole[]>(['sound_engineer'])
  const [reminderHoursBefore, setReminderHoursBefore] = useState(24)
  const [batchNotifyThreshold, setBatchNotifyThreshold] = useState(5)
  const [eventSource, setEventSource] = useState<VenueSettings['event_source']>(undefined)
  const [calendarSyncMessage, setCalendarSyncMessage] = useState('')
  const [calendarReconnectNeeded, setCalendarReconnectNeeded] = useState(false)
  const [saving, setSaving] = useState<Record<string, boolean>>({})
  const [selectedEvents, setSelectedEvents] = useState<number[]>([])
  const [bulkRole, setBulkRole] = useState<ScheduleRole>('sound_engineer')
  const [bulkStaffId, setBulkStaffId] = useState('')
  const [bulkSaving, setBulkSaving] = useState(false)
  const [emailPreview, setEmailPreview] = useState<ReminderEmailPreview | null>(null)
  const [emailPreviewLoading, setEmailPreviewLoading] = useState<number | null>(null)
  const { showToast } = useToast()
  const confirmAction = useConfirm()
  const [exportOpen, setExportOpen] = useState(false)
  const [expandedRoles, setExpandedRoles] = useState<string[]>([])
  const [expandedWeekSections, setExpandedWeekSections] = useState<string[]>(['current'])
  const [assignmentTarget, setAssignmentTarget] = useState<AssignmentTarget | null>(null)
  const [multiAssignTarget, setMultiAssignTarget] = useState<MultiAssignTarget | null>(null)
  const [roleFlowTarget, setRoleFlowTarget] = useState<RoleFlowTarget | null>(null)
  const [notifySelectedStaff, setNotifySelectedStaff] = useState(() =>
    typeof window === 'undefined' ? true : window.localStorage.getItem('rrs_notify_pref') !== 'off'
  )
  const [notifySession, setNotifySession] = useState<NotifySessionState>(() => freshNotifySession())
  const [batchNotifyOpen, setBatchNotifyOpen] = useState(false)
  const [batchNotifyDismissed, setBatchNotifyDismissed] = useState(false)
  const [batchNotifySelectedIds, setBatchNotifySelectedIds] = useState<number[]>([])
  const [batchNotifySending, setBatchNotifySending] = useState(false)
  const [batchNotifyReceipts, setBatchNotifyReceipts] = useState<BatchNotifyReceipt[] | null>(null)
  const [recurringFlowRole, setRecurringFlowRole] = useState<RecurringRole | null>(null)
  const [recurringFlowStaffId, setRecurringFlowStaffId] = useState<number | null>(null)
  const [postAssignStandingPrompt, setPostAssignStandingPrompt] = useState<PostAssignStandingPrompt | null>(null)
  const [pendingRemovals, setPendingRemovals] = useState<Record<number, PendingAssignmentRemoval>>({})
  const [staffSearch, setStaffSearch] = useState('')
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null)
  const [sentRemindersOpen, setSentRemindersOpen] = useState(false)
  const [venueName, setVenueName] = useState('')
  const [checklistCelebrating, setChecklistCelebrating] = useState(false)
  const [monthCelebrating, setMonthCelebrating] = useState(false)
  const [sealBrokenReason, setSealBrokenReason] = useState<string | null>(null)
  const [checklistHidden, setChecklistHidden] = useState(true)
  const [managerFirstName, setManagerFirstName] = useState('')
  const [showWelcome, setShowWelcome] = useState(false)
  const autoSyncedMonths = useRef(new Set<string>())

  const reconnectGoogleCalendar = useCallback(() => {
    const returnTo = `/schedule?month=${monthValue(year, month)}`
    window.location.href = `/api/integrations/google/connect?returnTo=${encodeURIComponent(returnTo)}`
  }, [month, year])
  const removalTimers = useRef<Record<number, number>>({})

  const [dataLoaded, setDataLoaded] = useState(false)

  const load = useCallback(async () => {
    const [ev, st, as, settings, requests, coverage, reminders, activity, rules] = await Promise.all([
      fetchJson<unknown>('/api/events', [], { cache: 'no-store' }),
      fetchJson<unknown>('/api/staff', [], { cache: 'no-store' }),
      fetchJson<unknown>('/api/assignments', [], { cache: 'no-store' }),
      fetchJson<VenueSettings | null>('/api/venue-settings', null),
      fetchJson<unknown>('/api/shift-requests', [], { cache: 'no-store' }),
      fetchJson<unknown>('/api/coverage-requests', [], { cache: 'no-store' }),
      fetchJson<Partial<ReminderPreview>>('/api/reminders/preview', { upcoming: [], recently_sent: [] }, { cache: 'no-store' }),
      fetchJson<unknown>('/api/schedule-activity', [], { cache: 'no-store' }),
      fetchJson<unknown>('/api/standing-assignments', [], { cache: 'no-store' }),
    ])
    setEvents(Array.isArray(ev) ? ev : [])
    setDataLoaded(true)
    setStaff(Array.isArray(st) ? st : [])
    setAssignments(Array.isArray(as) ? as : [])
    setShiftRequests(Array.isArray(requests) ? requests : [])
    setCoverageRequests(Array.isArray(coverage) ? coverage : [])
    setReminderPreview({
      upcoming: Array.isArray(reminders?.upcoming) ? reminders.upcoming : [],
      recently_sent: Array.isArray(reminders?.recently_sent) ? reminders.recently_sent : [],
    })
    setScheduleActivity(Array.isArray(activity) ? activity as ScheduleActivity[] : [])
    setStandingRules(Array.isArray(rules) ? rules as StandingRuleLite[] : [])
    const roles = normalizeRoleList(settings?.default_shift_roles) as ScheduleRole[]
    const nextRoles: ScheduleRole[] = roles.length ? roles : ['sound_engineer']
    setDefaultRoles(nextRoles)
    setReminderHoursBefore(Number.isInteger(settings?.reminder_hours_before) ? settings?.reminder_hours_before as number : 24)
    setBatchNotifyThreshold(Number.isInteger(settings?.batch_notify_threshold) ? settings?.batch_notify_threshold as number : 5)
    setEventSource(settings?.event_source ?? null)
    setBulkRole(current => nextRoles.includes(current) ? current : nextRoles[0])
  }, [])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    fetch('/api/me')
      .then(r => r.json())
      .then(data => {
        if (data.name) setVenueName(data.name)
        if (data.contactName) setManagerFirstName(String(data.contactName).trim().split(/\s+/)[0])
        if (!data.isAdmin && data.welcome_seen_at === null && data.venueSlug) setShowWelcome(true)
      })
      .catch(() => {})
  }, [])

  function dismissWelcome() {
    setShowWelcome(false)
    fetch('/api/me/welcome-seen', { method: 'POST' }).catch(() => {})
  }

  const checklistSteps = [
    { key: 'shows', label: 'Add your shows', done: events.length > 0 },
    { key: 'staff', label: 'Add your staff', done: staff.length > 0 },
    { key: 'assign', label: 'Assign someone to a shift', done: assignments.length > 0 },
    { key: 'notify', label: 'Send everyone their shifts', done: assignments.some(a => a.notification_sent) },
  ]
  const checklistDoneCount = checklistSteps.filter(step => step.done).length
  const checklistComplete = checklistDoneCount === checklistSteps.length

  useEffect(() => {
    if (!dataLoaded) return
    const storageKey = 'rrs_first_schedule_checklist'
    const seenBefore = window.localStorage.getItem(storageKey)
    if (checklistComplete) {
      if (seenBefore === 'in_progress') {
        window.localStorage.setItem(storageKey, 'done')
        setChecklistHidden(true)
        setChecklistCelebrating(true)
      } else {
        if (!seenBefore) window.localStorage.setItem(storageKey, 'done')
        setChecklistHidden(true)
      }
      return
    }
    window.localStorage.setItem(storageKey, 'in_progress')
    setChecklistHidden(false)
  }, [dataLoaded, checklistComplete])

  function goToEventsPage() {
    window.location.assign(window.location.pathname.replace(/\/schedule\/?$/, '/events'))
  }

  function goToStaffPage() {
    window.location.assign(window.location.pathname.replace(/\/schedule\/?$/, '/staff'))
  }

  useEffect(() => {
    const timers = removalTimers.current
    return () => {
      Object.values(timers).forEach(timer => window.clearTimeout(timer))
    }
  }, [])

  useEffect(() => {
    const next = freshNotifySession()
    setNotifySession(next)
    try {
      sessionStorage.setItem(notifySessionKey(), JSON.stringify(next))
    } catch {
      // Session tracking is best-effort if storage is unavailable.
    }
  }, [])

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem('rrs:standing-assignment-banner')
      if (!raw) return
      const parsed = JSON.parse(raw) as StandingBanner
      if (parsed?.id && parsed.assignedCount > 0) setStandingBanner(parsed)
    } catch {
      // Ignore malformed one-time banner state.
    }
  }, [])

  useEffect(() => {
    if (eventSource !== null) return
    const parts = window.location.pathname.split('/').filter(Boolean)
    const prefix = parts[0] === 'schedule' ? '' : `/${parts[0]}`
    window.location.replace(`${prefix}/onboarding`)
  }, [eventSource])

  useEffect(() => {
    if (initialMonthSet.current || !events.length) return
    const params = new URLSearchParams(window.location.search)
    if (params.get('event')) {
      initialMonthSet.current = true
      return
    }
    if (params.get('view') === 'week' && params.get('month')) {
      initialMonthSet.current = true
      return
    }

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const firstUpcomingEvent = [...events]
      .filter(event => eventDateValue(event) >= today)
      .sort((a, b) => eventDateValue(a).getTime() - eventDateValue(b).getTime())[0]

    if (firstUpcomingEvent) {
      const targetDate = eventDateValue(firstUpcomingEvent)
      setMonth(targetDate.getMonth())
      setYear(targetDate.getFullYear())
      const nextParams = new URLSearchParams(window.location.search)
      nextParams.set('month', monthValue(targetDate.getFullYear(), targetDate.getMonth()))
      window.history.replaceState({}, '', `${window.location.pathname}?${nextParams.toString()}`)
    }

    initialMonthSet.current = true
  }, [events])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const eventId = Number(params.get('event'))
    if (Number.isInteger(eventId)) setFocusedEventId(eventId)
  }, [])

  useEffect(() => {
    if (!focusedEventId || !events.length) return
    const focused = events.find(event => event.id === focusedEventId)
    if (!focused) return
    const focusedDate = new Date(focused.date.split('T')[0] + 'T12:00:00')
    setMonth(focusedDate.getMonth())
    setYear(focusedDate.getFullYear())
    const params = new URLSearchParams(window.location.search)
    params.set('month', monthValue(focusedDate.getFullYear(), focusedDate.getMonth()))
    params.set('event', String(focusedEventId))
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`)
  }, [focusedEventId, events])

  useEffect(() => {
    const refresh = () => { load() }
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') load()
    }
    const refreshFromOtherTab = (event: StorageEvent) => {
      if (event.key === 'rrs:schedule-updated') load()
    }

    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('storage', refreshFromOtherTab)

    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('storage', refreshFromOtherTab)
    }
  }, [load])

  const monthEvents = events.filter(e => {
    if (!isStaffableEvent(e)) return false
    const d = new Date(e.date.split('T')[0] + 'T12:00:00')
    return d.getMonth() === month && d.getFullYear() === year
  }).sort((a, b) => a.date.localeCompare(b.date))

  const assignmentFor = (eventId: number, role: string) =>
    assignments.find(a => a.event_id === eventId && a.role === role)

  const assignmentsFor = (eventId: number, role: string) =>
    assignments.filter(a => a.event_id === eventId && a.role === role)

  const barAssignmentsFor = (eventId: number, subRole: BarSubRole) =>
    assignmentsFor(eventId, 'bar_staff').filter(a => {
      const assignmentSubRole = normalizeBarSubRole(a.sub_role)
      if (assignmentSubRole) return assignmentSubRole === subRole
      const member = staff.find(item => item.id === a.staff_id)
      return normalizeBarSubRole(member?.sub_role) === subRole
    })

  const barSubRoleRows: Array<{ subRole: BarSubRole; label: string; assignLabel: string }> = [
    { subRole: 'bartender', label: 'Bartender', assignLabel: 'Assign bartender' },
    { subRole: 'bar_back', label: 'Bar Back', assignLabel: 'Assign bar back' },
  ]

  const pendingRequestsFor = (eventId: number, role: string) =>
    shiftRequests.filter(req => req.shift_id === eventId && req.role === role && req.status === 'requested')

  const staffingRolesFor = (event: Event) => {
    if (event.staffing_roles !== null && event.staffing_roles !== undefined) {
      return filterActiveRoles(event.staffing_roles, defaultRoles) as ScheduleRole[]
    }
    return normalizeRoleList(defaultRoles) as ScheduleRole[]
  }

  const staffableMonthEvents = monthEvents.filter(ev => staffingRolesFor(ev).length > 0)
  const availableRoleValues = Array.from(new Set(staffableMonthEvents.flatMap(ev => staffingRolesFor(ev))))
  const enabledRoleOptions = activeRoleOptions(defaultRoles)
  const scheduleRoles = enabledRoleOptions.filter(role => availableRoleValues.includes(role.value))
  const roleOptions = scheduleRoles.length ? scheduleRoles : enabledRoleOptions
  const roleFocusedEvents = staffableMonthEvents.filter(ev => staffingRolesFor(ev).includes(bulkRole))
  const roleHasNoRows = viewMode === 'role' && !focusedEventId && roleFocusedEvents.length === 0 && staffableMonthEvents.length > 0
  const activeViewMode = roleHasNoRows ? 'team' : viewMode
  const visibleEvents = focusedEventId
    ? monthEvents.filter(ev => ev.id === focusedEventId && staffingRolesFor(ev).length > 0)
    : activeViewMode === 'role'
      ? roleFocusedEvents
      : staffableMonthEvents

  async function markNotAShow(event: Event) {
    try {
      const res = await fetch(`/api/events/${event.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden_from_staffing: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not remove this from staffing')
      await load()
      notifyScheduleChanged()
      showToast(`${event.name} removed from staffing.`)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not remove this from staffing', { variant: 'error' })
    }
  }

  function updateNotifySession(staffId: number, notified: boolean) {
    setNotifySession(current => {
      const fromStorage = typeof window === 'undefined' ? current : parseNotifySession(sessionStorage.getItem(notifySessionKey()))
      const next: NotifySessionState = {
        session_assignment_count: fromStorage.session_assignment_count + 1,
        notified_this_session: notified
          ? Array.from(new Set([...fromStorage.notified_this_session, staffId]))
          : fromStorage.notified_this_session,
        assigned_this_session: Array.from(new Set([...fromStorage.assigned_this_session, staffId])),
      }
      try {
        sessionStorage.setItem(notifySessionKey(), JSON.stringify(next))
      } catch {
        // Session tracking is best-effort if storage is unavailable.
      }
      return next
    })
    setBatchNotifyDismissed(false)
  }

  function trackMultiAssignNotification(staffId: number, notified: boolean) {
    if (!staffId) return
    updateNotifySession(staffId, notified)
  }

  const syncGoogleMonth = useCallback(async (targetMonth: string, options: { force?: boolean } = {}) => {
    if (eventSource !== 'google_calendar') return
    if (!options.force && autoSyncedMonths.current.has(targetMonth)) return
    autoSyncedMonths.current.add(targetMonth)

    const label = monthName(targetMonth)
    try {
      const status = await fetchJson<GoogleSyncStatus | null>(
        '/api/integrations/google/status',
        null,
        { cache: 'no-store' }
      )
      if (!status?.connected || !status.connection?.selected_calendar_id) return
      setCalendarReconnectNeeded(false)
      const alreadySynced = status.synced_months?.some(item => item.month_value === targetMonth)
      if (alreadySynced && !options.force) return

      setCalendarSyncMessage(`Syncing ${label} events...`)
      const res = await fetch('/api/integrations/google/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'quick', window: 'current_month', month: targetMonth }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const message = data.error || `Could not sync ${label}`
        const error = new Error(message)
        if (googleNeedsReconnect(message)) {
          error.name = 'GoogleReconnectRequired'
        }
        throw error
      }
      await load()
      setCalendarSyncMessage(`${label} synced`)
      setTimeout(() => setCalendarSyncMessage(''), 2400)
    } catch (error) {
      autoSyncedMonths.current.delete(targetMonth)
      setCalendarSyncMessage('')
      if (error instanceof Error && error.name === 'GoogleReconnectRequired') {
        setCalendarReconnectNeeded(true)
        showToast('Google Calendar needs to be reconnected before syncing.', {
          variant: 'warning',
          action: { label: 'Reconnect', onClick: reconnectGoogleCalendar },
        })
        return
      }
      showToast(error instanceof Error ? error.message : `Couldn't sync ${label}`, {
        variant: 'error',
        action: { label: 'Retry', onClick: () => { void syncGoogleMonth(targetMonth, { force: true }) } },
      })
    }
  }, [eventSource, load, reconnectGoogleCalendar, showToast])

  useEffect(() => {
    if (eventSource !== 'google_calendar') return
    void syncGoogleMonth(monthValue(year, month))
  }, [eventSource, month, year, syncGoogleMonth])

  async function openReminderEmailPreview(activityId: number) {
    setEmailPreviewLoading(activityId)
    try {
      const res = await fetch(`/api/reminders/preview/${activityId}`)
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || 'Could not load reminder email preview')
      setEmailPreview(data)
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not load reminder email preview', { variant: 'error' })
    } finally {
      setEmailPreviewLoading(null)
    }
  }

  useEffect(() => {
    if (roleOptions.length && !roleOptions.some(role => role.value === bulkRole)) {
      setBulkRole(roleOptions[0].value)
      setBulkStaffId('')
      setSelectedEvents([])
    }
  }, [bulkRole, roleOptions])

  async function assign(eventId: number, staffId: number, role: string, notifyStaff = false, subRole?: BarSubRole | null, replaceAssignmentId?: number | null) {
    const key = `${eventId}:${role}:${subRole || 'role'}`
    setSaving(s => ({ ...s, [key]: true }))
    try {
      const res = await fetch('/api/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_id: eventId,
          staff_id: staffId,
          role,
          sub_role: subRole || undefined,
          replace_assignment_id: replaceAssignmentId || undefined,
          notify: notifyStaff,
        }),
      })
      const data = await res.json().catch(() => ({})) as (Assignment & { email_status?: 'sent' | 'off' | 'failed'; error?: string })
      if (!res.ok) throw new Error(data.error || 'Could not assign staff.')
      const ev = events.find(e => e.id === eventId)
      const st = staff.find(s => s.id === staffId)
      await load()
      notifyScheduleChanged()
      if (isBatchNotifyRole(role)) updateNotifySession(staffId, notifyStaff && data.email_status === 'sent')
      const emailNote = notifyStaff
        ? data.email_status === 'sent'
          ? ' Email sent.'
          : data.email_status === 'failed'
            ? ' Email failed.'
            : ' Email notifications are off.'
        : ' No email sent.'
      const assignmentLabel = role === 'bar_staff' && subRole ? displayBarSubRole(subRole) : roleLabel(role)
      showToast(`${st?.name} assigned as ${assignmentLabel} for ${ev?.name}.${emailNote}`)
    } finally {
      setSaving(s => ({ ...s, [key]: false }))
    }
  }

  async function notifyAssignmentNow(assignment: Assignment) {
    const key = `notify:${assignment.id}`
    setSaving(s => ({ ...s, [key]: true }))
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
      const data: { error?: string; email_status?: 'sent' | 'off' | 'failed' } = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not notify staff.', { variant: 'error' })
        return
      }
      await load()
      notifyScheduleChanged()
      const name = assignment.staff_name || staff.find(item => item.id === assignment.staff_id)?.name || 'Staff'
      if (data.email_status === 'sent') showToast(`Notified ${name}.`)
      else if (data.email_status === 'failed') showToast(`Could not notify ${name}.`, { variant: 'error' })
      else showToast('Email notifications are off.', { variant: 'warning' })
    } finally {
      setSaving(s => ({ ...s, [key]: false }))
    }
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
  }

  function undoRemoveAssignment(assignmentId: number) {
    const timer = removalTimers.current[assignmentId]
    if (timer) window.clearTimeout(timer)
    delete removalTimers.current[assignmentId]
    setPendingRemovals(current => {
      const next = { ...current }
      delete next[assignmentId]
      return next
    })
  }

  function openPickerAssignmentModal(event: Event, role: ScheduleRole, subRole?: BarSubRole | null, replaceAssignmentId?: number | null) {
    setAssignmentTarget({ event, role, subRole: subRole || null, replaceAssignmentId: replaceAssignmentId || null })
    setSelectedStaffId(null)
    setStaffSearch('')
  }

  function renderRemoveControl(
    assignment: Assignment,
    className = styles.removeAssignmentLink,
    swapTarget?: { event: Event; role: ScheduleRole; subRole?: BarSubRole | null }
  ) {
    if (pendingRemovals[assignment.id]) {
      return (
        <span className={styles.removedUndo}>
          Removed. <button type="button" onClick={() => undoRemoveAssignment(assignment.id)}>Undo?</button>
        </span>
      )
    }
    if (assignment.standing_assignment_id && swapTarget) {
      return (
        <button
          type="button"
          className={className}
          onClick={() => openPickerAssignmentModal(swapTarget.event, swapTarget.role, swapTarget.subRole || null, assignment.id)}
        >
          Swap
        </button>
      )
    }
    return (
      <button type="button" className={className} onClick={() => beginRemoveAssignment(assignment)}>
        Remove
      </button>
    )
  }

  async function reviewRequest(requestId: number, status: 'approved' | 'declined') {
    setSaving(s => ({ ...s, [`request:${requestId}`]: true }))
    try {
      const res = await fetch('/api/shift-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_id: requestId, status }),
      })
      const data: { error?: string; email_status?: 'sent' | 'off' | 'failed' } = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Request update failed', { variant: 'error' })
        return
      }
      await load()
      notifyScheduleChanged()
      const emailNote =
        status === 'approved'
          ? data.email_status === 'sent' ? ' Email sent.' : data.email_status === 'failed' ? ' Email failed.' : ' Email notifications off.'
          : ''
      showToast(status === 'approved' ? `Request approved.${emailNote}` : 'Request declined.')
    } finally {
      setSaving(s => ({ ...s, [`request:${requestId}`]: false }))
    }
  }

  async function bulkReviewRequests(requestIds: number[], status: 'approved' | 'declined') {
    if (!requestIds.length) return
    const key = `requests:${requestIds.join(',')}`
    setSaving(s => ({ ...s, [key]: true }))
    try {
      const res = await fetch('/api/shift-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request_ids: requestIds, status }),
      })
      const data: {
        error?: string
        approved?: number
        updated?: number
        conflicts?: number
        emails_sent?: number
        email_status?: 'sent' | 'off' | 'failed'
      } = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Request update failed', { variant: 'error' })
        return
      }
      await load()
      notifyScheduleChanged()
      if (status === 'declined') {
        showToast(`${data.updated || requestIds.length} request${(data.updated || requestIds.length) === 1 ? '' : 's'} declined.`)
        return
      }
      const emailNote =
        data.email_status === 'sent' ? ` One email sent.` :
        data.email_status === 'failed' ? ' Email failed.' :
        ' Email notifications off.'
      showToast(`Approved ${data.approved || 0} shift${(data.approved || 0) === 1 ? '' : 's'}.${data.conflicts ? ` ${data.conflicts} skipped.` : ''}${emailNote}`)
    } finally {
      setSaving(s => ({ ...s, [key]: false }))
    }
  }

  async function approveCoverage(requestId: number, volunteerStaffId: number) {
    const key = `coverage:${requestId}:${volunteerStaffId}`
    setSaving(s => ({ ...s, [key]: true }))
    try {
      const res = await fetch('/api/coverage-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coverage_request_id: requestId, volunteer_staff_id: volunteerStaffId }),
      })
      const data: { error?: string; emails_sent?: number } = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Coverage approval failed', { variant: 'error' })
        return
      }
      await load()
      notifyScheduleChanged()
      showToast(`Coverage approved. ${data.emails_sent || 0} email${(data.emails_sent || 0) === 1 ? '' : 's'} sent.`)
    } finally {
      setSaving(s => ({ ...s, [key]: false }))
    }
  }

  function toggleEvent(eventId: number) {
    setSelectedEvents(current =>
      current.includes(eventId)
        ? current.filter(id => id !== eventId)
        : [...current, eventId]
    )
  }

  function toggleAllMonthEvents() {
    const openEventIds = openEvents.map(ev => ev.id)
    const allOpenSelected = openEventIds.length > 0 && openEventIds.every(id => selectedEvents.includes(id))
    if (allOpenSelected) {
      setSelectedEvents(current => current.filter(id => !openEventIds.includes(id)))
    } else {
      setSelectedEvents(current => Array.from(new Set([...current, ...openEventIds])))
    }
  }

  function stageAssignment(eventId: number, staffId: number, role: string) {
    const normalizedRole = normalizeRoleValue(role)
    if (!normalizedRole) return
    setBulkRole(normalizedRole)
    setBulkStaffId(String(staffId))
    setSelectedEvents(current => current.includes(eventId) ? current : [...current, eventId])
    const st = staff.find(s => s.id === staffId)
    showToast(`${st?.name || 'Staff'} selected. Click Assign & Notify to save and email.`, { variant: 'info' })
  }

  async function bulkAssign() {
    const selectedOpenEventIds = selectedEvents.filter(id => openEvents.some(event => event.id === id))
    if (!selectedOpenEventIds.length || !bulkStaffId) return
    setBulkSaving(true)
    try {
      const res = await fetch('/api/assignments/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_ids: selectedOpenEventIds,
          staff_id: parseInt(bulkStaffId),
          role: bulkRole,
        }),
      })
      const data: {
        error?: string
        assigned?: number
        duplicates?: number
        conflicts?: number
        notified?: number
        email_status?: 'sent' | 'off' | 'failed'
      } = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Bulk assignment failed', { variant: 'error' })
        return
      }
      await load()
      notifyScheduleChanged()
      setSelectedEvents([])
      setBulkStaffId('')
      const emailNote =
        data.email_status === 'sent' ? ` Email sent for ${data.notified || 0} shift${(data.notified || 0) === 1 ? '' : 's'}.` :
        data.email_status === 'failed' ? ' Email failed.' :
        ' No email sent.'
      showToast(`Assign & Notify: ${data.assigned || 0} newly assigned, ${data.duplicates || 0} already assigned, ${data.conflicts || 0} conflicts.${emailNote}`)
    } finally {
      setBulkSaving(false)
    }
  }

  function exportCSV() {
    const rows = [
      ['Date', 'Event', ...defaultRoles.map(roleLabel), 'Time', 'Notes'],
      ...monthEvents.map(ev => {
        const assigned = defaultRoles.map(role => {
          const a = assignmentFor(ev.id, role)
          return a ? staff.find(s => s.id === a.staff_id)?.name || '' : ''
        })
        return [fmtDate(ev.date), ev.name, ...assigned, fmtTime(ev.time), ev.notes || '']
      })
    ]
    const csv = rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'schedule-' + MONTHS[month] + '-' + String(year) + '.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  function exportSoundCSV() {
    const soundEvents = monthEvents.filter(ev => staffingRolesFor(ev).includes('sound_engineer'))
    if (!soundEvents.length) {
      showToast('No sound engineer shifts for this month.', { variant: 'warning' })
      return
    }
    const title = `${venueName ? venueName + ' ' : ''}Sound Calendar ${MONTHS[month]} ${year}`
    const rows = [
      [title],
      [],
      ['Date', 'Event', 'Sound Engineer'],
      ...soundEvents.map(ev => {
        const soundAssignment = assignmentFor(ev.id, 'sound_engineer')
        const soundPerson = soundAssignment ? staff.find(s => s.id === soundAssignment.staff_id)?.name || 'Pending' : 'Pending'
        return [fmtDate(ev.date), ev.name, soundPerson]
      })
    ]
    const csv = rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  function moveToMonth(nextMonth: number, nextYear: number, options: { keepFocusedEvent?: boolean } = {}) {
    setMonth(nextMonth)
    setYear(nextYear)
    if (!options.keepFocusedEvent) setFocusedEventId(null)
    const params = new URLSearchParams(window.location.search)
    params.set('month', monthValue(nextYear, nextMonth))
    if (!options.keepFocusedEvent) params.delete('event')
    window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`)
  }

  const prevMonth = () => {
    if (month === 0) moveToMonth(11, year - 1)
    else moveToMonth(month - 1, year)
  }
  const nextMonth = () => {
    if (month === 11) moveToMonth(0, year + 1)
    else moveToMonth(month + 1, year)
  }
  const goToday = () => {
    const today = new Date()
    moveToMonth(today.getMonth(), today.getFullYear())
  }

  function openEventDetails(eventId: number) {
    const parts = window.location.pathname.split('/').filter(Boolean)
    const venuePrefix = parts.length && parts[0] !== 'schedule' ? `/${parts[0]}` : ''
    window.location.href = `${venuePrefix}/events?month=${encodeURIComponent(monthValue(year, month))}&event=${eventId}`
  }

  function createEvent() {
    const parts = window.location.pathname.split('/').filter(Boolean)
    const venuePrefix = parts.length && parts[0] !== 'schedule' ? `/${parts[0]}` : ''
    window.location.href = `${venuePrefix}/events?create=1`
  }

  function connectGoogleCalendar() {
    const parts = window.location.pathname.split('/').filter(Boolean)
    const venuePrefix = parts.length && parts[0] !== 'schedule' ? `/${parts[0]}` : ''
    window.location.href = `/api/integrations/google/connect?returnTo=${encodeURIComponent(`${venuePrefix}/onboarding`)}`
  }

  const selectedRoleStaff = staff.filter(s => s.role === bulkRole || (bulkRole === 'sound_engineer' && s.role === 'sound engineer'))
  const bulkStaff = selectedRoleStaff
  const focusedEvent = focusedEventId ? events.find(event => event.id === focusedEventId) : null
  const displayRolesFor = (event: Event) => activeViewMode === 'role' ? [bulkRole] : staffingRolesFor(event)
  const openEvents = visibleEvents.filter(event =>
    displayRolesFor(event).some(role => !assignmentFor(event.id, role))
  )
  const assignedEvents = visibleEvents.filter(event =>
    displayRolesFor(event).some(role => assignmentFor(event.id, role))
  )
  const fullTeamEvents = focusedEventId
    ? monthEvents.filter(ev => ev.id === focusedEventId && staffingRolesFor(ev).length > 0)
    : staffableMonthEvents
  const monthShiftSlots = staffableMonthEvents.flatMap(event =>
    staffingRolesFor(event).map(role => ({ event, role }))
  )
  const monthAssignedShiftCount = monthShiftSlots.filter(({ event, role }) => assignmentFor(event.id, role)).length
  const monthOpenShiftCount = monthShiftSlots.length - monthAssignedShiftCount
  const staffingPercentage = monthShiftSlots.length
    ? Math.round((monthAssignedShiftCount / monthShiftSlots.length) * 100)
    : 100
  const selectedOpenCount = selectedEvents.filter(id => openEvents.some(event => event.id === id)).length
  const selectedOpenEventIds = selectedEvents.filter(id => openEvents.some(event => event.id === id))
  const openShiftCount = openEvents.reduce(
    (total, event) => total + displayRolesFor(event).filter(role => !assignmentFor(event.id, role)).length,
    0
  )
  const assignedShiftCount = assignedEvents.reduce(
    (total, event) => total + displayRolesFor(event).filter(role => assignmentFor(event.id, role)).length,
    0
  )
  const calendarFirstDay = new Date(year, month, 1)
  const calendarDaysInMonth = new Date(year, month + 1, 0).getDate()
  const calendarLeadDays = calendarFirstDay.getDay()
  const calendarSlotCount = Math.ceil((calendarLeadDays + calendarDaysInMonth) / 7) * 7
  const calendarSlots = Array.from({ length: calendarSlotCount }, (_, index) => {
    const day = index - calendarLeadDays + 1
    return day >= 1 && day <= calendarDaysInMonth ? day : null
  })
  const eventsByDate = monthEvents.reduce((groups, event) => {
    const key = event.date.split('T')[0]
    const current = groups.get(key) || []
    current.push(event)
    groups.set(key, current)
    return groups
  }, new Map<string, Event[]>())
  const recentStaffingActivity = [...scheduleActivity]
    .filter((activity, index, sorted) =>
      sorted.findIndex(item => item.activity_type === activity.activity_type && item.message === activity.message) === index
    )
    .slice(0, 5)

  const roleCards: RoleCard[] = (() => {
    const buildCard = (
      roleItem: { value: ScheduleRole; label: string },
      options?: { key?: string; subRole?: BarSubRole; label?: string; noun?: string; assignLabel?: string; icon?: string }
    ): RoleCard => {
      const shifts = staffableMonthEvents
        .filter(event => staffingRolesFor(event).includes(roleItem.value))
        .map(event => {
          const assignment = options?.subRole
            ? barAssignmentsFor(event.id, options.subRole)[0]
            : assignmentFor(event.id, roleItem.value)
          return { event, assignment }
        })
      const assignedCount = shifts.filter(shift => Boolean(shift.assignment)).length
      const openShifts = shifts.filter(shift => !shift.assignment)
      const assignedShifts = shifts.filter((shift): shift is { event: Event; assignment: Assignment } => Boolean(shift.assignment))
      return {
        key: options?.key || roleItem.value,
        role: roleItem.value,
        subRole: options?.subRole || null,
        label: options?.label || roleItem.label,
        icon: options?.icon || roleIcon(roleItem.value),
        noun: options?.noun || roleSentenceNoun(roleItem.value),
        assignLabel: options?.assignLabel || assignRoleLabel(roleItem.value),
        openCount: openShifts.length,
        assignedCount,
        totalCount: shifts.length,
        openShifts,
        assignedShifts,
        allSet: shifts.length > 0 && openShifts.length === 0,
      }
    }
    const cards = enabledRoleOptions.flatMap(roleItem => {
      if (roleItem.value !== 'bar_staff') return [buildCard(roleItem)]
      return [
        buildCard(roleItem, {
          key: 'bar_staff:bartender',
          subRole: 'bartender',
          label: 'Bartender',
          noun: 'bartender',
          assignLabel: 'Assign bartender',
          icon: 'B',
        }),
        buildCard(roleItem, {
          key: 'bar_staff:bar_back',
          subRole: 'bar_back',
          label: 'Bar Back',
          noun: 'bar back',
          assignLabel: 'Assign bar back',
          icon: 'BB',
        }),
      ]
    }).filter(card => card.totalCount > 0 || defaultRoles.includes(card.role))

    return cards.sort((a, b) => {
      if (a.openCount !== b.openCount) return b.openCount - a.openCount
      if (a.allSet !== b.allSet) return a.allSet ? 1 : -1
      if (a.role === 'sound_engineer') return 1
      if (b.role === 'sound_engineer') return -1
      return a.label.localeCompare(b.label)
    })
  })()

  const weekSections = (() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const currentStart = startOfWeek(today)
    const currentEnd = addDays(currentStart, 7)
    const nextStart = currentEnd
    const nextEnd = addDays(nextStart, 7)
    const sorted = [...monthEvents].sort((a, b) => eventDateValue(a).getTime() - eventDateValue(b).getTime())
    return [
      {
        key: 'current',
        title: 'Current week',
        subtitle: dateRangeLabel(currentStart, currentEnd),
        events: sorted.filter(event => {
          const date = eventDateValue(event)
          return date >= currentStart && date < currentEnd
        }),
      },
      {
        key: 'next',
        title: 'Next week',
        subtitle: dateRangeLabel(nextStart, nextEnd),
        events: sorted.filter(event => {
          const date = eventDateValue(event)
          return date >= nextStart && date < nextEnd
        }),
      },
      {
        key: 'rest',
        title: 'Rest of month',
        subtitle: fmtMonthTitle(year, month),
        events: sorted.filter(event => {
          const date = eventDateValue(event)
          return date >= nextEnd
        }),
      },
    ]
  })()

  const mostUrgentRole = roleCards.find(card => card.openCount > 0)?.key ?? roleCards[0]?.key

  useEffect(() => {
    if (!assignmentTarget) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAssignmentTarget(null)
        setSelectedStaffId(null)
        setStaffSearch('')
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [assignmentTarget])

  const leadRoleNames = roleCards.filter(card => card.openCount > 0).slice(0, 2).map(card => card.label)
  const leadSentence = leadRoleNames.length >= 2
    ? `${leadRoleNames[0]} and ${leadRoleNames[1]} still need people for most of this month's shows.`
    : leadRoleNames.length === 1
      ? `${leadRoleNames[0]} still needs the most attention this month.`
      : 'Every required role is covered for this month.'
  const soundCard = roleCards.find(card => card.role === 'sound_engineer')
  const securityCard = roleCards.find(card => card.role === 'security')
  const leadSubtext = monthOpenShiftCount === 0
    ? 'Nothing is missing right now. Keep an eye on changes as new shows come in.'
    : [
        soundCard?.allSet ? 'Sound is all set - every show has a sound engineer.' : soundCard?.openCount ? `Sound still needs ${soundCard.openCount} ${soundCard.openCount === 1 ? 'show' : 'shows'} covered.` : '',
        securityCard?.openCount ? 'Security is getting there.' : securityCard?.allSet ? 'Security is covered.' : '',
      ].filter(Boolean).join(' ')
  const monthProgress = Math.max(0.05, Math.min(1, (new Date().getDate() / new Date(year, month + 1, 0).getDate())))
  const expectedCovered = Math.round(monthShiftSlots.length * monthProgress)
  const behindText = monthShiftSlots.length === 0
    ? 'No staffing pattern yet.'
    : monthAssignedShiftCount >= expectedCovered
      ? "You're on pace for this point in the month."
      : "You're a bit behind for this point in the month."
  const behindSubtext = monthShiftSlots.length === 0
    ? 'Turn on roles for events when you are ready to staff them.'
    : monthAssignedShiftCount >= expectedCovered
      ? 'Coverage is keeping up with the calendar.'
      : `Usually about ${expectedCovered || 1} shift${expectedCovered === 1 ? '' : 's'} would be covered by now.`

  function eventStartDate(event: Event) {
    const day = event.date.split('T')[0]
    return new Date(`${day}T${event.time || '09:00:00'}`)
  }

  function reminderCutoff(event: Event) {
    const start = eventStartDate(event)
    return new Date(start.getTime() - reminderHoursBefore * 60 * 60 * 1000)
  }

  const lateAssignments = assignments
    .filter(assignment => {
      const event = events.find(item => item.id === assignment.event_id)
      if (!event) return false
      return new Date(assignment.created_at) > reminderCutoff(event)
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 3)

  function toggleRole(roleKey: string) {
    setExpandedRoles(current =>
      current.includes(roleKey)
        ? current.filter(item => item !== roleKey)
        : [roleKey]
    )
  }

  function toggleWeekSection(section: string) {
    setExpandedWeekSections(current =>
      current.includes(section)
        ? current.filter(item => item !== section)
        : [...current, section]
    )
  }

  function openAssignmentModal(event: Event, role: ScheduleRole) {
    if (role === 'bar_staff' || role === 'door_staff') {
      setRoleFlowTarget({ role, eventId: event.id })
      return
    }
    setMultiAssignTarget({ role, eventId: event.id })
  }

  function openRoleMultiAssign(role: ScheduleRole) {
    if (role === 'bar_staff' || role === 'door_staff') {
      setRoleFlowTarget({ role, eventId: null })
      return
    }
    setMultiAssignTarget({ role, eventId: null })
  }

  function assignRoleLabel(role: ScheduleRole) {
    if (role === 'sound_engineer') return 'Assign sound'
    return `Assign ${roleShortLabel(role).toLowerCase()}`
  }

  async function confirmAssignment() {
    if (!assignmentTarget || !selectedStaffId) return
    const assignedStaffId = selectedStaffId
    const assignedRole = assignmentTarget.role
    try {
      await assign(
        assignmentTarget.event.id,
        assignedStaffId,
        assignedRole,
        notifySelectedStaff,
        assignmentTarget.subRole,
        assignmentTarget.replaceAssignmentId
      )
      setAssignmentTarget(null)
      setSelectedStaffId(null)
      setStaffSearch('')
      if (assignedRole === 'bar_staff' || assignedRole === 'door_staff' || assignedRole === 'security') {
        window.setTimeout(() => {
          setRecurringFlowStaffId(assignedStaffId)
          setRecurringFlowRole(assignedRole)
        }, 0)
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not assign staff.', { variant: 'error' })
    }
  }

  const modalStaff = assignmentTarget ? staff
    .filter(member => normalizeRoleValue(member.role) === assignmentTarget.role)
    .filter(member => !assignmentTarget.subRole || normalizeBarSubRole(member.sub_role) === assignmentTarget.subRole)
    .filter(member => member.name.toLowerCase().includes(staffSearch.toLowerCase().trim()))
  : []

  const modalUnavailableIds = new Set(assignmentTarget ? shiftRequests
    .filter(request =>
      request.shift_id === assignmentTarget.event.id &&
      request.role === assignmentTarget.role &&
      request.status === 'declined'
    )
    .map(request => request.staff_id)
  : [])

  const modalBusyIds = new Set(assignmentTarget ? assignments
    .filter(assignment => {
      const event = events.find(item => item.id === assignment.event_id)
      if (!event || assignment.event_id === assignmentTarget.event.id) return false
      return event.date.split('T')[0] === assignmentTarget.event.date.split('T')[0]
    })
    .map(assignment => assignment.staff_id)
  : [])

  const modalAlreadyAssignedIds = new Set(assignmentTarget ? assignments
    .filter(assignment =>
      assignment.event_id === assignmentTarget.event.id &&
      assignment.role === assignmentTarget.role &&
      assignment.id !== assignmentTarget.replaceAssignmentId
    )
    .map(assignment => assignment.staff_id)
  : [])

  const modalRegularIds = new Set(
    assignmentTarget
      ? standingRules
          .filter(rule => rule.role === assignmentTarget.role
            && ruleMatchesDate(rule, assignmentTarget.event.date.slice(0, 10), eventDateValue(assignmentTarget.event).getDay()))
          .map(rule => rule.staff_id)
      : []
  )
  const availableModalStaffAll = modalStaff.filter(member => !modalUnavailableIds.has(member.id) && !modalBusyIds.has(member.id) && !modalAlreadyAssignedIds.has(member.id))
  const regularModalStaff = availableModalStaffAll.filter(member => modalRegularIds.has(member.id))
  const availableModalStaff = availableModalStaffAll.filter(member => !modalRegularIds.has(member.id))
  const busyModalStaff = modalStaff.filter(member => !modalUnavailableIds.has(member.id) && (modalBusyIds.has(member.id) || modalAlreadyAssignedIds.has(member.id)))
  const unavailableModalStaff = modalStaff.filter(member => modalUnavailableIds.has(member.id))
  const canSetRecurringFromModal = assignmentTarget &&
    assignmentTarget.role !== 'sound_engineer' &&
    availableModalStaffAll.length === 0 &&
    modalStaff.length > 0

  function humanReminderTime(value: string) {
    const due = new Date(value)
    if (Number.isNaN(due.getTime())) return 'Upcoming'
    const diff = due.getTime() - Date.now()
    const days = Math.ceil(diff / (24 * 60 * 60 * 1000))
    if (days <= 1) return 'Tomorrow'
    return `In ${days} days`
  }

  const selectedModalStaff = selectedStaffId ? staff.find(member => member.id === selectedStaffId) : null

  const batchNotifiedIds = new Set(notifySession.notified_this_session)
  const batchCandidateIds = notifySession.assigned_this_session.filter(id => !batchNotifiedIds.has(id))
  const todayForBatch = new Date()
  todayForBatch.setHours(0, 0, 0, 0)
  const batchNotifyStaff: BatchNotifyStaff[] = batchCandidateIds
    .map(staffId => {
      const member = staff.find(item => item.id === staffId)
      if (!member) return null
      const shifts = assignments
        .filter(assignment => assignment.staff_id === staffId && isBatchNotifyRole(assignment.role) && defaultRoles.includes(assignment.role as ScheduleRole))
        .map(assignment => {
          const event = events.find(item => item.id === assignment.event_id)
          return event ? { assignment, event } : null
        })
        .filter((item): item is { assignment: Assignment; event: Event } => Boolean(item))
        .filter(({ event }) => {
          const eventDate = eventDateValue(event)
          return eventDate.getFullYear() === year &&
            eventDate.getMonth() === month &&
            eventDate >= todayForBatch
        })
        .sort((a, b) => `${a.event.date} ${a.event.time || ''}`.localeCompare(`${b.event.date} ${b.event.time || ''}`))
      return shifts.length ? { staff: member, shifts } : null
    })
    .filter((item): item is BatchNotifyStaff => Boolean(item))
  const showBatchNotifyBanner =
    notifySession.session_assignment_count >= batchNotifyThreshold &&
    batchNotifyStaff.length > 0 &&
    !batchNotifyDismissed &&
    !focusedEventId &&
    !assignmentTarget &&
    multiAssignTarget === null &&
    !batchNotifyOpen

  function toggleBatchStaff(staffId: number) {
    setBatchNotifySelectedIds(current =>
      current.includes(staffId)
        ? current.filter(id => id !== staffId)
        : [...current, staffId]
    )
  }

  function openBatchNotifyModal() {
    setBatchNotifyReceipts(null)
    setBatchNotifySelectedIds(batchNotifyStaff.map(item => item.staff.id))
    setBatchNotifyOpen(true)
  }

  async function sendBatchNotifications() {
    const selectedIds = batchNotifySelectedIds.filter(id => batchNotifyStaff.some(item => item.staff.id === id))
    if (!selectedIds.length) return
    setBatchNotifySending(true)
    try {
      const res = await fetch('/api/assignments/batch-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staff_ids: selectedIds,
          month: monthValue(year, month),
        }),
      })
      const data: { error?: string; recipients?: BatchNotifyReceipt[]; sent_count?: number } = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not send schedules')
      const receipts = data.recipients || []
      setBatchNotifyReceipts(receipts)
      setNotifySession(current => {
        const sentIds = receipts
          .filter(receipt => receipt.email_status === 'sent')
          .map(receipt => receipt.staff_id)
        const next: NotifySessionState = {
          ...current,
          notified_this_session: Array.from(new Set([...current.notified_this_session, ...sentIds])),
        }
        try {
          sessionStorage.setItem(notifySessionKey(), JSON.stringify(next))
        } catch {
          // Session tracking is best-effort if storage is unavailable.
        }
        return next
      })
      await load()
      notifyScheduleChanged()
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not send schedules', { variant: 'error' })
    } finally {
      setBatchNotifySending(false)
    }
  }

  function calendarStatus(event: Event) {
    const roles = staffingRolesFor(event)
    if (!roles.length) return 'inactive'
    const assignedCount = roles.filter(role => assignmentFor(event.id, role)).length
    if (assignedCount === roles.length) return 'staffed'
    if (assignedCount > 0) return 'partial'
    return 'open'
  }

  function calendarStatusClass(event: Event) {
    const status = calendarStatus(event)
    if (status === 'staffed') return styles.calendarEventStaffed
    if (status === 'partial') return styles.calendarEventPartial
    if (status === 'open') return styles.calendarEventOpen
    return styles.calendarEventInactive
  }

  const visibleEventIds = new Set(visibleEvents.map(event => event.id))
  const requestGroups = Array.from(
    shiftRequests
      .filter(request =>
        request.status === 'requested' &&
        visibleEventIds.has(request.shift_id) &&
        (activeViewMode === 'team' || request.role === bulkRole)
      )
      .reduce((groups, request) => {
        const key = `${request.staff_id}:${request.role}`
        const existing = groups.get(key) || {
          key,
          staffName: request.staff_name,
          role: request.role,
          requests: [] as ShiftRequest[],
        }
        existing.requests.push(request)
        groups.set(key, existing)
        return groups
      }, new Map<string, { key: string; staffName: string; role: string; requests: ShiftRequest[] }>())
      .values()
  )
  const openCoverageRequests = coverageRequests.filter(request =>
    request.status === 'coverage_needed' &&
    visibleEventIds.has(request.event_id) &&
    (activeViewMode === 'team' || request.role === bulkRole)
  )

  const monthEventIdSet = new Set(monthEvents.map(ev => ev.id))
  const monthAssignmentsForMeter = assignments.filter(a => monthEventIdSet.has(a.event_id))
  const unnotifiedAssignmentCount = monthAssignmentsForMeter.filter(a => !a.notification_sent).length
  const readyShowCount = monthEvents.filter(ev => {
    const roles = staffingRolesFor(ev)
    return roles.every(role => assignmentFor(ev.id, role))
  }).length
  const monthIsLockedIn = monthEvents.length > 0
    && monthOpenShiftCount === 0
    && unnotifiedAssignmentCount === 0
    && openCoverageRequests.length === 0
  const monthLockKey = `rrs_month_lock:${venueName || 'venue'}:${monthValue(year, month)}`
  const sealBreakReason = openCoverageRequests.length > 0
    ? `${openCoverageRequests.length} coverage request${openCoverageRequests.length === 1 ? '' : 's'} reopened a shift.`
    : monthOpenShiftCount > 0
      ? `${monthOpenShiftCount} role${monthOpenShiftCount === 1 ? '' : 's'} opened back up.`
      : unnotifiedAssignmentCount > 0
        ? `${unnotifiedAssignmentCount} ${unnotifiedAssignmentCount === 1 ? 'person hasn\u2019t' : 'people haven\u2019t'} been notified of a change.`
        : ''

  useEffect(() => {
    if (!dataLoaded || typeof window === 'undefined') return
    const prev = window.localStorage.getItem(monthLockKey)
    if (monthIsLockedIn) {
      setSealBrokenReason(null)
      if (prev !== 'celebrated') {
        window.localStorage.setItem(monthLockKey, 'celebrated')
        setMonthCelebrating(true)
      }
    } else {
      setSealBrokenReason(prev === 'celebrated' ? (sealBreakReason || 'Something needs your attention.') : null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataLoaded, monthIsLockedIn, monthLockKey, sealBreakReason])

  function ruleMatchesDate(rule: StandingRuleLite, dateStr: string, dow: number) {
    if (rule.day_of_week !== dow) return false
    if (rule.active_from && rule.active_from.slice(0, 10) > dateStr) return false
    if (rule.active_until && rule.active_until.slice(0, 10) < dateStr) return false
    return true
  }

  const todayDateStr = (() => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  })()
  const regularFillableCount = monthEvents.reduce((total, ev) => {
    const dateStr = ev.date.slice(0, 10)
    if (dateStr < todayDateStr) return total
    const dow = eventDateValue(ev).getDay()
    let count = 0
    for (const role of staffingRolesFor(ev)) {
      if (role !== 'bar_staff' && role !== 'door_staff' && role !== 'security') continue
      if (assignmentFor(ev.id, role)) continue
      if (standingRules.some(rule => rule.role === role && ruleMatchesDate(rule, dateStr, dow))) count += 1
    }
    return total + count
  }, 0)

  async function applyRegularsToMonth() {
    const confirmed = await confirmAction({
      title: 'Apply recurring shifts to this month?',
      body: `Recurring shifts can fill up to ${regularFillableCount} open shift${regularFillableCount === 1 ? '' : 's'} in ${fmtMonthTitle(year, month)}.`,
      detail: 'Existing assignments are never changed. Staff are not emailed until you send schedules.',
      confirmLabel: 'Apply recurring shifts',
      footer: <a href="/standing-assignments">See recurring shifts</a>,
      tone: 'primary',
    })
    if (!confirmed) return
    const res = await fetch('/api/standing-assignments/apply-month', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: monthValue(year, month) }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not apply recurring shifts', { variant: 'error' })
      return
    }
    showToast(`Recurring shifts applied to ${data.assigned || 0} shift${(data.assigned || 0) === 1 ? '' : 's'}.${data.skipped ? ` ${data.skipped} skipped.` : ''}`)
    await load()
  }

  async function copyLastWeek() {
    const weekStartDate = startOfWeek(new Date())
    const weekStartStr = `${weekStartDate.getFullYear()}-${String(weekStartDate.getMonth() + 1).padStart(2, '0')}-${String(weekStartDate.getDate()).padStart(2, '0')}`
    const confirmed = await confirmAction({
      title: 'Copy last week onto this week?',
      body: 'People who worked a night last week are assigned to the same night and role this week.',
      detail: 'Only open slots are filled — nothing gets replaced. Staff are not emailed until you send schedules.',
      confirmLabel: 'Copy Last Week',
      tone: 'primary',
    })
    if (!confirmed) return
    const res = await fetch('/api/assignments/copy-last-week', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ week_start: weekStartStr }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not copy last week', { variant: 'error' })
      return
    }
    showToast(data.copied
      ? `Copied ${data.copied} assignment${data.copied === 1 ? '' : 's'} from last week.`
      : 'Nothing to copy — matching slots are already covered.', data.copied ? undefined : { variant: 'info' })
    await load()
  }

  return (
    <>
      <Nav />
      <main className={styles.main}>
        {showWelcome && (
          <section className={styles.welcomeBanner}>
            <div>
              <strong>Welcome to your command center{venueName ? `, ${venueName}` : ''}.</strong>
              <p>This is where you staff every show. Open roles are grouped by type below, reminders send on their own, and anything that needs you shows up here first.</p>
            </div>
            <button type="button" className={styles.welcomeDismiss} onClick={dismissWelcome}>Got it</button>
          </section>
        )}
        {dataLoaded && !checklistHidden && !checklistComplete && (
          <section className={styles.checklistCard} aria-label="First schedule setup">
            <div className={styles.checklistHead}>
              <strong>Get your first schedule out</strong>
              <span>{checklistDoneCount} of {checklistSteps.length}</span>
            </div>
            <ol className={styles.checklistSteps}>
              {checklistSteps.map((step, index) => {
                const isNext = !step.done && checklistSteps.slice(0, index).every(prev => prev.done)
                return (
                  <li key={step.key} className={step.done ? styles.checklistDone : isNext ? styles.checklistNext : ''}>
                    <span className={styles.checklistMark} aria-hidden="true">{step.done ? '✓' : index + 1}</span>
                    <span className={styles.checklistLabel}>{step.label}</span>
                    {isNext && step.key === 'shows' && (
                      <button type="button" className={styles.checklistAction} onClick={goToEventsPage}>Add shows →</button>
                    )}
                    {isNext && step.key === 'staff' && (
                      <button type="button" className={styles.checklistAction} onClick={goToStaffPage}>Add staff →</button>
                    )}
                    {isNext && step.key === 'assign' && (
                      <button
                        type="button"
                        className={styles.checklistAction}
                        onClick={() => {
                          if (mostUrgentRole) {
                            setExpandedRoles([mostUrgentRole])
                            document.getElementById(`role-${mostUrgentRole.replace(/[^a-z0-9_-]/gi, '-')}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }
                        }}
                      >
                        Open roles →
                      </button>
                    )}
                    {isNext && step.key === 'notify' && (
                      <button type="button" className={styles.checklistAction} onClick={() => setBatchNotifyOpen(true)}>Send schedules →</button>
                    )}
                  </li>
                )
              })}
            </ol>
          </section>
        )}

        {checklistCelebrating && (
          <section className={styles.checklistCelebration} role="status">
            <AppLogo className={styles.celebrationMark} imageClassName={styles.celebrationLogoImage} alt="" />
            <div>
              <strong>Your first schedule is out.</strong>
              <p>Shows staffed, team notified. From here the app keeps watch — reminders send on their own, and anything that needs you shows up above.</p>
            </div>
            <button type="button" className={styles.checklistAction} onClick={() => setChecklistCelebrating(false)}>Done</button>
          </section>
        )}

        <div className={styles.scheduleTopbar}>
          <div className={styles.monthNav}>
            <button className={styles.monthButton} onClick={prevMonth} aria-label="Previous month">‹</button>
            <button className={styles.monthButton} onClick={nextMonth} aria-label="Next month">›</button>
            <h1 className={styles.monthTitle}>{fmtMonthTitle(year, month)}</h1>
          </div>
          <div className={styles.headerActions}>
            {calendarSyncMessage && <span className={styles.syncNotice}>{calendarSyncMessage}</span>}
            {eventSource === 'google_calendar' && (
              <button
                className={styles.quietButton}
                onClick={() => syncGoogleMonth(monthValue(year, month), { force: true })}
              >
                Sync Calendar
              </button>
            )}
            {scheduleLayout === 'week' && monthEvents.length > 0 && (
              <button type="button" className={styles.quietButton} onClick={copyLastWeek}>
                Copy last week
              </button>
            )}
            {monthEvents.length > 0 && (
              <div className={styles.exportWrap}>
                <button type="button" className={styles.quietButton} onClick={() => setExportOpen(value => !value)}>
                  Export ▾
                </button>
                {exportOpen && (
                  <div className={styles.exportMenu}>
                    <button type="button" onClick={() => { setExportOpen(false); exportSoundCSV() }}>
                      <strong>Export Sound CSV</strong>
                      <span>Sound engineer shifts only</span>
                    </button>
                    <button type="button" onClick={() => { setExportOpen(false); exportCSV() }}>
                      <strong>Export all staff CSV</strong>
                      <span>Every assigned shift this month</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {calendarReconnectNeeded && (
          <section className={styles.calendarReconnectNotice} role="status">
            <div>
              <strong>Reconnect Google Calendar</strong>
              <p>Your calendar connection expired. Reconnect once, then August and future months can sync again.</p>
            </div>
            <button type="button" onClick={reconnectGoogleCalendar}>Reconnect Google</button>
          </section>
        )}

        {monthCelebrating && (
          <section className={styles.monthCelebration} role="status">
            <span className={styles.monthCelebrationMark} aria-hidden="true">🎸</span>
            <div>
              <strong>{fmtMonthTitle(year, month)} is locked in.</strong>
              <p>
                {monthEvents.length} show{monthEvents.length === 1 ? '' : 's'} staffed and everyone notified.
                From here the app keeps watch — if a shift reopens or a change lands, it shows up right here.
              </p>
            </div>
            <button type="button" className={styles.meterChipAccent} onClick={() => setMonthCelebrating(false)}>Done</button>
          </section>
        )}

        {dataLoaded && sealBrokenReason && !monthCelebrating && (
          <section className={styles.sealBroken} aria-label="Month needs attention">
            <div>
              <strong>{fmtMonthTitle(year, month)} needs attention</strong>
              <p>{sealBrokenReason}</p>
            </div>
            <button
              type="button"
              className={styles.meterChip}
              onClick={() => {
                if (openCoverageRequests.length > 0) {
                  document.getElementById('coverage-requests')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                } else if (unnotifiedAssignmentCount > 0) {
                  setBatchNotifyOpen(true)
                } else if (mostUrgentRole) {
                  setExpandedRoles([mostUrgentRole])
                  document.getElementById(`role-${mostUrgentRole.replace(/[^a-z0-9_-]/gi, '-')}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
              }}
            >
              Fix it
            </button>
          </section>
        )}

        {dataLoaded && (
          <section className={styles.monthMeter} aria-label="Month staffing status">
            <div className={styles.monthMeterTop}>
              <p className={styles.managerStatus}>
                <span className={styles.greeting}>{greetingFor(new Date())}{(managerFirstName || venueName) ? `, ${managerFirstName || venueName}` : ''}.</span>{' '}
                {monthEvents.length === 0
                  ? 'No shows scheduled yet this month.'
                  : `${readyShowCount} of ${monthEvents.length} show${monthEvents.length === 1 ? '' : 's'} fully staffed.`}
              </p>
              {monthEvents.length > 0 && monthOpenShiftCount === 0 && unnotifiedAssignmentCount === 0 && openCoverageRequests.length === 0 && (
                <span className={styles.monthMeterDone}>Month locked in ✓</span>
              )}
            </div>
            {monthEvents.length > 0 && (
              <div className={styles.monthMeterTrack}>
                <div
                  className={monthOpenShiftCount === 0 ? styles.monthMeterFillDone : styles.monthMeterFill}
                  style={{ width: `${Math.round((readyShowCount / monthEvents.length) * 100)}%` }}
                />
              </div>
            )}
            {(monthOpenShiftCount > 0 || unnotifiedAssignmentCount > 0 || openCoverageRequests.length > 0) && (
              <div className={styles.monthMeterChips}>
                {regularFillableCount > 0 && (
                  <button type="button" className={styles.meterChipAccent} onClick={applyRegularsToMonth}>
                    Regulars can fill {regularFillableCount} shift{regularFillableCount === 1 ? '' : 's'} — Apply
                  </button>
                )}
                {monthOpenShiftCount > 0 && (
                  <button
                    type="button"
                    className={styles.meterChip}
                    onClick={() => {
                      if (mostUrgentRole) {
                        setExpandedRoles([mostUrgentRole])
                        document.getElementById(`role-${mostUrgentRole.replace(/[^a-z0-9_-]/gi, '-')}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }
                    }}
                  >
                    {monthOpenShiftCount} role{monthOpenShiftCount === 1 ? '' : 's'} still open
                  </button>
                )}
                {unnotifiedAssignmentCount > 0 && (
                  <button type="button" className={styles.meterChip} onClick={() => setBatchNotifyOpen(true)}>
                    {unnotifiedAssignmentCount} {unnotifiedAssignmentCount === 1 ? 'person' : 'people'} not notified yet
                  </button>
                )}
                {openCoverageRequests.length > 0 && (
                  <button
                    type="button"
                    className={styles.meterChip}
                    onClick={() => document.getElementById('coverage-requests')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  >
                    {openCoverageRequests.length} coverage request{openCoverageRequests.length === 1 ? '' : 's'}
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {!dataLoaded ? (
          <div className="skeleton-stack" aria-hidden="true">
            {[0, 1, 2].map(i => (
              <div key={i} className="skeleton-card">
                <div className="skeleton skeleton-line skeleton-line-wide" />
                <div className="skeleton skeleton-line skeleton-line-mid" />
                <div className="skeleton skeleton-line skeleton-line-narrow" />
              </div>
            ))}
          </div>
        ) : monthEvents.length === 0 && eventSource !== 'google_calendar' ? (
          <section className={styles.emptySchedule}>
            <h2>No shows yet.</h2>
            <p>Add your first event to get started.</p>
            <button type="button" className={styles.leadCta} onClick={createEvent}>+ Add event</button>
          </section>
        ) : (
          <>
            {standingBanner && (
              <section className={styles.standingBanner}>
                <p>
                  <strong>{standingBanner.staffName}</strong> has been added to {standingBanner.assignedCount} upcoming {standingBanner.dayText} show{standingBanner.assignedCount === 1 ? '' : 's'}.
                  {' '}You can change any of them without affecting their recurring schedule.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStandingBanner(null)
                    try {
                      sessionStorage.removeItem('rrs:standing-assignment-banner')
                    } catch {
                      // Ignore storage restrictions.
                    }
                  }}
                >
                  Dismiss
                </button>
              </section>
            )}
            {showBatchNotifyBanner && (
              <section className={styles.notifyBanner}>
                <div className={styles.bannerIcon}>✉</div>
                <div className={styles.bannerText}>
                  <strong>You&apos;ve made {notifySession.session_assignment_count} assignments today — want to send everyone their schedule?</strong>
                  <p>Each person gets one email covering all their upcoming shifts. No one gets spammed.</p>
                  <span>
                    {batchNotifyStaff.map(item => `${item.staff.name} (${item.shifts.length} shift${item.shifts.length === 1 ? '' : 's'})`).join(' · ')}
                  </span>
                </div>
                <button type="button" className={styles.bannerCta} onClick={openBatchNotifyModal}>Send schedules</button>
                <button type="button" className={styles.bannerDismiss} onClick={() => setBatchNotifyDismissed(true)}>Later</button>
              </section>
            )}
            <section className={monthOpenShiftCount ? styles.leadPanel : `${styles.leadPanel} ${styles.leadPanelGood}`}>
              <div>
                <p className={styles.leadSentence}>{leadSentence}</p>
                <p className={styles.leadSub}>{leadSubtext}</p>
              </div>
              {monthOpenShiftCount > 0 && (
                <button
                  type="button"
                  className={styles.leadCta}
                  onClick={() => {
                    if (mostUrgentRole) setExpandedRoles(current => current.includes(mostUrgentRole) ? current : [mostUrgentRole, ...current])
                    document.getElementById(`role-${mostUrgentRole}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                  }}
                >
                  Show me who&apos;s missing
                </button>
              )}
            </section>

            <section className={styles.contextStrip} aria-label="Schedule context">
              <div className={styles.contextCard}>
                <strong>You have {monthEvents.length} shows this month.</strong>
              </div>
              <div className={styles.contextCard}>
                <strong>{monthAssignedShiftCount} shifts already have someone confirmed.</strong>
              </div>
              <div className={styles.contextCard}>
                <strong>{behindText}</strong>
                <span>{behindSubtext}</span>
              </div>
            </section>

            {scheduleLayout === 'week' ? (
              <section className={styles.weekStack} aria-label="Weekly schedule">
                <div className={styles.sectionLabel}>This month by week</div>
                {weekSections.map(section => {
                  const expanded = expandedWeekSections.includes(section.key)
                  return (
                    <article key={section.key} className={styles.weekSection}>
                      <button type="button" className={styles.weekHead} onClick={() => toggleWeekSection(section.key)}>
                        <span>
                          <strong>{section.title}</strong>
                          <em>{section.subtitle}</em>
                        </span>
                        <b>{section.events.length} show{section.events.length === 1 ? '' : 's'}</b>
                        <span className={`${styles.chevron} ${expanded ? styles.chevronOpen : ''}`}>⌄</span>
                      </button>
                      {expanded && (
                        <div className={styles.weekBody}>
                          {section.events.length ? section.events.map(event => {
                            const roles = staffingRolesFor(event)
                            const openRoleCount = roles.reduce((count, role) => {
                              if (role === 'bar_staff') {
                                return count + barSubRoleRows.filter(row => barAssignmentsFor(event.id, row.subRole).length === 0).length
                              }
                              return count + (assignmentFor(event.id, role) ? 0 : 1)
                            }, 0)
                            return (
                              <div key={`${section.key}:${event.id}`} className={styles.weekEvent}>
                                <div className={styles.weekEventMain}>
                                  <span className={styles.shiftDate}>{fmtShiftDate(event.date)}{event.time ? ` · ${fmtTime(event.time)}` : ''}</span>
                                  <strong>{event.name}</strong>
                                  <em>{openRoleCount ? `${openRoleCount} role${openRoleCount === 1 ? '' : 's'} open` : 'Fully staffed'}</em>
                                </div>
                                <div className={styles.weekRoles}>
                                  {roles.map(role => {
                                    if (role === 'bar_staff') {
                                      return (
                                        <div key={`${event.id}:bar_staff`} className={`${styles.weekRole} ${styles.weekRoleSplit}`}>
                                          <span className={styles.weekRoleTitle}>Bar</span>
                                          <div className={styles.weekSubRows}>
                                            {barSubRoleRows.map(row => {
                                              const assigned = barAssignmentsFor(event.id, row.subRole)
                                              return (
                                                <div key={`${event.id}:bar_staff:${row.subRole}`} className={`${styles.weekSubRole} ${assigned.length ? styles.weekRoleDone : styles.weekRoleOpen}`}>
                                                  <span>{row.label}</span>
                                                  <div className={styles.weekAssignedList}>
                                                    {assigned.map(assignment => (
                                                      <div key={assignment.id} className={styles.weekAssignedItem}>
                                                        <strong className={pendingRemovals[assignment.id] ? styles.removingText : undefined}>
                                                          {assignment.staff_name || staff.find(member => member.id === assignment.staff_id)?.name || 'Assigned'} ✓
                                                        </strong>
                                                        {renderRemoveControl(assignment, styles.removeAssignmentLink, { event, role: 'bar_staff', subRole: row.subRole })}
                                                      </div>
                                                    ))}
                                                    <button type="button" onClick={() => openPickerAssignmentModal(event, 'bar_staff', row.subRole)}>
                                                      {row.assignLabel}
                                                    </button>
                                                  </div>
                                                </div>
                                              )
                                            })}
                                          </div>
                                        </div>
                                      )
                                    }
                                    const assignment = assignmentFor(event.id, role)
                                    return (
                                      <div key={`${event.id}:${role}`} className={`${styles.weekRole} ${assignment ? styles.weekRoleDone : styles.weekRoleOpen}`}>
                                        <span>{roleShortLabel(role)}</span>
                                        {assignment ? (
                                          <>
                                            <strong className={pendingRemovals[assignment.id] ? styles.removingText : undefined}>
                                              {assignment.staff_name || staff.find(member => member.id === assignment.staff_id)?.name || 'Assigned'}
                                            </strong>
                                            {renderRemoveControl(assignment, styles.removeAssignmentLink, { event, role })}
                                          </>
                                        ) : (
                                          <button type="button" onClick={() => role === 'door_staff' ? openPickerAssignmentModal(event, role) : openAssignmentModal(event, role)}>
                                            {assignRoleLabel(role)}
                                          </button>
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                              </div>
                            )
                          }) : (
                            <div className={styles.inlineEmpty}>No shows in this section.</div>
                          )}
                        </div>
                      )}
                    </article>
                  )
                })}
              </section>
            ) : monthEvents.length > 0 && roleCards.length === 0 ? (
              <section className={styles.emptySchedule}>
                <h2>No roles turned on yet.</h2>
                <p>Turn on staffing roles from an event workspace when you are ready.</p>
                <button type="button" className={styles.quietButton} onClick={() => openEventDetails(monthEvents[0].id)}>Open first event</button>
              </section>
            ) : (
              <section className={styles.roleStack} aria-label="Role staffing status">
                <div className={styles.sectionLabel}>Roles that need the most help</div>
                {roleCards.map(card => {
                  const expanded = expandedRoles.includes(card.key)
                  const progress = card.totalCount ? Math.round((card.assignedCount / card.totalCount) * 100) : 0
                  const plain = card.totalCount === 0
                    ? `No ${card.label.toLowerCase()} shifts this month.`
                    : card.openCount === 0
                      ? `All set - every show has a ${card.noun}.`
                      : `${card.openCount} ${card.openCount === 1 ? 'show still needs' : 'shows still need'} a ${card.noun}.`
                  return (
                    <article
                      key={card.key}
                      id={`role-${card.key.replace(/[^a-z0-9_-]/gi, '-')}`}
                      className={`${styles.roleCard} ${card.openCount > 0 ? styles.roleCardOpen : styles.roleCardDone} ${card.role === 'sound_engineer' && card.allSet ? styles.roleCardQuiet : ''}`}
                    >
                      <button type="button" className={styles.roleHead} onClick={() => toggleRole(card.key)}>
                        <span className={`${styles.roleIcon} ${styles[`roleIcon_${card.role}`]}`}>{card.icon}</span>
                        <span className={styles.roleCopy}>
                          <strong>{card.label}</strong>
                          <em className={card.openCount ? styles.roleOpenText : styles.roleDoneText}>{plain}</em>
                          <span className={styles.progressRow}>
                            <span className={styles.progressTrack}><span className={card.openCount ? styles.progressWarn : styles.progressDone} style={{ width: `${progress}%` }} /></span>
                            <span>{card.assignedCount} of {card.totalCount} covered</span>
                          </span>
                        </span>
                        <span className={`${styles.chevron} ${expanded ? styles.chevronOpen : ''}`}>⌄</span>
                      </button>
                      {expanded && (
                        <div className={styles.roleBody}>
                          {card.openCount > 0 && !card.subRole && (
                            <button type="button" className={styles.roleBulkAssignButton} onClick={() => openRoleMultiAssign(card.role)}>
                              {card.assignLabel}
                            </button>
                          )}
                          {card.openShifts.length ? card.openShifts.map(({ event }) => {
                            const pending = pendingRequestsFor(event.id, card.role)
                            const standingSkip = (event.standing_assignment_skips || []).find(skip => skip.role === card.role)
                            return (
                              <div key={`${card.key}:${event.id}`} className={styles.shiftLine}>
                                <span className={styles.shiftDate}>{fmtShiftDate(event.date)}</span>
                                <span className={styles.shiftName}>{event.name}</span>
                                {standingSkip && (
                                  <span className={styles.skipPill} title={standingSkip.message}>
                                    {standingSkip.staff_name} can&apos;t make it
                                  </span>
                                )}
                                {pending.length > 0 && <span className={styles.pendingPill}>{pending.length} request{pending.length === 1 ? '' : 's'}</span>}
                                <button type="button" className={styles.notShowButton} onClick={() => markNotAShow(event)}>
                                  Not a show
                                </button>
                                <button
                                  type="button"
                                  className={styles.pickButton}
                                  onClick={() => card.subRole ? openPickerAssignmentModal(event, card.role, card.subRole) : openAssignmentModal(event, card.role)}
                                >
                                  {card.assignLabel}
                                </button>
                              </div>
                            )
                          }) : null}
                          {card.assignedShifts.length ? (
                            card.assignedShifts.map(({ event, assignment }) => (
                              <div key={`${card.key}:assigned:${event.id}`} className={`${styles.shiftLine} ${styles.assignedShiftLine} ${pendingRemovals[assignment.id] ? styles.assignmentRemoving : ''}`}>
                                <span className={styles.shiftDate}>{fmtShiftDate(event.date)}</span>
                                <span className={styles.shiftName}>{event.name}</span>
                                <span className={styles.assignedName}>✓ {assignment.staff_name || staff.find(member => member.id === assignment.staff_id)?.name || 'Assigned'}</span>
                                {renderRemoveControl(assignment, styles.removeAssignmentLink, { event, role: card.role, subRole: card.subRole })}
                              </div>
                            ))
                          ) : !card.openShifts.length ? (
                            <div className={styles.inlineEmpty}>No {card.label.toLowerCase()} shifts this month.</div>
                          ) : null}
                        </div>
                      )}
                    </article>
                  )
                })}
              </section>
            )}

            {openCoverageRequests.length > 0 && (
              <section id="coverage-requests" className={styles.secondarySection}>
                <div className={styles.sectionLabel}>Coverage requests</div>
                <div className={styles.activityList}>
                  {openCoverageRequests.map(request => (
                    <div key={request.id} className={styles.activityItem}>
                      <span>!</span>
                      <p><strong>{request.original_staff_name || 'Staff'}</strong> needs coverage for <strong>{request.event_name}</strong>.</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {requestGroups.length > 0 && (
              <section className={styles.secondarySection}>
                <div className={styles.sectionLabel}>Availability requests</div>
                <div className={styles.activityList}>
                  {requestGroups.map(group => {
                    const requestIds = group.requests.map(request => request.id)
                    const key = `requests:${requestIds.join(',')}`
                    return (
                      <div key={group.key} className={styles.requestLine}>
                        <p><strong>{group.staffName}</strong> wants {group.requests.length} {roleLabel(group.role)} shift{group.requests.length === 1 ? '' : 's'}.</p>
                        <button type="button" className={styles.approveBtn} disabled={saving[key]} onClick={() => bulkReviewRequests(requestIds, 'approved')}>Approve</button>
                        <button type="button" className={styles.declineBtn} disabled={saving[key]} onClick={() => bulkReviewRequests(requestIds, 'declined')}>Decline</button>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            <section className={styles.reminderQueue}>
              <div className={styles.sectionHeaderPlain}>
                <div>
                  <span className={styles.sectionLabel}>Reminder Queue</span>
                  <h2>Upcoming Reminders</h2>
                </div>
              </div>

              {lateAssignments.length > 0 && (
                <div className={styles.attentionList}>
                  {lateAssignments.map(assignment => {
                    const event = events.find(item => item.id === assignment.event_id)
                    const name = assignment.staff_name || staff.find(item => item.id === assignment.staff_id)?.name || 'Staff'
                    return (
                      <div key={`late-${assignment.id}`} className={styles.flagCard}>
                        <div>
                          <strong>{name} was added to {event?.name || 'a show'} after the reminder window already closed.</strong>
                          <p>The automatic reminder may not reach them. Send a one-off notification now.</p>
                        </div>
                        <button type="button" disabled={saving[`notify:${assignment.id}`]} onClick={() => notifyAssignmentNow(assignment)}>
                          {saving[`notify:${assignment.id}`] ? 'Sending...' : `Notify ${name.split(' ')[0]} now`}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}

              <div className={styles.reminderList}>
                {reminderPreview.upcoming.length ? reminderPreview.upcoming.slice(0, 8).map(item => {
                  const label = humanReminderTime(item.due_at)
                  const soon = label === 'Tomorrow' || item.is_due
                  return (
                    <div key={item.assignment_id} className={styles.reminderRow}>
                      <span className={`${styles.reminderDot} ${soon ? styles.reminderSoon : styles.reminderUpcoming}`} />
                      <div>
                        <p><strong>{item.staff_name}</strong> gets reminded about <strong>{item.event_name}</strong>{soon ? ' tomorrow morning' : ` ${label.toLowerCase()}`}.</p>
                        <small>{fmtShortDateTime(item.due_at)} · email</small>
                      </div>
                      <em className={soon ? styles.reminderStatusSoon : styles.reminderStatusUpcoming}>{item.is_due ? 'Due now' : label}</em>
                    </div>
                  )
                }) : (
                  <div className={styles.inlineEmpty}>No upcoming reminders found.</div>
                )}
              </div>

              <button type="button" className={styles.sentToggle} onClick={() => setSentRemindersOpen(value => !value)}>
                <span />{sentRemindersOpen ? 'Hide sent reminders ▴' : `Show ${reminderPreview.recently_sent.length} sent reminders ▾`}<span />
              </button>
              {sentRemindersOpen && (
                <div className={styles.sentList}>
                  {reminderPreview.recently_sent.length ? reminderPreview.recently_sent.map(item => (
                    <button
                      type="button"
                      key={item.id}
                      className={styles.sentRow}
                      onClick={() => openReminderEmailPreview(item.id)}
                      disabled={emailPreviewLoading === item.id}
                    >
                      <span className={`${styles.reminderDot} ${styles.reminderSent}`} />
                      <p>{item.message.replace(/^System:\s*/, '')}</p>
                      <em>{emailPreviewLoading === item.id ? 'Loading' : fmtShortDateTime(item.created_at)}</em>
                    </button>
                  )) : (
                    <div className={styles.inlineEmpty}>Reminder sends will appear here after they go out.</div>
                  )}
                </div>
              )}
            </section>

            <section className={styles.secondarySection}>
              <div className={styles.activityHeader}>
                <h2>Recent Changes</h2>
                <span>{recentStaffingActivity.length ? 'Latest changes' : 'No activity yet'}</span>
              </div>
              {recentStaffingActivity.length ? (
                <div className={styles.activityList}>
                  {recentStaffingActivity.map(activity => (
                    <div key={activity.id} className={styles.activityRow}>
                      <span>✓</span>
                      <p>{activity.message}</p>
                      <time>{fmtShortDateTime(activity.created_at)}</time>
                    </div>
                  ))}
                </div>
              ) : (
                <div className={styles.inlineEmpty}>Assignments will appear here after staffing changes.</div>
              )}
            </section>
          </>
        )}
      </main>
      {batchNotifyOpen && (
        <div className={styles.batchScrim} role="dialog" aria-modal="true" onMouseDown={event => {
          if (event.target === event.currentTarget) {
            setBatchNotifyOpen(false)
            setBatchNotifyReceipts(null)
          }
        }}>
          <div className={styles.batchModal}>
            {batchNotifyReceipts ? (
              <section className={styles.batchSuccess}>
                <div className={styles.batchSuccessIcon}>✉</div>
                <h2>Schedules sent.</h2>
                <p>Everyone got one email with their full upcoming schedule — no one got individual notifications.</p>
                <div className={styles.batchReceipts}>
                  {batchNotifyReceipts.map(receipt => (
                    <div key={receipt.staff_id} className={styles.batchReceiptRow}>
                      <span>✓</span>
                      <strong>{receipt.staff_name}</strong>
                      <em>
                        {receipt.shift_count} shift{receipt.shift_count === 1 ? '' : 's'}, {
                          receipt.email_status === 'sent' ? 'email sent' :
                          receipt.email_status === 'off' ? 'email off' :
                          'email failed'
                        }
                      </em>
                    </div>
                  ))}
                </div>
                <button type="button" className={styles.batchDoneButton} onClick={() => {
                  setBatchNotifyOpen(false)
                  setBatchNotifyReceipts(null)
                  setBatchNotifyDismissed(true)
                }}>
                  Done
                </button>
              </section>
            ) : (
              <>
                <header className={styles.batchHead}>
                  <div className={styles.batchTopbar}>
                    <span>Send schedules</span>
                    <button type="button" onClick={() => setBatchNotifyOpen(false)}>✕</button>
                  </div>
                  <h2>Send everyone their shifts</h2>
                  <p>Each person gets one email with all their upcoming assignments — not one email per show. Toggle anyone off if you want to notify them separately.</p>
                </header>
                <div className={styles.batchCards}>
                  {batchNotifyStaff.map(item => {
                    const included = batchNotifySelectedIds.includes(item.staff.id)
                    return (
                      <article key={item.staff.id} className={`${styles.batchCard} ${included ? '' : styles.batchCardExcluded}`}>
                        <button type="button" className={styles.batchCardHead} onClick={() => toggleBatchStaff(item.staff.id)}>
                          <span className={styles.batchAvatar}>{initials(item.staff.name)}</span>
                          <span className={styles.batchStaffInfo}>
                            <strong>{item.staff.name} <em>{roleShortLabel(item.staff.role)}</em></strong>
                            <small>{item.shifts.length} upcoming shift{item.shifts.length === 1 ? '' : 's'} · {fmtMonthTitle(year, month)}</small>
                          </span>
                          <span className={`${styles.batchToggle} ${included ? '' : styles.batchToggleOff}`} />
                        </button>
                        <div className={styles.batchShiftList}>
                          {item.shifts.map(({ assignment, event }) => (
                            <div key={assignment.id} className={styles.batchShiftItem}>
                              <span>{fmtShiftDate(event.date)}</span>
                              <strong>{event.name}{event.time ? ` · ${fmtTime(event.time)}` : ''}</strong>
                            </div>
                          ))}
                        </div>
                      </article>
                    )
                  })}
                </div>
                <footer className={styles.batchFooter}>
                  <button
                    type="button"
                    className={styles.batchSendButton}
                    disabled={batchNotifySending || batchNotifySelectedIds.length === 0}
                    onClick={sendBatchNotifications}
                  >
                    {batchNotifySending ? 'Sending...' : `Send ${batchNotifySelectedIds.length} schedule${batchNotifySelectedIds.length === 1 ? '' : 's'}`}
                  </button>
                  <button type="button" className={styles.batchCancelButton} onClick={() => setBatchNotifyOpen(false)}>Cancel</button>
                  <p>Each person gets one email. Shifts assigned today plus all upcoming shifts for the month.</p>
                </footer>
              </>
            )}
          </div>
        </div>
      )}
      {assignmentTarget && (
        <div className={styles.assignmentScrim} role="dialog" aria-modal="true" onMouseDown={event => {
          if (event.target === event.currentTarget) {
            setAssignmentTarget(null)
            setSelectedStaffId(null)
            setStaffSearch('')
          }
        }}>
          <div className={styles.assignmentModal}>
            <div className={styles.modalHead}>
              <div className={styles.modalTopbar}>
                <span>{(assignmentTarget.subRole ? displayBarSubRole(assignmentTarget.subRole) : roleLabel(assignmentTarget.role)).toUpperCase()} · {fmtModalDate(assignmentTarget.event.date)}</span>
                <button type="button" onClick={() => setAssignmentTarget(null)}>✕</button>
              </div>
              <h2>{assignmentTarget.subRole ? `Who's working ${displayBarSubRole(assignmentTarget.subRole).toLowerCase()}?` : roleQuestion(assignmentTarget.role)}</h2>
              <p>{assignmentTarget.event.name} · {fmtTime(assignmentTarget.event.time)}</p>
            </div>
            <input
              className={styles.modalSearch}
              value={staffSearch}
              onChange={event => setStaffSearch(event.target.value)}
              placeholder="Search by name..."
              autoFocus
            />
            <div className={styles.staffPickerList}>
              {regularModalStaff.length > 0 && (
                <>
                  <div className={styles.staffGroupLabel}>Regulars for this night</div>
                  {regularModalStaff.map(member => (
                    <button
                      type="button"
                      key={member.id}
                      className={`${styles.staffChoice} ${selectedStaffId === member.id ? styles.staffChoiceSelected : ''}`}
                      onClick={() => setSelectedStaffId(member.id)}
                    >
                      <span className={styles.avatar}>{initials(member.name)}</span>
                      <span><strong>{member.name}</strong><em className={styles.availableText}>Regular · usually works this night</em></span>
                      <b>✓</b>
                    </button>
                  ))}
                </>
              )}
              <div className={styles.staffGroupLabel}>Available this night</div>
              {availableModalStaff.length ? availableModalStaff.map(member => (
                <button
                  type="button"
                  key={member.id}
                  className={`${styles.staffChoice} ${selectedStaffId === member.id ? styles.staffChoiceSelected : ''}`}
                  onClick={() => setSelectedStaffId(member.id)}
                >
                  <span className={styles.avatar}>{initials(member.name)}</span>
                  <span><strong>{member.name}</strong><em className={styles.availableText}>{member.status === 'active' ? 'Available' : 'Profile not activated yet'} · works {(assignmentTarget.subRole ? displayBarSubRole(assignmentTarget.subRole) : roleShortLabel(assignmentTarget.role)).toLowerCase()}</em></span>
                  <b>✓</b>
                </button>
              )) : regularModalStaff.length === 0 ? <div className={styles.pickerEmpty}>No available {(assignmentTarget.subRole ? displayBarSubRole(assignmentTarget.subRole) : roleShortLabel(assignmentTarget.role)).toLowerCase()} staff found.</div> : null}

              {canSetRecurringFromModal && (
                <div className={styles.recurringNudge}>
                  <strong>Does someone usually cover this role?</strong>
                  <p>Set up a regular {roleShortLabel(assignmentTarget.role).toLowerCase()} schedule and RR Schedule can fill these shows automatically.</p>
                  <button type="button" onClick={() => setRecurringFlowRole(assignmentTarget.role as RecurringRole)}>
                    Set up a recurring {roleSentenceNoun(assignmentTarget.role)}
                  </button>
                </div>
              )}

              {busyModalStaff.length > 0 && <div className={styles.staffGroupLabel}>Might be busy</div>}
              {busyModalStaff.map(member => (
                <button
                  type="button"
                  key={member.id}
                  className={`${styles.staffChoice} ${styles.staffChoiceBusy} ${selectedStaffId === member.id ? styles.staffChoiceSelected : ''}`}
                  onClick={() => setSelectedStaffId(member.id)}
                >
                  <span className={styles.avatarWarn}>{initials(member.name)}</span>
                  <span><strong>{member.name}</strong><em className={styles.busyText}>Already has a shift that night</em></span>
                  <b>✓</b>
                </button>
              ))}

              {unavailableModalStaff.length > 0 && <div className={styles.staffGroupLabel}>Not available</div>}
              {unavailableModalStaff.map(member => (
                <div key={member.id} className={`${styles.staffChoice} ${styles.staffChoiceUnavailable}`}>
                  <span className={styles.avatarDim}>{initials(member.name)}</span>
                  <span><strong>{member.name}</strong><em className={styles.unavailableText}>Marked unavailable {fmtShiftDate(assignmentTarget.event.date)}</em></span>
                </div>
              ))}
            </div>
            <div className={styles.modalFooter}>
              <span>{selectedModalStaff ? <>Assigning <strong>{selectedModalStaff.name}</strong></> : 'No one selected yet'}</span>
              <button
                type="button"
                className={styles.confirmButton}
                disabled={!selectedStaffId || saving[`${assignmentTarget.event.id}:${assignmentTarget.role}:${assignmentTarget.subRole || 'role'}`]}
                onClick={confirmAssignment}
              >
                {saving[`${assignmentTarget.event.id}:${assignmentTarget.role}:${assignmentTarget.subRole || 'role'}`] ? 'Saving...' : 'Confirm'}
              </button>
              <label className={styles.inlineNotify}>
                <input
                  type="checkbox"
                  checked={notifySelectedStaff}
                  onChange={event => {
                    setNotifySelectedStaff(event.target.checked)
                    try { window.localStorage.setItem('rrs_notify_pref', event.target.checked ? 'on' : 'off') } catch {}
                  }}
                />
                <span>Notify {selectedModalStaff?.name || 'staff'}</span>
              </label>
              <button type="button" className={styles.cancelButton} onClick={() => setAssignmentTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {multiAssignTarget !== null && (
        <SoundAssignModal
          events={events}
          staff={staff}
          assignments={assignments}
          defaultRoles={defaultRoles}
          role={multiAssignTarget.role}
          initialMonth={month}
          initialYear={year}
          initialEventId={multiAssignTarget.eventId}
          reminderHoursBefore={reminderHoursBefore}
          onClose={() => setMultiAssignTarget(null)}
          onAssigned={async () => {
            await load()
            notifyScheduleChanged()
          }}
          onBatchNotified={trackMultiAssignNotification}
          onPostAssignPattern={setPostAssignStandingPrompt}
          onRemoveAssignment={beginRemoveAssignment}
          removedAssignmentIds={Object.keys(pendingRemovals).map(Number)}
          renderRemovalUndo={assignment => renderRemoveControl(assignment)}
          showToast={showToast}
        />
      )}
      {roleFlowTarget !== null && (
        <RoleAssignFlow
          events={events}
          staff={staff}
          assignments={assignments}
          defaultRoles={defaultRoles}
          role={roleFlowTarget.role}
          initialMonth={month}
          initialYear={year}
          initialEventId={roleFlowTarget.eventId}
          reminderHoursBefore={reminderHoursBefore}
          onClose={() => setRoleFlowTarget(null)}
          onAssigned={async () => {
            await load()
            notifyScheduleChanged()
          }}
          onBatchNotified={trackMultiAssignNotification}
          showToast={showToast}
        />
      )}
      {emailPreview && (
        <div className={styles.previewOverlay} role="dialog" aria-modal="true" aria-label="Reminder email preview">
          <div className={styles.previewModal}>
            <div className={styles.previewHeader}>
              <div>
                <span>Reminder Email</span>
                <h2>{emailPreview.subject}</h2>
              </div>
              <button type="button" className={styles.previewClose} onClick={() => setEmailPreview(null)}>Close</button>
            </div>
            <div className={styles.previewMeta}>
              <span>From: {emailPreview.from}</span>
              <span>To: {emailPreview.to}</span>
              <span>Sent: {fmtShortDateTime(emailPreview.created_at)}</span>
            </div>
            <iframe
              className={styles.emailFrame}
              title="Reminder email preview"
              srcDoc={emailPreview.html}
              sandbox=""
            />
          </div>
        </div>
      )}
      {recurringFlowRole && (
        <RecurringSetupFlow
          staff={staff}
          staffId={recurringFlowStaffId || undefined}
          role={recurringFlowRole}
          returnTo="schedule"
          onClose={() => {
            setRecurringFlowStaffId(null)
            setRecurringFlowRole(null)
          }}
          onComplete={async result => {
            await load()
            setSelectedStaffId(result.staffId)
            setRecurringFlowStaffId(null)
            setRecurringFlowRole(null)
          }}
        />
      )}
      {postAssignStandingPrompt && (
        <RecurringSetupFlow
          staff={staff}
          role={postAssignStandingPrompt.role}
          staffId={postAssignStandingPrompt.staffId}
          initialDay={postAssignStandingPrompt.patternDay}
          returnTo="schedule"
          postAssignment={postAssignStandingPrompt}
          onClose={() => setPostAssignStandingPrompt(null)}
          onComplete={async result => {
            await load()
            setSelectedStaffId(result.staffId)
            setPostAssignStandingPrompt(null)
          }}
        />
      )}
    </>
  )
}
