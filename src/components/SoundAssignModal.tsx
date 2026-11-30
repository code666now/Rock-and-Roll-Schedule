'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { Assignment, Event, Staff } from '@/lib/types'
import { filterActiveRoles, normalizeRoleList } from '@/lib/roles'
import styles from './SoundAssignModal.module.css'

type SoundAssignResult = {
  error?: string
  assigned?: number
  notified?: number
  email_status?: 'sent' | 'off' | 'failed'
  assigned_events?: Array<{
    id: number
    name: string
    date: string
    time: string | null
  }>
}

type AssignableRole = 'sound_engineer' | 'bar_staff' | 'door_staff' | 'security'
type StandingRole = Exclude<AssignableRole, 'sound_engineer'>
type StandingRule = {
  id: number
  staff_id: number
  role: StandingRole
  day_of_week: number
}

export type PostAssignStandingPrompt = {
  staffId: number
  role: StandingRole
  patternDay: number
  assignedEvents: Array<{
    id: number
    name: string
    date: string
    time: string | null
  }>
  emailStatus?: 'sent' | 'off' | 'failed'
  reminderDays?: number
}

const ROLE_CONFIGS: Record<AssignableRole, {
  label: string
  shortLabel: string
  personLabel: string
  personPlural: string
  actionLabel: string
}> = {
  sound_engineer: {
    label: 'Sound Engineer',
    shortLabel: 'Sound',
    personLabel: 'engineer',
    personPlural: 'Sound Engineers',
    actionLabel: 'Assign sound engineer',
  },
  bar_staff: {
    label: 'Bar Staff',
    shortLabel: 'Bar',
    personLabel: 'bar person',
    personPlural: 'Bar Staff',
    actionLabel: 'Assign bar',
  },
  door_staff: {
    label: 'Door Staff',
    shortLabel: 'Door',
    personLabel: 'door person',
    personPlural: 'Door Staff',
    actionLabel: 'Assign door',
  },
  security: {
    label: 'Security',
    shortLabel: 'Security',
    personLabel: 'security person',
    personPlural: 'Security',
    actionLabel: 'Assign security',
  },
}

type Props = {
  events: Event[]
  staff: Staff[]
  assignments: Assignment[]
  defaultRoles: string[]
  role?: AssignableRole
  initialMonth: number
  initialYear: number
  initialEventId?: number | null
  reminderHoursBefore?: number
  onClose: () => void
  onAssigned: () => Promise<void> | void
  onBatchNotified?: (staffId: number, notified: boolean) => void
  onPostAssignPattern?: (prompt: PostAssignStandingPrompt) => void
  onRemoveAssignment?: (assignment: Assignment) => void
  removedAssignmentIds?: number[]
  renderRemovalUndo?: (assignment: Assignment) => ReactNode
  showToast?: (message: string) => void
}

function normalizeRole(value: string | null | undefined) {
  return String(value || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_')
}

function staffMatchesRole(member: Staff, role: AssignableRole) {
  const staffRole = normalizeRole(member.role)
  if (role === 'sound_engineer') return staffRole === 'sound_engineer' || staffRole === 'sound' || staffRole === 'engineer'
  if (role === 'bar_staff') return staffRole === 'bar_staff' || staffRole === 'bar'
  if (role === 'door_staff') return staffRole === 'door_staff' || staffRole === 'door'
  return staffRole === 'security'
}

function monthTitle(year: number, month: number) {
  return new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function eventDateValue(event: Event) {
  return new Date(event.date.split('T')[0] + 'T12:00:00')
}

function fmtDate(dateStr: string) {
  const d = new Date(dateStr.split('T')[0] + 'T12:00:00')
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

function fmtTime(t: string | null) {
  if (!t) return ''
  const [h, m] = t.split(':')
  const hr = parseInt(h, 10)
  return `${hr > 12 ? hr - 12 : hr || 12}:${m}${hr >= 12 ? 'pm' : 'am'}`
}

function eventNeedsRole(event: Event, defaultRoles: string[], role: AssignableRole) {
  const roles = event.staffing_roles !== null && event.staffing_roles !== undefined
    ? filterActiveRoles(event.staffing_roles, defaultRoles)
    : normalizeRoleList(defaultRoles)
  return roles.includes(role)
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('') || '?'
}

function eventMonthMatches(event: Event, year: number, month: number) {
  const date = eventDateValue(event)
  return date.getFullYear() === year && date.getMonth() === month
}

function eventWeekday(event: Event) {
  return eventDateValue(event).getDay()
}

function dayName(day: number) {
  return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day] || `Day ${day}`
}

export default function SoundAssignModal({
  events,
  staff,
  assignments,
  defaultRoles,
  role = 'sound_engineer',
  initialMonth,
  initialYear,
  initialEventId,
  reminderHoursBefore,
  onClose,
  onAssigned,
  onBatchNotified,
  onPostAssignPattern,
  onRemoveAssignment,
  removedAssignmentIds = [],
  renderRemovalUndo,
  showToast,
}: Props) {
  const roleConfig = ROLE_CONFIGS[role]
  const eligibleStaff = useMemo(() => staff.filter(member => staffMatchesRole(member, role)), [staff, role])
  const [month, setMonth] = useState(initialMonth)
  const [year, setYear] = useState(initialYear)
  const [staffId, setStaffId] = useState<number | null>(eligibleStaff[0]?.id ?? null)
  const [selectedEventIds, setSelectedEventIds] = useState<number[]>(initialEventId ? [initialEventId] : [])
  const [notify, setNotify] = useState(true)
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState<SoundAssignResult | null>(null)
  const [standingRules, setStandingRules] = useState<StandingRule[]>([])

  const selectedStaff = eligibleStaff.find(member => member.id === staffId) || null
  const assignmentFor = (eventId: number) =>
    assignments.find(assignment => assignment.event_id === eventId && assignment.role === role)

  const roleRows = events
    .filter(event => !event.hidden_from_staffing)
    .filter(event => eventNeedsRole(event, defaultRoles, role))
    .filter(event => eventMonthMatches(event, year, month))
    .filter(event => {
      const assignment = assignmentFor(event.id)
      return !assignment || assignment.staff_id === staffId
    })
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))

  const selectableIds = roleRows
    .filter(event => !assignmentFor(event.id))
    .map(event => event.id)
  const selectedSelectableIds = selectedEventIds.filter(id => selectableIds.includes(id))
  const allSelectableSelected = selectableIds.length > 0 && selectableIds.every(id => selectedEventIds.includes(id))
  const supportsStandingRules = role !== 'sound_engineer'
  const selectedStandingRules = supportsStandingRules && selectedStaff
    ? standingRules.filter(rule => rule.staff_id === selectedStaff.id && rule.role === role)
    : []
  const existingStandingDays = selectedStandingRules.map(rule => rule.day_of_week)
  const existingStandingDay = existingStandingDays[0] ?? null
  const selectedDayCounts = new Map<number, number>()

  for (const event of events.filter(event => eventMonthMatches(event, year, month))) {
    if (selectedSelectableIds.includes(event.id)) {
      const day = eventWeekday(event)
      selectedDayCounts.set(day, (selectedDayCounts.get(day) || 0) + 1)
    }
  }

  function strongestSelectedPatternDay() {
    let best: { day: number; count: number } | null = null
    for (const [day, count] of Array.from(selectedDayCounts.entries())) {
      if (count >= 2 && (!best || count > best.count)) best = { day, count }
    }
    return best?.day ?? null
  }

  const standingNoteDay = existingStandingDay
  const existingStandingDaysKey = existingStandingDays.join(',')
  const selectableIdsKey = selectableIds.join(',')
  const roleRowsKey = roleRows.map(event => `${event.id}:${eventWeekday(event)}`).join(',')

  useEffect(() => {
    if (!supportsStandingRules) return
    let cancelled = false
    fetch('/api/standing-assignments', { cache: 'no-store' })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (cancelled || !Array.isArray(data)) return
        setStandingRules(data.map(rule => ({
          id: Number(rule.id),
          staff_id: Number(rule.staff_id),
          role: String(rule.role) as StandingRole,
          day_of_week: Number(rule.day_of_week),
        })).filter(rule =>
          Number.isInteger(rule.id) &&
          Number.isInteger(rule.staff_id) &&
          ['bar_staff', 'door_staff', 'security'].includes(rule.role) &&
          Number.isInteger(rule.day_of_week)
        ))
      })
      .catch(() => {
        if (!cancelled) setStandingRules([])
      })
    return () => { cancelled = true }
  }, [supportsStandingRules])

  useEffect(() => {
    const autoStandingEventIds = selectedStaff && existingStandingDays.length && selectableIds.length
      ? roleRows
        .filter(event => selectableIds.includes(event.id))
        .filter(event => existingStandingDays.includes(eventWeekday(event)))
        .map(event => event.id)
      : []
    if (!autoStandingEventIds.length) return
    setSelectedEventIds(current => {
      if (autoStandingEventIds.every(id => current.includes(id))) return current
      return Array.from(new Set([...current, ...autoStandingEventIds]))
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStaff?.id, existingStandingDaysKey, selectableIdsKey, roleRowsKey])

  function moveMonth(direction: -1 | 1) {
    const next = new Date(year, month + direction, 1)
    setYear(next.getFullYear())
    setMonth(next.getMonth())
    setSelectedEventIds([])
    setSuccess(null)
  }

  function toggleEvent(eventId: number) {
    if (!selectableIds.includes(eventId)) return
    setSelectedEventIds(current =>
      current.includes(eventId)
        ? current.filter(id => id !== eventId)
        : [...current, eventId]
    )
  }

  function toggleAll() {
    if (allSelectableSelected) {
      setSelectedEventIds(current => current.filter(id => !selectableIds.includes(id)))
    } else {
      setSelectedEventIds(current => Array.from(new Set([...current, ...selectableIds])))
    }
  }

  async function assignRole() {
    if (!selectedStaff || !selectedSelectableIds.length) return
    const postAssignmentPatternDay = supportsStandingRules && existingStandingDay === null
      ? strongestSelectedPatternDay()
      : null
    setSaving(true)
    try {
      const res = await fetch('/api/assignments/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_ids: selectedSelectableIds,
          staff_id: selectedStaff.id,
          role,
          notify,
        }),
      })
      const data: SoundAssignResult = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `${roleConfig.shortLabel} assignment failed`)
      setSelectedEventIds([])
      await onAssigned()
      onBatchNotified?.(selectedStaff.id, notify && data.email_status === 'sent')
      const assignedEvents = data.assigned_events || []
      if (postAssignmentPatternDay !== null && assignedEvents.length >= 2 && supportsStandingRules) {
        onClose()
        onPostAssignPattern?.({
          staffId: selectedStaff.id,
          role: role as StandingRole,
          patternDay: postAssignmentPatternDay,
          assignedEvents,
          emailStatus: data.email_status,
          reminderDays: Math.max(1, Math.ceil((reminderHoursBefore ?? 48) / 24)),
        })
        return
      }
      setSuccess(data)
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : `${roleConfig.shortLabel} assignment failed`)
    } finally {
      setSaving(false)
    }
  }

  if (success) {
    const emailCopy = notify
      ? success.email_status === 'sent'
        ? 'One email sent with all their shifts.'
        : success.email_status === 'failed'
          ? 'Email failed.'
          : 'Email notifications are off.'
      : 'No email sent.'
    const reminderDays = Math.max(1, Math.ceil((reminderHoursBefore ?? 24) / 24))
    return (
      <div className={styles.scrim} role="dialog" aria-modal="true" onMouseDown={event => {
        if (event.target === event.currentTarget) onClose()
      }}>
        <div className={styles.modal}>
          <section className={styles.success}>
            <div className={styles.topbar}>
              <span>{roleConfig.shortLabel} assigned</span>
              <button type="button" className={styles.close} onClick={onClose}>✕</button>
            </div>
            <div className={styles.successIcon}>✉</div>
            <div>
              <h2>{selectedStaff?.name || roleConfig.personLabel} is all set.</h2>
              <p>Assigned to {success.assigned || 0} show{(success.assigned || 0) === 1 ? '' : 's'} this month.</p>
              <p>Automatic reminders will go out {reminderDays} day{reminderDays === 1 ? '' : 's'} before each show.</p>
              <p>{emailCopy}</p>
            </div>
            <ul className={styles.successList}>
              {(success.assigned_events || []).map(event => (
                <li key={event.id}>
                  <span className={styles.successCheck}>✓</span>
                  <strong>{event.name}</strong>
                  <span>{fmtDate(event.date)}{event.time ? ` at ${fmtTime(event.time)}` : ''}</span>
                </li>
              ))}
            </ul>
            <div className={styles.successActions}>
              <button type="button" className={styles.confirm} onClick={() => setSuccess(null)}>Assign another {roleConfig.shortLabel.toLowerCase()} person</button>
              <button type="button" className={styles.secondary} onClick={onClose}>Done</button>
            </div>
          </section>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.scrim} role="dialog" aria-modal="true" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <div className={styles.modal}>
        <header className={styles.head}>
          <div className={styles.topbar}>
            <span>{roleConfig.label} assignments</span>
              <button type="button" className={styles.close} onClick={onClose}>✕</button>
            </div>
          <h2>{roleConfig.actionLabel}</h2>
          <p>Pick a {roleConfig.personLabel}, then select all the shows to assign them to. One email covers everything.</p>
        </header>

        <div className={styles.engineers} aria-label={roleConfig.personPlural}>
          {eligibleStaff.length ? eligibleStaff.map(member => (
            <button
              type="button"
              key={member.id}
              className={`${styles.engineerTab} ${staffId === member.id ? styles.engineerTabActive : ''}`}
              onClick={() => {
                setStaffId(member.id)
                setSelectedEventIds([])
              }}
            >
              <span className={styles.engineerAvatar}>{initials(member.name).slice(0, 1)}</span>
              {member.name}
              <span className={styles.engineerCheck}>✓</span>
            </button>
          )) : (
            <div className={styles.empty}>No {roleConfig.personPlural} found on the roster.</div>
          )}
        </div>

        {standingNoteDay !== null && selectedStaff && (
          <section className={styles.patternNote}>
            <strong>↻ {selectedStaff.name} has a recurring shift for {dayName(standingNoteDay)}s</strong>
            <span>Open {dayName(standingNoteDay)} {roleConfig.shortLabel.toLowerCase()} shifts are pre-selected.</span>
          </section>
        )}

        <div className={styles.monthBar}>
          <div className={styles.monthNav}>
            <button type="button" onClick={() => moveMonth(-1)} aria-label="Previous month">‹</button>
            <button type="button" onClick={() => moveMonth(1)} aria-label="Next month">›</button>
            <strong>{monthTitle(year, month)}</strong>
          </div>
          <span className={styles.monthHint}>Showing open {roleConfig.shortLabel.toLowerCase()} shifts only</span>
          <button type="button" className={styles.toggleAll} onClick={toggleAll} disabled={!selectableIds.length}>
            {allSelectableSelected ? 'Deselect all' : 'Select all'}
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.selectLabel}>Open shifts this month</div>
          {selectedStaff && roleRows.length ? (
            <div className={styles.shiftList}>
              {roleRows.map(event => {
                const assignment = assignmentFor(event.id)
                const assignedToStaff = assignment?.staff_id === staffId
                const selectable = !assignment
                const standingRule = Boolean(assignment?.standing_assignment_id)
                const removing = Boolean(assignment && removedAssignmentIds.includes(assignment.id))
                return (
                  <label key={event.id} className={`${styles.shiftRow} ${selectable ? '' : styles.shiftRowDim} ${removing ? styles.shiftRowRemoving : ''}`}>
                    <input
                      type="checkbox"
                      checked={!removing && (assignedToStaff || selectedEventIds.includes(event.id))}
                      disabled={!selectable}
                      onChange={() => toggleEvent(event.id)}
                    />
                    <span className={styles.shiftMain}>
                      <strong>{event.name}</strong>
                      <span className={assignedToStaff ? styles.alreadyText : ''}>
                        {fmtDate(event.date)}{assignedToStaff ? ` · Already assigned to ${selectedStaff.name}` : event.time ? ` · ${fmtTime(event.time)}` : ' · Time TBD'}
                      </span>
                    </span>
                    {standingRule && <span className={styles.standingBadge}>↻ Recurring shift</span>}
                    {assignment && removing && renderRemovalUndo ? (
                      <span className={styles.removedInline}>{renderRemovalUndo(assignment)}</span>
                    ) : assignedToStaff ? (
                      <>
                        <span className={styles.badge}>Assigned</span>
                        {onRemoveAssignment && (
                          <button
                            type="button"
                            className={styles.removeLink}
                            onClick={event => {
                              event.preventDefault()
                              event.stopPropagation()
                              onRemoveAssignment(assignment)
                            }}
                          >
                            {standingRule ? 'Remove for this show only' : 'Remove'}
                          </button>
                        )}
                      </>
                    ) : null}
                  </label>
                )
              })}
            </div>
          ) : selectedStaff ? (
            <div className={styles.empty}>No open or assigned {roleConfig.shortLabel.toLowerCase()} shifts for {selectedStaff.name} in {monthTitle(year, month)}.</div>
          ) : (
            <div className={styles.empty}>Choose a {roleConfig.personLabel} to see their month.</div>
          )}
        </div>

        <footer className={styles.footer}>
          <div className={styles.notify}>
            <span>
              <strong>Send {selectedStaff?.name?.split(' ')[0] || `this ${roleConfig.personLabel}`} one email</strong> with all their shifts
              <small>One summary email instead of one per show — always on by default</small>
            </span>
            <button
              type="button"
              aria-pressed={notify}
              className={`${styles.toggle} ${notify ? '' : styles.toggleOff}`}
              onClick={() => setNotify(current => !current)}
            />
          </div>
          <div className={styles.footerActions}>
            <button
              type="button"
              className={styles.confirm}
              disabled={!selectedStaff || selectedSelectableIds.length === 0 || saving}
              aria-busy={saving}
              onClick={assignRole}
            >
              {saving ? 'Assigning...' : notify
                ? `Assign to ${selectedSelectableIds.length} show${selectedSelectableIds.length === 1 ? '' : 's'} + notify`
                : `Assign to ${selectedSelectableIds.length} show${selectedSelectableIds.length === 1 ? '' : 's'} silently`}
            </button>
            <button type="button" className={styles.cancel} onClick={onClose}>Cancel</button>
            <span>{selectedSelectableIds.length} selected</span>
          </div>
        </footer>
      </div>
    </div>
  )
}
