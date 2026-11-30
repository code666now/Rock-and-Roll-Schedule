'use client'
import { useEffect, useState, useCallback, useMemo } from 'react'
import Nav from '@/components/Nav'
import RecurringSetupFlow from '@/components/RecurringSetupFlow'
import StaffEntryForm, { StaffEntryFormState, StaffImportRow } from '@/components/StaffEntryForm'
import { useToast } from '@/components/Toast'
import { useConfirm } from '@/components/ConfirmDialog'
import { Assignment, Staff, StandingAssignment } from '@/lib/types'
import { STAFFING_ROLE_OPTIONS, activeRoleOptions, normalizeRoleList } from '@/lib/roles'
import styles from './staff.module.css'

const UNASSIGNED_ROLE = { value: 'unassigned', label: 'Role Needed' }
const ROLES = [
  { value: 'unassigned', label: 'Role Needed' },
  ...STAFFING_ROLE_OPTIONS,
]

const EMPTY: StaffEntryFormState = { name: '', email: '', role: 'sound_engineer', password: '', activateManually: false }
const EMPTY_STANDING = {
  staff_id: '',
  role: 'bar_staff',
  days: [] as string[],
  shift_start_time: '',
  shift_end_time: '',
  active_from: '',
  active_until: '',
}
const DAYS = [
  { value: '0', label: 'Sundays', short: 'SUN' },
  { value: '1', label: 'Mondays', short: 'MON' },
  { value: '2', label: 'Tuesdays', short: 'TUE' },
  { value: '3', label: 'Wednesdays', short: 'WED' },
  { value: '4', label: 'Thursdays', short: 'THU' },
  { value: '5', label: 'Fridays', short: 'FRI' },
  { value: '6', label: 'Saturdays', short: 'SAT' },
]
type StandingFormState = typeof EMPTY_STANDING
type StaffAccessStatus = NonNullable<Staff['status']>
type StandingPromptStep = 'prompt' | 'role' | 'days' | 'summary' | 'skip'

type StandingPromptState = {
  staff: Staff
  role: string
  days: string[]
  step: StandingPromptStep
  path: StandingPromptStep[]
  skipForever: boolean
  saving: boolean
  summaryDays: string[]
  appliedCount: number
}

function roleLabel(r: string) {
  return ROLES.find(x => x.value === r)?.label ?? r
}

function emailLabel(email?: string | null) {
  return email || 'Email later'
}

function accessStatus(staff?: Staff | null): StaffAccessStatus {
  return staff?.status || 'not_activated'
}

function accessLabel(status: StaffAccessStatus) {
  const labels: Record<StaffAccessStatus, string> = {
    not_activated: 'Not activated',
    invited: 'Invited',
    active: 'Active',
    invite_expired: 'Invite expired',
  }
  return labels[status]
}

function accessDescription(status: StaffAccessStatus) {
  const descriptions: Record<StaffAccessStatus, string> = {
    not_activated: 'No staff login yet. Send an invite or set a passcode manually.',
    invited: 'Invite sent. They can create their own passcode from the secure link.',
    active: 'This staff member can log in with their email and passcode.',
    invite_expired: 'The invite expired. Resend it or set a passcode manually.',
  }
  return descriptions[status]
}

function dayLabel(day: number) {
  return DAYS.find(item => Number(item.value) === day)?.label || `Day ${day}`
}

function dayShortLabel(day: number) {
  return DAYS.find(item => Number(item.value) === day)?.short || String(day)
}

function dayPlainLabel(day: string | number) {
  return DAYS.find(item => Number(item.value) === Number(day))?.label.replace(/s$/, '') || `Day ${day}`
}

function dayListLabel(days: string[]) {
  const labels = days.map(dayPlainLabel)
  if (labels.length <= 1) return labels[0] || ''
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`
  return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`
}

function todayValue() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function standingRangeLabel(rule: Pick<StandingAssignment, 'active_from' | 'active_until'>) {
  if (!rule.active_until) return 'Ongoing - no end date'
  return `Through ${formatDateTime(rule.active_until)}`
}

function ruleBreakUntil(rule: Pick<StandingAssignment, 'active_from'>) {
  if (!rule.active_from) return null
  const from = rule.active_from.split('T')[0]
  return from > todayValue() ? from : null
}

function formatBreakDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function formatShiftTime(value?: string | null) {
  if (!value) return ''
  const [hours = '0', minutes = '0'] = value.split(':')
  const date = new Date()
  date.setHours(Number(hours), Number(minutes), 0, 0)
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function standingShiftLabel(rule: Pick<StandingAssignment, 'shift_start_time' | 'shift_end_time'>) {
  const start = formatShiftTime(rule.shift_start_time)
  const end = formatShiftTime(rule.shift_end_time)
  if (!start || !end) return 'Hours not set'
  return `${start} - ${end}`
}

function formatDateTime(date?: string, time?: string | null) {
  if (!date) return 'Date not set'
  const parsed = new Date(date)
  const dateText = Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

  if (!time) return dateText
  const [hours = '0', minutes = '0'] = time.split(':')
  const timeDate = new Date()
  timeDate.setHours(Number(hours), Number(minutes), 0, 0)
  const timeText = timeDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${dateText} · ${timeText}`
}

function isUpcoming(date?: string) {
  if (!date) return true
  const parsed = new Date(date)
  if (Number.isNaN(parsed.getTime())) return true
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  return parsed >= today
}

function inviteSentRecently(staffMember: Staff) {
  if (!staffMember.invite_expires_at) return false
  const expiresAt = new Date(staffMember.invite_expires_at)
  if (Number.isNaN(expiresAt.getTime())) return false
  return expiresAt.getTime() > Date.now() + 6 * 24 * 60 * 60 * 1000
}

function inviteActionLabel(staffMember: Staff) {
  return accessStatus(staffMember) === 'not_activated' ? 'Send invite' : 'Resend'
}

export default function StaffPage() {
  const [staff, setStaff]       = useState<Staff[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [standingAssignments, setStandingAssignments] = useState<StandingAssignment[]>([])
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null)
  const [form, setForm]         = useState(EMPTY)
  const [standingForm, setStandingForm] = useState<StandingFormState>(EMPTY_STANDING)
  const [editing, setEditing]   = useState<number | null>(null)
  const [editingStandingId, setEditingStandingId] = useState<number | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [standingPanelOpen, setStandingPanelOpen] = useState(false)
  const [loading, setLoading]   = useState(false)
  const [standingLoading, setStandingLoading] = useState(false)
  const [activeRoles, setActiveRoles] = useState<string[]>(['sound_engineer'])
  const [inviteLoadingId, setInviteLoadingId] = useState<number | null>(null)
  const [bulkInviteOpen, setBulkInviteOpen] = useState(false)
  const [bulkInviteLoading, setBulkInviteLoading] = useState(false)
  const [sentInviteIds, setSentInviteIds] = useState<Record<number, boolean>>({})
  const [lastInviteUrls, setLastInviteUrls] = useState<Record<number, string>>({})
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const { showToast } = useToast()
  const confirmAction = useConfirm()
  const [standingPrompt, setStandingPrompt] = useState<StandingPromptState | null>(null)
  const [pauseTarget, setPauseTarget] = useState<StandingAssignment | null>(null)
  const [pauseDate, setPauseDate] = useState('')
  const [pauseSaving, setPauseSaving] = useState(false)
  const [recurringPromptStaff, setRecurringPromptStaff] = useState<Staff | null>(null)

  const load = useCallback(async () => {
    const [staffData, assignmentData, standingData, settingsData] = await Promise.all([
      fetch('/api/staff').then(r => r.json()),
      fetch('/api/assignments').then(r => r.json()),
      fetch('/api/standing-assignments').then(r => r.ok ? r.json() : []),
      fetch('/api/venue-settings').then(r => r.ok ? r.json() : null).catch(() => null),
    ])
    const roles = normalizeRoleList(settingsData?.default_shift_roles)
    setActiveRoles(roles.length ? roles : ['sound_engineer'])
    setStaff(staffData)
    setAssignments(assignmentData)
    setStandingAssignments(Array.isArray(standingData) ? standingData : [])
    setSelectedStaffId(current => {
      if (staffData.some((s: Staff) => s.id === current)) return current
      return staffData[0]?.id ?? null
    })
  }, [])

  const activeStaffRoles = useMemo(() => [UNASSIGNED_ROLE, ...activeRoleOptions(activeRoles)], [activeRoles])
  const activeStandingRoles = useMemo(() => activeRoleOptions(activeRoles).filter(role => role.value !== 'sound_engineer'), [activeRoles])
  const activeStandingRoleValues = useMemo(() => new Set<string>(activeStandingRoles.map(role => role.value)), [activeStandingRoles])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!formOpen && !standingPanelOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setEditing(null)
      setForm(EMPTY)
      setFormOpen(false)
      setEditingStandingId(null)
      setStandingForm(EMPTY_STANDING)
      setStandingPanelOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [formOpen, standingPanelOpen])

  function shouldPromptForStanding(staffMember: Staff) {
    return activeStandingRoleValues.has(staffMember.role) &&
      !staffMember.skip_standing_prompt &&
      !(staffMember.standing_prompted_roles || []).includes(staffMember.role)
  }

  function openStandingPrompt(staffMember: Staff) {
    setStandingPrompt(null)
    setRecurringPromptStaff(staffMember)
  }

  function venuePrefix() {
    const path = window.location.pathname.split('/').filter(Boolean)
    if (!path.length) return ''
    if (['staff', 'schedule', 'events', 'settings', 'artist-memory', 'band-notes', 'onboarding'].includes(path[0])) return ''
    return `/${path[0]}`
  }

  function setStandingPromptStep(step: StandingPromptStep) {
    setStandingPrompt(current => current ? { ...current, step, path: [...current.path, step] } : current)
  }

  function standingPromptBack() {
    setStandingPrompt(current => {
      if (!current || current.path.length <= 1) return current
      const path = current.path.slice(0, -1)
      return { ...current, path, step: path[path.length - 1] }
    })
  }

  function setStandingPromptRole(role: string) {
    setStandingPrompt(current => current ? { ...current, role } : current)
  }

  function toggleStandingPromptDay(day: string) {
    setStandingPrompt(current => {
      if (!current) return current
      return {
        ...current,
        days: current.days.includes(day)
          ? current.days.filter(item => item !== day)
          : [...current.days, day],
      }
    })
  }

  async function rememberStandingPrompt(staffMember: Staff, role: string, skipForever = false) {
    await fetch(`/api/staff/${staffMember.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        standing_prompted_role: role,
        ...(skipForever ? { skip_standing_prompt: true } : {}),
      }),
    })
  }

  async function skipStandingPrompt() {
    if (!standingPrompt) return
    setStandingPrompt(current => current ? { ...current, saving: true } : current)
    try {
      await rememberStandingPrompt(standingPrompt.staff, standingPrompt.role, standingPrompt.skipForever)
      await load()
      setStandingPrompt(current => current ? { ...current, saving: false, step: 'skip', path: [...current.path, 'skip'] } : current)
    } catch {
      showToast('Could not save that preference', { variant: 'error' })
      setStandingPrompt(current => current ? { ...current, saving: false } : current)
    }
  }

  async function saveStandingPromptSchedule() {
    if (!standingPrompt || !standingPrompt.days.length) return
    setStandingPrompt(current => current ? { ...current, saving: true } : current)
    try {
      for (const day of standingPrompt.days) {
        const res = await fetch('/api/standing-assignments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            staff_id: standingPrompt.staff.id,
            role: standingPrompt.role,
            day_of_week: Number(day),
            active_from: todayValue(),
            active_until: null,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          showToast(data.error || 'Could not save regular nights', { variant: 'error' })
          setStandingPrompt(current => current ? { ...current, saving: false } : current)
          return
        }
      }
      const applyRes = await fetch('/api/standing-assignments/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staff_id: standingPrompt.staff.id,
          role: standingPrompt.role,
          days: standingPrompt.days.map(Number),
        }),
      })
      const applyData = await applyRes.json().catch(() => ({})) as { assigned?: number; skipped?: number; error?: string }
      if (!applyRes.ok) {
        showToast(applyData.error || 'Recurring schedule saved, but upcoming shows were not filled', { variant: 'warning' })
      }
      await rememberStandingPrompt(standingPrompt.staff, standingPrompt.role, false)
      const assignedCount = Number(applyData.assigned || 0)
      if (assignedCount > 0) {
        try {
          sessionStorage.setItem('rrs:standing-assignment-banner', JSON.stringify({
            id: `${standingPrompt.staff.id}:${standingPrompt.role}:${standingPrompt.days.join(',')}:${Date.now()}`,
            staffName: standingPrompt.staff.name,
            assignedCount,
            dayText: dayListLabel(standingPrompt.days),
          }))
        } catch {
          // The assignments are saved; the one-time banner is a convenience.
        }
      }
      await load()
      setStandingPrompt(current => current ? {
        ...current,
        saving: false,
        summaryDays: current.days,
        appliedCount: assignedCount,
        step: 'summary',
        path: [...current.path, 'summary'],
      } : current)
    } catch {
      showToast('Could not save regular nights', { variant: 'error' })
      setStandingPrompt(current => current ? { ...current, saving: false } : current)
    }
  }

  function promptAnotherStaffMember() {
    if (!standingPrompt) return
    const next = staff.find(member => member.id !== standingPrompt.staff.id && shouldPromptForStanding(member))
    if (!next) {
      showToast('No other regular-staff prompts are waiting', { variant: 'warning' })
      return
    }
    openStandingPrompt(next)
  }

  function finishStandingPromptToSchedule() {
    window.location.href = `${venuePrefix()}/schedule`
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name) return
    setLoading(true)
    try {
      if (editing !== null) {
        const res = await fetch(`/api/staff/${editing}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        })
        if (!res.ok) {
          const data = await res.json()
          showToast(data.error || 'Staff update failed', { variant: 'error' })
          return
        }
        const updatedStaff = await res.json() as Staff
        showToast('Staff updated')
        setEditing(null)
        if (shouldPromptForStanding(updatedStaff)) openStandingPrompt(updatedStaff)
      } else {
        const res = await fetch('/api/staff', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        })
        if (!res.ok) {
          const data = await res.json()
          showToast(data.error || 'Staff creation failed', { variant: 'error' })
          return
        }
        const createdStaff = await res.json() as Staff
        showToast('Staff member added')
        if (shouldPromptForStanding(createdStaff)) openStandingPrompt(createdStaff)
      }
      setForm(EMPTY)
      setEditing(null)
      setFormOpen(false)
      await load()
    } finally {
      setLoading(false)
    }
  }

  async function bulkCreateStaff(rows: StaffImportRow[]) {
    if (!rows.length) return
    setLoading(true)
  try {
      const createdStaff: Staff[] = []
      for (const row of rows) {
        const res = await fetch('/api/staff', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: row.name,
            email: row.email,
            role: row.role,
          }),
        })
        if (!res.ok) {
          const data = await res.json()
          showToast(data.error || `Could not add ${row.name}`, { variant: 'error' })
          return
        }
        createdStaff.push(await res.json() as Staff)
      }
      showToast(`Added ${rows.length} ${rows.length === 1 ? 'person' : 'people'}`)
      setForm(EMPTY)
      setEditing(null)
      setFormOpen(false)
      await load()
      const promptStaff = createdStaff.find(shouldPromptForStanding)
      if (promptStaff) openStandingPrompt(promptStaff)
    } finally {
      setLoading(false)
    }
  }

  async function del(id: number) {
    const confirmed = await confirmAction({
      title: 'Remove this staff member?',
      body: 'They will be removed from your team and signed out.',
      detail: 'Their shift assignments are cleared. Staff are not notified automatically.',
      confirmLabel: 'Remove Staff',
    })
    if (!confirmed) return
    await fetch(`/api/staff/${id}`, { method: 'DELETE' })
    await load()
    showToast('Staff member removed')
  }

  async function sendInvite(staffMember: Staff) {
    setInviteLoadingId(staffMember.id)
    try {
      const res = await fetch(`/api/staff/${staffMember.id}/invite`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Invite failed', { variant: 'error' })
        return
      }
      if (typeof data.invite_url === 'string') {
        setLastInviteUrls(current => ({ ...current, [staffMember.id]: data.invite_url }))
      }
      setSentInviteIds(current => ({ ...current, [staffMember.id]: true }))
      window.setTimeout(() => {
        setSentInviteIds(current => {
          const next = { ...current }
          delete next[staffMember.id]
          return next
        })
      }, 1600)
      await load()
      showToast(data.email_status === 'sent' ? 'Invite sent' : 'Invite created, but email was not sent')
    } finally {
      setInviteLoadingId(null)
    }
  }

  async function sendBulkInvites() {
    setBulkInviteLoading(true)
    try {
      const res = await fetch('/api/staff/invite-all', { method: 'POST' })
      const data = await res.json()
      if (!res.ok) {
        showToast(data.error || 'Invites failed', { variant: 'error' })
        return
      }
      const sentIds: Record<number, boolean> = Array.isArray(data.sent)
        ? Object.fromEntries(data.sent.map((item: { staff_id: number }) => [item.staff_id, true]))
        : {}
      setSentInviteIds(current => ({ ...current, ...sentIds }))
      window.setTimeout(() => {
        setSentInviteIds(current => {
          const next = { ...current }
          Object.keys(sentIds).forEach(id => { delete next[Number(id)] })
          return next
        })
      }, 1600)
      setBulkInviteOpen(false)
      await load()
      showToast(`Invites sent to ${data.sent_count || 0} staff members`)
    } finally {
      setBulkInviteLoading(false)
    }
  }

  function startEdit(s: Staff) {
    setEditing(s.id)
    setForm({ name: s.name, email: s.email || '', role: s.role, password: '', activateManually: true })
    setFormOpen(true)
  }

  function startCreate() {
    setEditing(null)
    setForm(EMPTY)
    setFormOpen(true)
  }

  function resetStandingForm(staffId: number | null = selectedStaff?.id ?? null) {
    const staffMember = staff.find(member => member.id === staffId) || selectedStaff
    setEditingStandingId(null)
    setStandingForm({
      ...EMPTY_STANDING,
      staff_id: staffId ? String(staffId) : '',
      role: staffMember && activeStandingRoles.some(role => role.value === staffMember.role) ? staffMember.role : activeStandingRoles[0]?.value || 'bar_staff',
      days: [],
      active_from: todayValue(),
    })
  }

  function openStandingPanel(staffId: number | null = selectedStaff?.id ?? null) {
    resetStandingForm(staffId)
    setStandingPanelOpen(true)
  }

  function closeStandingPanel() {
    setStandingPanelOpen(false)
    resetStandingForm()
  }

  function startEditStanding(rule: StandingAssignment) {
    setEditingStandingId(rule.id)
    setStandingForm({
      staff_id: String(rule.staff_id),
      role: rule.role,
      days: [String(rule.day_of_week)],
      shift_start_time: rule.shift_start_time?.slice(0, 5) || '',
      shift_end_time: rule.shift_end_time?.slice(0, 5) || '',
      active_from: rule.active_from?.split('T')[0] || todayValue(),
      active_until: rule.active_until?.split('T')[0] || '',
    })
    setStandingPanelOpen(true)
  }

  function toggleStandingDay(day: string) {
    if (editingStandingId !== null) {
      setStandingForm(current => ({ ...current, days: [day] }))
      return
    }
    setStandingForm(current => ({
      ...current,
      days: current.days.includes(day)
        ? current.days.filter(item => item !== day)
        : [...current.days, day],
    }))
  }

  async function saveStandingAssignment(event: React.FormEvent) {
    event.preventDefault()
    if (!standingForm.days.length) {
      showToast('Choose at least one day', { variant: 'warning' })
      return
    }
    if (editingStandingId === null && standingForm.role !== 'bar_staff') {
      const staffId = Number(standingForm.staff_id)
      const conflicts = standingForm.days
        .map(day => standingAssignments.find(rule =>
          rule.role === standingForm.role &&
          rule.day_of_week === Number(day) &&
          rule.staff_id !== staffId
        ))
        .filter((rule): rule is StandingAssignment => Boolean(rule))
      if (conflicts.length) {
        const first = conflicts[0]
        const holder = staff.find(member => member.id === first.staff_id)
        const confirmed = await confirmAction({
          title: `${dayLabel(first.day_of_week)} is already covered`,
          body: `${holder?.name || 'Another staff member'} is the ${roleLabel(standingForm.role)} regular on ${dayLabel(first.day_of_week)}s.`,
          detail: 'Only one regular auto-fills this role per night. The earlier rule keeps winning until it is removed or paused.',
          confirmLabel: 'Add Anyway',
          tone: 'primary',
        })
        if (!confirmed) return
      }
    }
    setStandingLoading(true)
    try {
      const basePayload = {
        staff_id: Number(standingForm.staff_id),
        role: standingForm.role,
        shift_start_time: standingForm.shift_start_time,
        shift_end_time: standingForm.shift_end_time,
        active_from: standingForm.active_from || null,
        active_until: standingForm.active_until || null,
      }
      if (editingStandingId !== null) {
        const res = await fetch(`/api/standing-assignments/${editingStandingId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...basePayload, day_of_week: Number(standingForm.days[0]) }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          showToast(data.error || 'Recurring shift failed', { variant: 'error' })
          return
        }
      } else {
        for (const day of standingForm.days) {
          const res = await fetch('/api/standing-assignments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...basePayload, day_of_week: Number(day) }),
          })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) {
            showToast(data.error || 'Recurring shift failed', { variant: 'error' })
            return
          }
        }
      }
      await load()
      resetStandingForm(Number(standingForm.staff_id) || selectedStaff?.id || null)
      setStandingPanelOpen(false)
      showToast(editingStandingId === null ? 'Recurring shift added' : 'Recurring shift updated')
    } finally {
      setStandingLoading(false)
    }
  }

  async function startBreak() {
    if (!pauseTarget || !pauseDate) return
    setPauseSaving(true)
    try {
      const res = await fetch(`/api/standing-assignments/${pauseTarget.id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ until: pauseDate }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || 'Could not start the break', { variant: 'error' })
        return
      }
      const staffMember = staff.find(member => member.id === pauseTarget.staff_id)
      const removedNote = data.removed
        ? ` Removed from ${data.removed} upcoming shift${data.removed === 1 ? '' : 's'}.`
        : ''
      showToast(`${staffMember?.name || 'Staff'} is on break until ${formatBreakDate(data.paused_until)}.${removedNote}`, { variant: 'info' })
      setPauseTarget(null)
      setPauseDate('')
      await load()
    } finally {
      setPauseSaving(false)
    }
  }

  async function resumeStandingAssignment(rule: StandingAssignment) {
    const staffMember = staff.find(member => member.id === rule.staff_id)
    const confirmed = await confirmAction({
      title: 'End the break early?',
      body: `${staffMember?.name || 'This staff member'} goes back on ${dayLabel(rule.day_of_week)}s right away.`,
      detail: 'Upcoming matching shows are refilled automatically. Staff are not notified until you send schedules.',
      confirmLabel: 'Resume recurring shift',
      tone: 'primary',
    })
    if (!confirmed) return
    const res = await fetch(`/api/standing-assignments/${rule.id}/pause`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resume: true }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      showToast(data.error || 'Could not resume the schedule', { variant: 'error' })
      return
    }
    const refilledNote = data.assigned ? ` Refilled ${data.assigned} upcoming shift${data.assigned === 1 ? '' : 's'}.` : ''
    showToast(`Recurring shift resumed.${refilledNote}`)
    await load()
  }

  async function deleteStandingAssignment(id: number) {
    const confirmed = await confirmAction({
      title: 'Remove this recurring shift?',
      body: 'Future shows will no longer be filled automatically by this recurring shift.',
      detail: 'Shifts already assigned stay unchanged.',
      confirmLabel: 'Remove recurring shift',
    })
    if (!confirmed) return
    await fetch(`/api/standing-assignments/${id}`, { method: 'DELETE' })
    await load()
    if (editingStandingId === id) resetStandingForm()
    showToast('Recurring shift removed')
  }

  function closeForm() {
    setEditing(null)
    setForm(EMPTY)
    setFormOpen(false)
  }

  function toggleStaffGroup(groupKey: string) {
    setCollapsedGroups(current => ({ ...current, [groupKey]: !current[groupKey] }))
  }

  const byRole = activeStaffRoles.map(r => ({
    ...r,
    members: staff.filter(s => s.role === r.value)
  })).filter(r => r.members.length > 0)

  const otherStaff = staff.filter(s => !activeStaffRoles.find(r => r.value === s.role))
  const selectedStaff = staff.find(s => s.id === selectedStaffId) ?? staff[0] ?? null
  const selectedStandingStaffId = selectedStaff?.id ?? null
  const selectedStandingStaffRole = selectedStaff?.role ?? ''
  const selectedStandingAssignments = selectedStaff
    ? standingAssignments.filter(rule => rule.staff_id === selectedStaff.id)
    : []
  const selectedAssignments = selectedStaff
    ? assignments.filter(a => a.staff_id === selectedStaff.id)
    : []
  const upcomingAssignments = selectedAssignments.filter(a => isUpcoming(a.event_date))
  const pastAssignments = selectedAssignments.filter(a => !isUpcoming(a.event_date)).reverse()
  const assignmentCountByStaff = Object.fromEntries(
    staff.map(s => [s.id, assignments.filter(assignment => assignment.staff_id === s.id).length])
  );
  const bulkInviteRecipients = staff.filter(s => accessStatus(s) !== 'active' && Boolean(s.email) && !inviteSentRecently(s))
  const recentInviteCount = staff.filter(s => accessStatus(s) !== 'active' && Boolean(s.email) && inviteSentRecently(s)).length

  useEffect(() => {
    if (selectedStandingStaffId && !standingForm.staff_id && editingStandingId === null) {
      setStandingForm({
        ...EMPTY_STANDING,
        staff_id: String(selectedStandingStaffId),
        role: activeStandingRoles.some(role => role.value === selectedStandingStaffRole) ? selectedStandingStaffRole : activeStandingRoles[0]?.value || 'bar_staff',
      })
    }
  }, [activeStandingRoles, selectedStandingStaffId, selectedStandingStaffRole, standingForm.staff_id, editingStandingId])

  return (
    <>
      <Nav />
      <main className={styles.main}>
        <div className={styles.staffLayout}>
          <section className={styles.listPane}>
            <div className={styles.objectHeader}>
              <div>
                <h1 className={styles.pageTitle}>Staff</h1>
                <p className={styles.pageSubtext}>People who receive shifts, availability requests, reminders, and coverage messages.</p>
              </div>
              <div className={styles.headerActions}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setBulkInviteOpen(true)}
                  disabled={staff.every(s => accessStatus(s) === 'active')}
                >
                  Send invite to all
                </button>
                <button type="button" className="btn btn-primary" onClick={startCreate}>Add Staff</button>
              </div>
            </div>

            <div className={styles.listCard}>
              <h2 className={styles.sectionTitle}>Staff ({staff.length})</h2>
              {staff.length === 0 ? (
                <div className={styles.empty}>
                  <p>No staff yet. Add your first team member.</p>
                  <button type="button" className="btn btn-primary" onClick={startCreate}>+ Add Staff</button>
                </div>
              ) : (
                <div className={styles.groups}>
                  {byRole.map(group => {
                    const collapsed = Boolean(collapsedGroups[group.value])
                    return (
                      <div key={group.value} className={styles.group}>
                        <button
                          type="button"
                          className={styles.groupTitleButton}
                          onClick={() => toggleStaffGroup(group.value)}
                          aria-expanded={!collapsed}
                        >
                          <span className={styles.groupTitleText}>{group.label}</span>
                          <span className={styles.groupCount}>{group.members.length}</span>
                          <span className={`${styles.groupChevron} ${collapsed ? styles.groupChevronCollapsed : ''}`} aria-hidden="true">⌄</span>
                        </button>
                        {!collapsed && group.members.map(s => (
                          <div key={s.id} className={`${styles.item} ${selectedStaff?.id === s.id ? styles.itemActive : ''}`}>
                            <div
                              role="button"
                              tabIndex={0}
                              className={styles.itemSelect}
                              onClick={() => setSelectedStaffId(s.id)}
                              onKeyDown={event => {
                                if (event.key === 'Enter' || event.key === ' ') setSelectedStaffId(s.id)
                              }}
                            >
                              <div className={styles.itemInfo}>
                                <span className={styles.itemName}>{s.name}</span>
                                <span className={styles.itemEmail}>{emailLabel(s.email)}</span>
                                <span className={styles.accessLine}>
                                  <span className={`${styles.accessBadge} ${styles[`access_${accessStatus(s)}`]}`}>
                                    {accessLabel(accessStatus(s))}
                                  </span>
                                  {accessStatus(s) !== 'active' && (
                                    <button
                                      type="button"
                                      className={styles.inviteInlineAction}
                                      onClick={event => {
                                        event.stopPropagation()
                                        sendInvite(s)
                                      }}
                                      disabled={inviteLoadingId === s.id || !s.email}
                                    >
                                      {sentInviteIds[s.id] ? 'Sent ✓' : inviteLoadingId === s.id ? 'Sending...' : inviteActionLabel(s)}
                                    </button>
                                  )}
                                </span>
                              </div>
                              <span className={styles.itemMeta}>{assignmentCountByStaff[s.id] || 0} shifts</span>
                            </div>
                            <div className={styles.itemActions}>
                              <button className="btn btn-ghost" onClick={() => startEdit(s)}>Edit</button>
                              <button className="btn btn-danger" onClick={() => del(s.id)}>Del</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )
                  })}
                  {otherStaff.length > 0 && (
                    <div className={styles.group}>
                      <button
                        type="button"
                        className={styles.groupTitleButton}
                        onClick={() => toggleStaffGroup('other')}
                        aria-expanded={!collapsedGroups.other}
                      >
                        <span className={styles.groupTitleText}>Other</span>
                        <span className={styles.groupCount}>{otherStaff.length}</span>
                        <span className={`${styles.groupChevron} ${collapsedGroups.other ? styles.groupChevronCollapsed : ''}`} aria-hidden="true">⌄</span>
                      </button>
                      {!collapsedGroups.other && otherStaff.map(s => (
                        <div key={s.id} className={`${styles.item} ${selectedStaff?.id === s.id ? styles.itemActive : ''}`}>
                          <div
                            role="button"
                            tabIndex={0}
                            className={styles.itemSelect}
                            onClick={() => setSelectedStaffId(s.id)}
                            onKeyDown={event => {
                              if (event.key === 'Enter' || event.key === ' ') setSelectedStaffId(s.id)
                            }}
                          >
                            <div className={styles.itemInfo}>
                            <span className={styles.itemName}>{s.name}</span>
                              <span className={styles.itemEmail}>{emailLabel(s.email)} · {roleLabel(s.role)}</span>
                              <span className={styles.accessLine}>
                                <span className={`${styles.accessBadge} ${styles[`access_${accessStatus(s)}`]}`}>
                                  {accessLabel(accessStatus(s))}
                                </span>
                                {accessStatus(s) !== 'active' && (
                                  <button
                                    type="button"
                                    className={styles.inviteInlineAction}
                                    onClick={event => {
                                      event.stopPropagation()
                                      sendInvite(s)
                                    }}
                                    disabled={inviteLoadingId === s.id || !s.email}
                                  >
                                    {sentInviteIds[s.id] ? 'Sent ✓' : inviteLoadingId === s.id ? 'Sending...' : inviteActionLabel(s)}
                                  </button>
                                )}
                              </span>
                            </div>
                            <span className={styles.itemMeta}>{assignmentCountByStaff[s.id] || 0} shifts</span>
                          </div>
                          <div className={styles.itemActions}>
                            <button className="btn btn-ghost" onClick={() => startEdit(s)}>Edit</button>
                            <button className="btn btn-danger" onClick={() => del(s.id)}>Del</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          <section className={styles.workspace}>
            {selectedStaff ? (
              <>
                <div className={styles.workspaceHeader}>
                  <div>
                    <p className={styles.workspaceEyebrow}>Staff Workspace</p>
                    <h2>{selectedStaff.name}</h2>
                    <p>{roleLabel(selectedStaff.role)}</p>
                  </div>
                  <div className={styles.workspaceActions}>
                    {accessStatus(selectedStaff) !== 'active' && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => sendInvite(selectedStaff)}
                        disabled={inviteLoadingId === selectedStaff.id || !selectedStaff.email}
                      >
                        {inviteLoadingId === selectedStaff.id
                          ? 'Sending...'
                          : accessStatus(selectedStaff) === 'invited'
                            ? 'Resend Invite'
                            : 'Send Invite'}
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost" onClick={() => startEdit(selectedStaff)}>
                      {accessStatus(selectedStaff) === 'active' ? 'Manage' : 'Set Passcode Manually'}
                    </button>
                  </div>
                </div>

                <div className={styles.workspaceGrid}>
                  <section className={styles.workspaceSection}>
                    <h3>Contact Information</h3>
                    <dl className={styles.detailList}>
                      <div>
                        <dt>Email</dt>
                        <dd>{emailLabel(selectedStaff.email)}</dd>
                      </div>
                      <div>
                        <dt>Created</dt>
                        <dd>{formatDateTime(selectedStaff.created_at)}</dd>
                      </div>
                    </dl>
                  </section>

                  <section className={styles.workspaceSection}>
                    <div className={styles.sectionHeaderRow}>
                      <h3>Access</h3>
                      <span className={`${styles.accessBadge} ${styles[`access_${accessStatus(selectedStaff)}`]}`}>
                        {accessLabel(accessStatus(selectedStaff))}
                      </span>
                    </div>
                    <p className={styles.muted}>{accessDescription(accessStatus(selectedStaff))}</p>
                    {selectedStaff.invite_expires_at && accessStatus(selectedStaff) !== 'active' && (
                      <p className={styles.muted}>Invite expires {formatDateTime(selectedStaff.invite_expires_at)}.</p>
                    )}
                    {lastInviteUrls[selectedStaff.id] && (
                      <div className={styles.inviteLinkBox}>
                        <label>Invite link</label>
                        <input value={lastInviteUrls[selectedStaff.id]} readOnly />
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => {
                            navigator.clipboard?.writeText(lastInviteUrls[selectedStaff.id])
                            showToast('Invite link copied')
                          }}
                        >
                          Copy Link
                        </button>
                      </div>
                    )}
                    <div className={styles.accessActions}>
                      {accessStatus(selectedStaff) !== 'active' && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => sendInvite(selectedStaff)}
                          disabled={inviteLoadingId === selectedStaff.id || !selectedStaff.email}
                        >
                          {inviteLoadingId === selectedStaff.id
                            ? 'Sending...'
                            : accessStatus(selectedStaff) === 'invited'
                              ? 'Resend Invite'
                              : 'Send Invite'}
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost" onClick={() => startEdit(selectedStaff)}>
                        {accessStatus(selectedStaff) === 'active' ? 'Reset Passcode if Needed' : 'Set Passcode Manually'}
                      </button>
                    </div>
                  </section>

                  <section className={styles.workspaceSection}>
                    <h3>Role</h3>
                    <span className={styles.roleBadge}>{roleLabel(selectedStaff.role)}</span>
                    <p className={styles.muted}>This role controls role-focused scheduling and open shift visibility.</p>
                  </section>

                  <section className={styles.workspaceSection}>
                    <h3>Availability</h3>
                    <p className={styles.empty}>Availability summaries will appear here as staff submit open shift requests.</p>
                  </section>
                </div>

                <section className={styles.workspaceSection}>
                  <div className={styles.sectionHeaderRow}>
                    <div>
                      <h3>Recurring Shifts</h3>
                      <p className={styles.sectionSubtext}>Set who usually works each weekday. These shifts auto-fill future shows and can be changed for one show without changing the recurring shift.</p>
                    </div>
                    <div className={styles.standingHeaderActions}>
                      <button
                        type="button"
                        className={styles.addLinkButton}
                        onClick={() => window.location.assign(window.location.pathname.replace(/\/staff\/?$/, '/standing-assignments'))}
                      >
                        Weekly recurring shifts →
                      </button>
                      <button type="button" className={styles.addLinkButton} onClick={() => openStandingPanel(selectedStaff.id)}>
                        + Add
                      </button>
                    </div>
                  </div>

                  {selectedStandingAssignments.length === 0 ? (
                    <div className={styles.standingEmpty}>
                      <p>No recurring shifts for {selectedStaff.name}.</p>
                      <button type="button" onClick={() => openStandingPanel(selectedStaff.id)}>+ Add recurring shift</button>
                    </div>
                  ) : (
                    <div className={styles.standingList}>
                      {selectedStandingAssignments.map(rule => (
                        <div key={rule.id} className={styles.standingRow}>
                          <span className={styles.dayPill}>{dayShortLabel(rule.day_of_week)}</span>
                          <div>
                            <strong>{roleLabel(rule.role)}</strong>
                            <small>{standingShiftLabel(rule)} · {standingRangeLabel(rule)}</small>
                          </div>
                          {ruleBreakUntil(rule) && (
                            <span className={styles.breakBadge}>On break until {formatBreakDate(ruleBreakUntil(rule) as string)}</span>
                          )}
                          <div className={styles.standingActions}>
                            {ruleBreakUntil(rule) ? (
                              <button type="button" className={styles.iconButton} onClick={() => resumeStandingAssignment(rule)} aria-label={`Resume ${roleLabel(rule.role)} ${dayLabel(rule.day_of_week)} recurring shift`}>
                                ▶
                              </button>
                            ) : (
                              <button type="button" className={styles.iconButton} onClick={() => { setPauseTarget(rule); setPauseDate('') }} aria-label={`Pause ${roleLabel(rule.role)} ${dayLabel(rule.day_of_week)} recurring shift`}>
                                ⏸
                              </button>
                            )}
                            <button type="button" className={styles.iconButton} onClick={() => startEditStanding(rule)} aria-label={`Edit ${roleLabel(rule.role)} ${dayLabel(rule.day_of_week)} recurring shift`}>
                              ✎
                            </button>
                            <button type="button" className={`${styles.iconButton} ${styles.iconButtonDanger}`} onClick={() => deleteStandingAssignment(rule.id)} aria-label={`Remove ${roleLabel(rule.role)} ${dayLabel(rule.day_of_week)} recurring shift`}>
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className={styles.workspaceSection}>
                  <div className={styles.sectionHeaderRow}>
                    <h3>Assigned Shifts</h3>
                    <span>{upcomingAssignments.length} upcoming</span>
                  </div>
                  {upcomingAssignments.length === 0 ? (
                    <p className={styles.empty}>No upcoming assignments.</p>
                  ) : (
                    <div className={styles.shiftList}>
                      {upcomingAssignments.map(assignment => (
                        <div key={assignment.id} className={styles.shiftRow}>
                          <div>
                            <strong>{assignment.event_name}</strong>
                            <span>{formatDateTime(assignment.event_date, assignment.event_time)}</span>
                          </div>
                          <span className={styles.roleBadge}>{roleLabel(assignment.role)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className={styles.workspaceSection}>
                  <div className={styles.sectionHeaderRow}>
                    <h3>Shift History</h3>
                    <span>{pastAssignments.length} past</span>
                  </div>
                  {pastAssignments.length === 0 ? (
                    <p className={styles.empty}>No past shifts yet.</p>
                  ) : (
                    <div className={styles.shiftList}>
                      {pastAssignments.slice(0, 8).map(assignment => (
                        <div key={assignment.id} className={styles.shiftRow}>
                          <div>
                            <strong>{assignment.event_name}</strong>
                            <span>{formatDateTime(assignment.event_date, assignment.event_time)}</span>
                          </div>
                          <span className={styles.roleBadge}>{roleLabel(assignment.role)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            ) : (
              <div className={styles.emptyWorkspace}>
                <h2>No staff selected</h2>
                <p>Add a staff member to start building your team workspace.</p>
                <button type="button" className="btn btn-primary" onClick={startCreate}>+ Add Staff</button>
              </div>
            )}
          </section>
        </div>
      </main>
      {pauseTarget && (
        <div className={styles.modalBackdrop} onMouseDown={() => !pauseSaving && setPauseTarget(null)}>
          <section className={styles.modal} onMouseDown={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="pause-standing-title">
            <div className={styles.modalHeader}>
              <div>
                <h2 id="pause-standing-title">Pause recurring shift</h2>
                <p>
                  {staff.find(member => member.id === pauseTarget.staff_id)?.name || 'This staff member'} pauses on{' '}
                  {dayLabel(pauseTarget.day_of_week)}s and comes back automatically on the date you pick.
                </p>
              </div>
              <button type="button" className={styles.closeButton} onClick={() => setPauseTarget(null)} disabled={pauseSaving}>×</button>
            </div>
            <div className="field">
              <label className="label">Back on</label>
              <input
                type="date"
                value={pauseDate}
                min={todayValue()}
                onChange={e => setPauseDate(e.target.value)}
                autoFocus
              />
            </div>
            <p className={styles.sectionSubtext}>
              Their shifts on matching nights during the break are removed. Staff are not notified automatically.
            </p>
            <div className={styles.standingActions} style={{ justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-ghost" onClick={() => setPauseTarget(null)} disabled={pauseSaving}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={startBreak} disabled={pauseSaving || !pauseDate}>
                {pauseSaving ? 'Saving…' : 'Pause recurring shift'}
              </button>
            </div>
          </section>
        </div>
      )}
      {formOpen && (
        <div className={styles.modalBackdrop} onMouseDown={closeForm}>
          <section className={styles.modal} onMouseDown={event => event.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div>
                <h2>{editing !== null ? 'Edit Staff' : 'Add Staff'}</h2>
                <p>{editing !== null ? 'Update this team member and their login access.' : 'Create a staff login and assign their scheduling role.'}</p>
              </div>
              <button type="button" className={styles.closeButton} onClick={closeForm}>×</button>
            </div>
            <StaffEntryForm
              form={form}
              editing={editing}
              loading={loading}
              roles={activeStaffRoles}
              onChange={setForm}
              onSubmit={submit}
              onCancel={closeForm}
              onBulkCreate={bulkCreateStaff}
            />
          </section>
        </div>
      )}
      {standingPanelOpen && (
        <>
          <div className={styles.panelScrim} onMouseDown={closeStandingPanel} />
          <aside className={styles.slidePanel} onMouseDown={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="standing-panel-title">
            <div className={styles.panelHeader}>
              <div>
                <p className={styles.workspaceEyebrow}>Recurring Shift</p>
                <h2 id="standing-panel-title">{editingStandingId === null ? 'Add recurring shift' : 'Edit recurring shift'}</h2>
              </div>
              <button type="button" className={styles.panelClose} onClick={closeStandingPanel} aria-label="Close recurring shift panel">×</button>
            </div>
            <form className={styles.panelForm} onSubmit={saveStandingAssignment}>
              <div className="field">
                <label className="label">Staff Member</label>
                <select
                  value={standingForm.staff_id}
                  onChange={e => {
                    const staffMember = staff.find(item => item.id === Number(e.target.value))
                    setStandingForm(current => ({
                      ...current,
                      staff_id: e.target.value,
                      role: staffMember && activeStandingRoles.some(role => role.value === staffMember.role)
                        ? staffMember.role
                        : current.role,
                    }))
                  }}
                  required
                >
                  <option value="" disabled>Choose staff...</option>
                  {staff
                    .filter(member => accessStatus(member) === 'active' && activeStandingRoles.some(role => role.value === member.role))
                    .map(member => (
                      <option key={member.id} value={member.id}>{member.name}</option>
                    ))}
                </select>
              </div>
              <div className="field">
                <label className="label">Role</label>
                <select
                  value={standingForm.role}
                  onChange={e => setStandingForm(current => ({ ...current, role: e.target.value }))}
                >
                  {activeStandingRoles.map(role => (
                    <option key={role.value} value={role.value}>{role.label}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="label">Days</label>
                <div className={styles.dayGrid}>
                  {DAYS.map(day => (
                    <button
                      key={day.value}
                      type="button"
                      className={`${styles.dayButton} ${standingForm.days.includes(day.value) ? styles.dayButtonSelected : ''}`}
                      onClick={() => toggleStandingDay(day.value)}
                      aria-pressed={standingForm.days.includes(day.value)}
                    >
                      {day.short}
                    </button>
                  ))}
                </div>
                <p className={styles.fieldHint}>Select one or more days. Each day becomes its own recurring rule.</p>
              </div>
              <div className={styles.dateGrid}>
                <div className="field">
                  <label className="label">Shift Starts</label>
                  <input
                    type="time"
                    value={standingForm.shift_start_time}
                    onChange={e => setStandingForm(current => ({ ...current, shift_start_time: e.target.value }))}
                    required
                  />
                </div>
                <div className="field">
                  <label className="label">Shift Ends</label>
                  <input
                    type="time"
                    value={standingForm.shift_end_time}
                    onChange={e => setStandingForm(current => ({ ...current, shift_end_time: e.target.value }))}
                    required
                  />
                </div>
              </div>
              <div className={styles.dateGrid}>
                <div className="field">
                  <label className="label">Starts</label>
                  <input
                    type="date"
                    value={standingForm.active_from}
                    onChange={e => setStandingForm(current => ({ ...current, active_from: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label className="label">Ends Optional</label>
                  <input
                    type="date"
                    value={standingForm.active_until}
                    onChange={e => setStandingForm(current => ({ ...current, active_until: e.target.value }))}
                  />
                </div>
              </div>
              <div className={styles.panelActions}>
                <button type="button" className="btn btn-ghost" onClick={closeStandingPanel}>Cancel</button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={standingLoading || !standingForm.days.length || !standingForm.shift_start_time || !standingForm.shift_end_time}
                >
                  {standingLoading ? 'Saving...' : 'Save recurring shift'}
                </button>
              </div>
            </form>
          </aside>
        </>
      )}
      {standingPrompt && (
        <div className={styles.standingPromptShell} role="dialog" aria-modal="true" aria-label="Set up regular nights">
          <div className={styles.promptProgressTrack}>
            <span
              style={{
                width: standingPrompt.step === 'prompt'
                  ? '25%'
                  : standingPrompt.step === 'role'
                    ? '50%'
                    : standingPrompt.step === 'days'
                      ? '75%'
                      : standingPrompt.step === 'summary'
                        ? '90%'
                        : '95%',
              }}
            />
          </div>
          <div className={styles.promptCounter}>
            {standingPrompt.step === 'prompt' && '01 / 04'}
            {standingPrompt.step === 'role' && '02 / 04'}
            {standingPrompt.step === 'days' && '03 / 04'}
            {(standingPrompt.step === 'summary' || standingPrompt.step === 'skip') && '04 / 04'}
          </div>
          <button
            type="button"
            className={`${styles.promptBack} ${standingPrompt.path.length <= 1 ? styles.promptBackHidden : ''}`}
            onClick={standingPromptBack}
            aria-label="Back"
          >
            ‹
          </button>

          {standingPrompt.step === 'prompt' && (
            <section className={styles.promptScreen}>
              <div className={styles.promptConfirmed}>
                <span className={styles.promptAvatar}>{standingPrompt.staff.name.slice(0, 1).toUpperCase()}</span>
                <p><strong>{standingPrompt.staff.name}</strong> was added to your staff.</p>
                <b>✓</b>
              </div>
              <span className={styles.promptEyebrow}>One quick thing</span>
              <h2>Does {standingPrompt.staff.name} work the same night every week?</h2>
              <p>If {standingPrompt.staff.name} has a regular schedule, RR Schedule can fill them in automatically so you never have to assign them manually.</p>
              <button type="button" className={styles.promptPrimary} onClick={() => setStandingPromptStep('role')}>
                Yes, set up their regular nights
              </button>
              <button type="button" className={styles.promptSkip} disabled={standingPrompt.saving} onClick={skipStandingPrompt}>
                {standingPrompt.saving ? 'Saving...' : 'No regular schedule - skip this'}
              </button>
              <label className={styles.promptQuietCheck}>
                <input
                  type="checkbox"
                  checked={standingPrompt.skipForever}
                  onChange={event => setStandingPrompt(current => current ? { ...current, skipForever: event.target.checked } : current)}
                />
                <span>Don&apos;t ask me this for {standingPrompt.staff.name} again</span>
              </label>
            </section>
          )}

          {standingPrompt.step === 'role' && (
            <section className={styles.promptScreen}>
              <span className={styles.promptEyebrow}>{standingPrompt.staff.name}&apos;s regular role</span>
              <h2>What does {standingPrompt.staff.name} usually do?</h2>
              <p>Pick their main role. You can add more later.</p>
              <div className={styles.promptRoleOptions}>
                {activeStandingRoles.map(role => (
                  <button
                    key={role.value}
                    type="button"
                    className={`${styles.promptRoleOption} ${standingPrompt.role === role.value ? styles.promptRoleSelected : ''}`}
                    onClick={() => setStandingPromptRole(role.value)}
                  >
                    <span className={`${styles.promptRoleIcon} ${styles[`promptRole_${role.value}`]}`}>{role.value === 'bar_staff' ? 'B' : role.value === 'door_staff' ? 'D' : 'S'}</span>
                    <span>
                      <strong>{role.label}</strong>
                      <em>{role.value === 'bar_staff' ? 'Bartending, bar back, service' : role.value === 'door_staff' ? 'Entry, wristbands, guest list' : 'Crowd safety, venue security'}</em>
                    </span>
                    <b>✓</b>
                  </button>
                ))}
              </div>
              <button type="button" className={styles.promptPrimary} onClick={() => setStandingPromptStep('days')}>Continue</button>
              <button type="button" className={styles.promptSkip} disabled={standingPrompt.saving} onClick={skipStandingPrompt}>
                {standingPrompt.saving ? 'Saving...' : 'Skip this'}
              </button>
            </section>
          )}

          {standingPrompt.step === 'days' && (
            <section className={styles.promptScreen}>
              <span className={styles.promptEyebrow}>{standingPrompt.staff.name}&apos;s regular nights</span>
              <h2>Which nights does {standingPrompt.staff.name} work {roleLabel(standingPrompt.role)}?</h2>
              <p>Pick one or more. They&apos;ll be added automatically to every show on these nights.</p>
              <div className={styles.promptDayGrid}>
                {DAYS.map(day => (
                  <button
                    key={day.value}
                    type="button"
                    className={`${styles.promptDayButton} ${standingPrompt.days.includes(day.value) ? styles.promptDaySelected : ''}`}
                    onClick={() => toggleStandingPromptDay(day.value)}
                  >
                    {day.short}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={styles.promptPrimary}
                disabled={standingPrompt.saving || !standingPrompt.days.length}
                onClick={saveStandingPromptSchedule}
              >
                {standingPrompt.saving ? 'Saving...' : `Save ${standingPrompt.staff.name}'s schedule`}
              </button>
              <button type="button" className={styles.promptSkip} disabled={standingPrompt.saving} onClick={skipStandingPrompt}>
                Skip this
              </button>
            </section>
          )}

          {standingPrompt.step === 'summary' && (
            <section className={styles.promptScreen}>
              <span className={styles.promptEyebrow}>Looking good</span>
              <h2>{standingPrompt.staff.name}&apos;s schedule is set.</h2>
              <p>
                They&apos;ll be added automatically to every {dayListLabel(standingPrompt.summaryDays)} show.
                {standingPrompt.appliedCount > 0 ? ` ${standingPrompt.appliedCount} upcoming show${standingPrompt.appliedCount === 1 ? '' : 's'} were filled now.` : ''}
                {' '}You can always change this from Recurring Shifts.
              </p>
              <div className={styles.promptSummaryCard}>
                <span>✓</span>
                <strong>{standingPrompt.staff.name}</strong>
                <em>{roleLabel(standingPrompt.role)} · every {dayListLabel(standingPrompt.summaryDays)}</em>
              </div>
              <button type="button" className={styles.promptLinkButton} onClick={promptAnotherStaffMember}>
                + Set up another staff member&apos;s regular nights
              </button>
              <button type="button" className={styles.promptPrimary} onClick={finishStandingPromptToSchedule}>
                Done - go to my schedule
              </button>
            </section>
          )}

          {standingPrompt.step === 'skip' && (
            <section className={styles.promptScreen}>
              <div className={styles.promptDoneMark}>→</div>
              <h2>No problem.</h2>
              <p>You can set up recurring shifts anytime from Recurring Shifts.</p>
              <button type="button" className={styles.promptPrimary} onClick={() => setStandingPrompt(null)}>
                Go back to Staff
              </button>
            </section>
          )}
        </div>
      )}
      {recurringPromptStaff && (
        <RecurringSetupFlow
          staff={staff}
          staffId={recurringPromptStaff.id}
          role={(activeStandingRoleValues.has(recurringPromptStaff.role) ? recurringPromptStaff.role : activeStandingRoles[0]?.value || 'bar_staff') as 'bar_staff' | 'door_staff' | 'security'}
          returnTo="staff"
          onClose={() => setRecurringPromptStaff(null)}
          onComplete={async () => {
            await load()
            setRecurringPromptStaff(null)
          }}
        />
      )}
      {bulkInviteOpen && (
        <div className={styles.modalBackdrop} onMouseDown={() => setBulkInviteOpen(false)}>
          <section className={styles.confirmModal} onMouseDown={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="bulk-invite-title">
            <div className={styles.modalHeader}>
              <div>
                <h2 id="bulk-invite-title">Send setup emails to your team?</h2>
                <p>We&apos;ll email everyone who hasn&apos;t set up their account yet.</p>
              </div>
              <button type="button" className={styles.closeButton} onClick={() => setBulkInviteOpen(false)}>×</button>
            </div>
            <div className={styles.confirmBody}>
              {bulkInviteRecipients.length > 0 ? (
                <div className={styles.recipientList} aria-label="Invite recipients">
                  {bulkInviteRecipients.map(member => (
                    <span key={member.id}>{member.name.trim().split(/\s+/)[0] || member.name}</span>
                  ))}
                </div>
              ) : (
                <p className={styles.empty}>No setup emails need to be sent right now.</p>
              )}
              {recentInviteCount > 0 && (
                <p className={styles.quietNote}>{recentInviteCount} invites were sent recently and won&apos;t be resent yet</p>
              )}
              <div className={styles.confirmActions}>
                <button type="button" className="btn btn-ghost" onClick={() => setBulkInviteOpen(false)} disabled={bulkInviteLoading}>Cancel</button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={sendBulkInvites}
                  disabled={bulkInviteLoading || bulkInviteRecipients.length === 0}
                >
                  {bulkInviteLoading ? 'Sending...' : `Send to ${bulkInviteRecipients.length} people`}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
