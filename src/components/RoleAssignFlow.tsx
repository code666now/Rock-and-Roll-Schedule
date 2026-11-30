'use client'

import { useEffect, useMemo, useState } from 'react'
import { Assignment, Event, Staff } from '@/lib/types'
import { filterActiveRoles, normalizeRoleList } from '@/lib/roles'
import styles from './RoleAssignFlow.module.css'

type RoleAssignRole = 'bar_staff' | 'door_staff'
type StandingRule = {
  id: number
  staff_id: number
  role: RoleAssignRole
  day_of_week: number
  shift_start_time?: string | null
  shift_end_time?: string | null
}

type AssignResult = {
  assigned?: number
  email_status?: 'sent' | 'off' | 'failed'
  assigned_events?: Array<{
    id: number
    name: string
    date: string
    time: string | null
  }>
  error?: string
}

type Props = {
  events: Event[]
  staff: Staff[]
  assignments: Assignment[]
  defaultRoles: string[]
  role: RoleAssignRole
  initialMonth: number
  initialYear: number
  initialEventId?: number | null
  reminderHoursBefore?: number
  onClose: () => void
  onAssigned: () => Promise<void> | void
  onBatchNotified?: (staffId: number, notified: boolean) => void
  showToast?: (message: string) => void
}

const DAYS = [
  { value: 0, short: 'SUN', label: 'Sunday', plural: 'Sundays' },
  { value: 1, short: 'MON', label: 'Monday', plural: 'Mondays' },
  { value: 2, short: 'TUE', label: 'Tuesday', plural: 'Tuesdays' },
  { value: 3, short: 'WED', label: 'Wednesday', plural: 'Wednesdays' },
  { value: 4, short: 'THU', label: 'Thursday', plural: 'Thursdays' },
  { value: 5, short: 'FRI', label: 'Friday', plural: 'Fridays' },
  { value: 6, short: 'SAT', label: 'Saturday', plural: 'Saturdays' },
]

const ROLE_COPY: Record<RoleAssignRole, { label: string; short: string; noun: string; person: string }> = {
  bar_staff: { label: 'Bar Staff', short: 'Bar', noun: 'bar', person: 'bar person' },
  door_staff: { label: 'Door Staff', short: 'Door', noun: 'door', person: 'door person' },
}

function normalizeRole(value: string | null | undefined) {
  return String(value || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_')
}

function staffMatchesRole(member: Staff, role: RoleAssignRole) {
  const staffRole = normalizeRole(member.role)
  if (role === 'bar_staff') return staffRole === 'bar_staff' || staffRole === 'bar'
  return staffRole === 'door_staff' || staffRole === 'door'
}

function eventDateValue(event: Event) {
  return new Date(event.date.split('T')[0] + 'T12:00:00')
}

function eventWeekday(event: Event) {
  return eventDateValue(event).getDay()
}

function eventMonthMatches(event: Event, year: number, month: number) {
  const date = eventDateValue(event)
  return date.getFullYear() === year && date.getMonth() === month
}

function eventNeedsRole(event: Event, defaultRoles: string[], role: RoleAssignRole) {
  const roles = event.staffing_roles !== null && event.staffing_roles !== undefined
    ? filterActiveRoles(event.staffing_roles, defaultRoles)
    : normalizeRoleList(defaultRoles)
  return roles.includes(role)
}

function monthTitle(year: number, month: number) {
  return new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
}

function fmtDate(dateStr: string) {
  const date = new Date(dateStr.split('T')[0] + 'T12:00:00')
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

function fmtTime(t: string | null) {
  if (!t) return ''
  const [h, m] = t.split(':')
  const hr = parseInt(h, 10)
  return `${hr > 12 ? hr - 12 : hr || 12}:${m}${hr >= 12 ? 'pm' : 'am'}`
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') || '?'
}

function titleCaseName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map(part => part
      .split(/([-'])/)
      .map(piece => piece === '-' || piece === "'" ? piece : piece.charAt(0).toUpperCase() + piece.slice(1).toLowerCase())
      .join(''))
    .join(' ')
}

function firstName(name: string) {
  return titleCaseName(name).split(/\s+/).filter(Boolean)[0] || titleCaseName(name)
}

function todayValue() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function dayLabel(day: number) {
  return DAYS.find(item => item.value === day)?.label || `Day ${day}`
}

function dayPlural(day: number) {
  return DAYS.find(item => item.value === day)?.plural || `Day ${day}s`
}

function selectedDayNames(days: number[]) {
  return days.slice().sort((a, b) => a - b).map(dayLabel)
}

function reminderDayPhrase(days: number) {
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

function normalizeTimeValue(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return null
  const twentyFourHour = trimmed.match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
  if (twentyFourHour) return `${twentyFourHour[1].padStart(2, '0')}:${twentyFourHour[2]}`
  const twelveHour = trimmed.match(/^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)$/i)
  if (!twelveHour) return null
  let hour = Number(twelveHour[1])
  const minute = twelveHour[2] || '00'
  const meridiem = twelveHour[3].toLowerCase()
  if (hour < 1 || hour > 12) return null
  if (meridiem === 'pm' && hour !== 12) hour += 12
  if (meridiem === 'am' && hour === 12) hour = 0
  return `${String(hour).padStart(2, '0')}:${minute}`
}

function selectedDaysLabel(days: number[]) {
  if (!days.length) return 'Tap a day to select it'
  return days.slice().sort((a, b) => a - b).map(dayPlural).join(' + ') + ' selected'
}

function isLikelyPersonalEvent(event: Event) {
  const text = `${event.name || ''} ${event.notes || ''}`.toLowerCase()
  return [
    'street cleaning',
    'move car',
    'bookkeeping',
    'reconciliation',
    'meeting',
    'read book',
    'self care',
    'statement of information',
    'dentist',
    'doctor',
    'personal',
  ].some(token => text.includes(token))
}

export default function RoleAssignFlow({
  events,
  staff,
  assignments,
  defaultRoles,
  role,
  initialMonth,
  initialYear,
  initialEventId,
  reminderHoursBefore,
  onClose,
  onAssigned,
  onBatchNotified,
  showToast,
}: Props) {
  const copy = ROLE_COPY[role]
  const [stage, setStage] = useState<'picker' | 'days' | 'shows' | 'success'>('picker')
  const [path, setPath] = useState<Array<'days' | 'shows' | 'success'>>([])
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null)
  const [standingRules, setStandingRules] = useState<StandingRule[]>([])
  const [selectedDays, setSelectedDays] = useState<number[]>([])
  const [selectedEventIds, setSelectedEventIds] = useState<number[]>(initialEventId ? [initialEventId] : [])
  const [showAllShows, setShowAllShows] = useState(false)
  const [notify, setNotify] = useState(true)
  const [saving, setSaving] = useState(false)
  const [success, setSuccess] = useState<AssignResult | null>(null)
  const [createdDays, setCreatedDays] = useState<number[]>([])
  const [pickerLeaving, setPickerLeaving] = useState(false)
  const [shiftStartTime, setShiftStartTime] = useState('20:00')
  const [shiftEndMode, setShiftEndMode] = useState('close')
  const [customShiftEndTime, setCustomShiftEndTime] = useState('')

  const eligibleStaff = useMemo(() => staff.filter(member => staffMatchesRole(member, role)), [staff, role])
  const selectedStaff = eligibleStaff.find(member => member.id === selectedStaffId) || null
  const selectedRules = selectedStaff ? standingRules.filter(rule => rule.staff_id === selectedStaff.id && rule.role === role) : []
  const existingRuleDays = Array.from(new Set(selectedRules.map(rule => rule.day_of_week))).sort((a, b) => a - b)

  const monthEvents = useMemo(() => events
    .filter(event => !event.hidden_from_staffing)
    .filter(event => !isLikelyPersonalEvent(event))
    .filter(event => eventNeedsRole(event, defaultRoles, role))
    .filter(event => eventMonthMatches(event, initialYear, initialMonth))
    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`)),
  [defaultRoles, events, initialMonth, initialYear, role])

  const assignmentFor = (eventId: number) => assignments.find(assignment => assignment.event_id === eventId && assignment.role === role)

  const openEvents = monthEvents.filter(event => !assignmentFor(event.id))
  const matchingDayEvents = selectedDays.length
    ? openEvents.filter(event => selectedDays.includes(eventWeekday(event)))
    : []
  const selectedOpenEvents = selectedEventIds
    .map(id => openEvents.find(event => event.id === id))
    .filter((event): event is Event => Boolean(event))
    .filter(event => !selectedDays.length || selectedDays.includes(eventWeekday(event)))
  const dedupedSelectedOpenEvents = Array.from(new Map(selectedOpenEvents.map(event => [event.id, event])).values())
  const extraEvents = openEvents
    .filter(event => !dedupedSelectedOpenEvents.some(selectedEvent => selectedEvent.id === event.id))
  const hasSelectedDayShifts = !selectedDays.length || matchingDayEvents.length > 0
  const shouldAutoExpandFullList = selectedDays.length > 0 && !hasSelectedDayShifts
  const visibleExtraEvents = showAllShows || !selectedDays.length || shouldAutoExpandFullList ? extraEvents : []
  const visibleEvents = [...dedupedSelectedOpenEvents, ...visibleExtraEvents]
  const selectedVisibleEventIds = visibleEvents.filter(event => selectedEventIds.includes(event.id)).map(event => event.id)
  const selectedVisibleCount = selectedVisibleEventIds.length
  const reminderDays = Math.max(1, Math.ceil((reminderHoursBefore ?? 48) / 24))
  const clearPatternDay = useMemo(() => {
    if (initialEventId) {
      const event = events.find(item => item.id === initialEventId)
      if (event) return eventWeekday(event)
    }
    if (selectedStaffId) {
      const counts = new Map<number, number>()
      for (const event of monthEvents) {
        const assignment = assignments.find(item => item.event_id === event.id && item.role === role && item.staff_id === selectedStaffId)
        if (!assignment) continue
        const day = eventWeekday(event)
        counts.set(day, (counts.get(day) || 0) + 1)
      }
      const best = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]
      if (best && best[1] >= 2) return best[0]
    }
    return null
  }, [assignments, events, initialEventId, monthEvents, role, selectedStaffId])
  const detectedDay = clearPatternDay ?? (openEvents[0] ? eventWeekday(openEvents[0]) : 5)

  useEffect(() => {
    let cancelled = false
    fetch('/api/standing-assignments', { cache: 'no-store' })
      .then(res => res.ok ? res.json() : [])
      .then(data => {
        if (cancelled || !Array.isArray(data)) return
        setStandingRules(data.map(rule => ({
          id: Number(rule.id),
          staff_id: Number(rule.staff_id),
          role: String(rule.role) as RoleAssignRole,
          day_of_week: Number(rule.day_of_week),
          shift_start_time: typeof rule.shift_start_time === 'string' ? rule.shift_start_time : null,
          shift_end_time: typeof rule.shift_end_time === 'string' ? rule.shift_end_time : null,
        })).filter(rule => Number.isInteger(rule.id) && Number.isInteger(rule.staff_id) && ['bar_staff', 'door_staff'].includes(rule.role)))
      })
      .catch(() => {
        if (!cancelled) setStandingRules([])
      })
    return () => { cancelled = true }
  }, [])

  function go(next: 'days' | 'shows' | 'success') {
    setStage(next)
    setPath(current => [...current, next])
  }

  function continueFromPicker() {
    if (!selectedStaff) return
    const days = existingRuleDays.length ? existingRuleDays : [detectedDay]
    setSelectedDays(days)
    setPickerLeaving(true)
    window.setTimeout(() => {
      if (existingRuleDays.length) {
        const ids = openEvents.filter(event => days.includes(eventWeekday(event))).map(event => event.id)
        setSelectedEventIds(ids)
        setShowAllShows(ids.length === 0)
        go('shows')
      } else {
        go('days')
      }
    }, 300)
  }

  function toggleDay(day: number) {
    setSelectedDays(current => current.includes(day) ? current.filter(item => item !== day) : [...current, day])
  }

  function continueToShows(skipRegular = false) {
    const days = skipRegular ? [] : selectedDays.length ? selectedDays : [detectedDay]
    setSelectedDays(days)
    const ids = days.length ? openEvents.filter(event => days.includes(eventWeekday(event))).map(event => event.id) : []
    setSelectedEventIds(ids)
    setShowAllShows(!days.length || ids.length === 0)
    go('shows')
  }

  function toggleShow(eventId: number) {
    if (!openEvents.some(event => event.id === eventId)) return
    setSelectedEventIds(current => current.includes(eventId) ? current.filter(id => id !== eventId) : [...current, eventId])
  }

  function toggleAllVisible() {
    const visibleIds = visibleEvents.map(event => event.id)
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedEventIds.includes(id))
    setSelectedEventIds(current => allSelected
      ? current.filter(id => !visibleIds.includes(id))
      : Array.from(new Set([...current, ...visibleIds])))
  }

  async function createMissingStandingRules() {
    if (!selectedStaff || !selectedDays.length || existingRuleDays.length) return []
    const newDays: number[] = []
    const normalizedShiftStart = shiftStartTime === '20:00' ? null : normalizeTimeValue(shiftStartTime)
    const normalizedShiftEnd = shiftEndMode === 'custom' ? normalizeTimeValue(customShiftEndTime) : shiftEndMode === 'close' ? null : shiftEndMode
    for (const day of selectedDays) {
      const res = await fetch('/api/standing-assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staff_id: selectedStaff.id,
          role,
          day_of_week: day,
          shift_start_time: normalizedShiftStart,
          shift_end_time: normalizedShiftEnd,
          active_from: todayValue(),
          active_until: null,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not create recurring shift')
      newDays.push(day)
    }
    setCreatedDays(newDays)
    return newDays
  }

  async function assignShows(notifyStaff = notify) {
    if (!selectedStaff || selectedVisibleCount === 0) return
    setSaving(true)
    try {
      const standingDays = await createMissingStandingRules()
      const res = await fetch('/api/assignments/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_ids: selectedVisibleEventIds,
          staff_id: selectedStaff.id,
          role,
          notify: notifyStaff,
        }),
      })
      const data: AssignResult = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || `${copy.short} assignment failed`)
      setSuccess(data)
      setNotify(notifyStaff)
      await onAssigned()
      onBatchNotified?.(selectedStaff.id, notifyStaff && data.email_status === 'sent')
      if (!standingDays.length && existingRuleDays.length) setCreatedDays(existingRuleDays)
      go('success')
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : `${copy.short} assignment failed`)
    } finally {
      setSaving(false)
    }
  }

  function back() {
    if (stage === 'days') return
    setPath(current => {
      const next = current.slice(0, -1)
      const previous = next[next.length - 1] || 'days'
      setStage(previous)
      return next
    })
  }

  function resetForAnother() {
    setStage('picker')
    setPath([])
    setSelectedStaffId(null)
    setSelectedDays([])
    setSelectedEventIds(initialEventId ? [initialEventId] : [])
    setShowAllShows(false)
    setNotify(true)
    setSuccess(null)
    setCreatedDays([])
    setPickerLeaving(false)
    setShiftStartTime('20:00')
    setShiftEndMode('close')
    setCustomShiftEndTime('')
  }

  const progress = stage === 'days' ? 33 : stage === 'shows' ? 66 : stage === 'success' ? 100 : 0
  const counter = stage === 'days' ? '01 / 03' : stage === 'shows' ? '02 / 03' : stage === 'success' ? '03 / 03' : ''
  const selectedDaySummary = selectedDays.length ? selectedDays.slice().sort((a, b) => a - b).map(dayPlural).join(' + ') : ''
  const noSelectedDayShiftMessage = selectedDays.length > 0 && !hasSelectedDayShifts && selectedStaff
    ? `No ${selectedDays.slice().sort((a, b) => a - b).map(day => dayLabel(day).toLowerCase()).join(' or ')} shows this month — use Add more shows to assign ${firstName(selectedStaff.name)} to other dates.`
    : ''
  const staffDisplayName = selectedStaff ? titleCaseName(selectedStaff.name) : ''
  const staffFirstName = selectedStaff ? firstName(selectedStaff.name) : ''
  const dynamicDayQuestion = clearPatternDay !== null && selectedDays.length === 1
    ? `Does ${staffFirstName} work ${copy.short} every ${dayLabel(selectedDays[0])}?`
    : `When does ${staffFirstName} work ${copy.short}?`

  return (
    <>
      {stage === 'picker' && (
        <div className={`${styles.scrim} ${pickerLeaving ? styles.scrimLeaving : ''}`} role="dialog" aria-modal="true">
          <div className={styles.pickerModal}>
            <header className={styles.pickerHead}>
              <span>{copy.label} · {monthTitle(initialYear, initialMonth)}</span>
              <h2>Who are we scheduling?</h2>
              <p>Pick a {copy.person} — then we&apos;ll sort out their shows.</p>
            </header>
            <div className={styles.pickerList}>
              {eligibleStaff.length ? eligibleStaff.map(member => {
                const rules = standingRules.filter(rule => rule.staff_id === member.id && rule.role === role)
                return (
                  <button
                    type="button"
                    key={member.id}
                    className={`${styles.pickerPerson} ${selectedStaffId === member.id ? styles.pickerPersonSelected : ''}`}
                    onClick={() => setSelectedStaffId(member.id)}
                  >
                    <span className={styles.avatar}>{initials(member.name).slice(0, 1)}</span>
                    <span>
                      <strong>{titleCaseName(member.name)}</strong>
                      <em>{copy.short} · {member.status === 'active' ? 'Active' : 'Not active'}</em>
                      {rules.length > 0 && <small>↻ {rules.map(rule => dayPlural(rule.day_of_week)).join(' + ')} covered automatically</small>}
                    </span>
                    <b>✓</b>
                  </button>
                )
              }) : (
                <div className={styles.empty}>No {copy.label.toLowerCase()} on the roster.</div>
              )}
            </div>
            <footer className={styles.pickerFooter}>
              <button type="button" className={styles.continueButton} disabled={!selectedStaff} onClick={continueFromPicker}>Continue →</button>
              <button type="button" className={styles.cancelButton} onClick={onClose}>Cancel</button>
            </footer>
          </div>
        </div>
      )}

      {stage !== 'picker' && (
        <div className={styles.flowShell} role="dialog" aria-modal="true" aria-label={`Assign ${copy.short.toLowerCase()} flow`}>
          <div className={styles.progressTrack} />
          <div className={styles.progressFill} style={{ width: `${progress}%` }} />
          <div className={styles.stepCounter}>{counter}</div>
          <button type="button" className={`${styles.backButton} ${stage === 'days' || stage === 'success' ? styles.hidden : ''}`} onClick={back}>‹</button>
          <button type="button" className={styles.closeButton} onClick={onClose} aria-label="Close assignment flow">×</button>

          {stage === 'days' && selectedStaff && (
            <section className={styles.screen}>
              <div className={styles.confirmedBanner}>
                <span>{initials(selectedStaff.name).slice(0, 1)}</span>
                <p><strong>{staffDisplayName}</strong> is on your {copy.noun} team.</p>
                <b>✓</b>
              </div>
              <span className={styles.eyebrow}>{copy.label} · Regular schedule</span>
              <h2>{dynamicDayQuestion}</h2>
              <p>Tap the days they work — we&apos;ll fill those shifts in automatically every month.</p>
              <div className={styles.dayGrid}>
                {DAYS.map(day => (
                  <button
                    type="button"
                    key={day.value}
                    className={`${styles.dayCell} ${selectedDays.includes(day.value) ? styles.dayCellActive : ''}`}
                    onClick={() => toggleDay(day.value)}
                  >
                    <span>{day.short}</span>
                    {selectedDays.includes(day.value) && <i />}
                  </button>
                ))}
              </div>
              <div className={styles.daySelectedLabel}>{selectedDaysLabel(selectedDays)}</div>
              <div className={styles.timeSection}>
                <div className={styles.timeSectionLabel}>SHIFT TIMES — OPTIONAL</div>
                <p>Leave blank to use each show&apos;s actual times.</p>
                <div className={styles.timeRow}>
                  <label className={styles.timeBlock}>
                    <span>STARTS</span>
                    <input
                      type="time"
                      value={shiftStartTime}
                      placeholder="e.g. 8:00 PM"
                      onChange={event => setShiftStartTime(event.target.value)}
                    />
                  </label>
                  <label className={styles.timeBlock}>
                    <span>UNTIL</span>
                    {shiftEndMode === 'custom' ? (
                      <input
                        type="time"
                        value={customShiftEndTime}
                        placeholder="e.g. 1:00 AM"
                        onChange={event => setCustomShiftEndTime(event.target.value)}
                      />
                    ) : (
                      <select value={shiftEndMode} onChange={event => setShiftEndMode(event.target.value)}>
                        <option value="close">Close</option>
                        <option value="23:00">11:00 PM</option>
                        <option value="00:00">Midnight</option>
                        <option value="01:00">1:00 AM</option>
                        <option value="02:00">2:00 AM</option>
                        <option value="custom">Specific time...</option>
                      </select>
                    )}
                  </label>
                </div>
              </div>
              <button type="button" className={styles.primaryButton} onClick={() => continueToShows(false)}>Continue →</button>
              <button type="button" className={styles.skipButton} onClick={() => continueToShows(true)}>Skip — I&apos;ll pick shows manually</button>
            </section>
          )}

          {stage === 'shows' && selectedStaff && (
            <section className={styles.screen}>
              <span className={styles.eyebrow}>{staffFirstName}&apos;s {selectedDays.length ? 'regular' : copy.short.toLowerCase()} shows · {monthTitle(initialYear, initialMonth)}</span>
              <h2>{selectedDays.length ? `Here are ${staffFirstName}'s regular shows this month.` : 'Which shows this month?'}</h2>
              <p>{selectedDays.length ? `${selectedDaySummary} are pre-selected. Add more if needed, then assign and notify.` : `Select the shows to assign ${staffFirstName} to, then assign and notify.`}</p>
              <div className={styles.showListWrap}>
                <div className={styles.showListHead}>
                  <span>{selectedDays.length ? `${selectedDaySummary} · ${monthTitle(initialYear, initialMonth)}` : `All open ${copy.short.toLowerCase()} shows`}</span>
                  <button type="button" onClick={toggleAllVisible}>Select all</button>
                </div>
                {noSelectedDayShiftMessage && <div className={styles.noMatchesNote}>{noSelectedDayShiftMessage}</div>}
                <div className={styles.showItems}>
                  {visibleEvents.length ? visibleEvents.map(event => {
                    const checked = selectedEventIds.includes(event.id)
                    const standing = selectedDays.includes(eventWeekday(event))
                    return (
                      <label key={event.id} className={`${styles.showItem} ${checked && standing ? styles.showItemPreselected : ''}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleShow(event.id)} />
                        <span className={styles.fakeBox}>{checked ? '✓' : ''}</span>
                        <span className={styles.showInfo}>
                          <strong>{event.name}</strong>
                          <em>{fmtDate(event.date)}{event.time ? ` · ${fmtTime(event.time)}` : ''}</em>
                        </span>
                        {standing && <b>↻ {dayLabel(eventWeekday(event)).slice(0, 3)}</b>}
                      </label>
                    )
                  }) : (
                    <div className={styles.empty}>No assignable {copy.short.toLowerCase()} shows this month.</div>
                  )}
                </div>
                {selectedDays.length > 0 && extraEvents.length > 0 && !showAllShows && (
                  <button type="button" className={styles.keepAdding} onClick={() => setShowAllShows(true)}>+ Add more shows from this month</button>
                )}
              </div>
              <div className={styles.notifyRow}>
                <span>
                  <strong>Send {staffFirstName} one email with all their shifts</strong>
                  <em>One summary email — not one per show</em>
                </span>
                <button type="button" className={`${styles.toggle} ${notify ? '' : styles.toggleOff}`} onClick={() => setNotify(current => !current)} aria-pressed={notify} />
              </div>
              <button type="button" className={styles.primaryButton} disabled={!selectedVisibleCount || saving} onClick={() => assignShows(notify)}>
                {saving ? 'Assigning...' : `Assign ${selectedVisibleCount} show${selectedVisibleCount === 1 ? '' : 's'} + notify`}
              </button>
              <button type="button" className={styles.skipButton} disabled={!selectedVisibleCount || saving} onClick={() => assignShows(false)}>Assign without notifying</button>
            </section>
          )}

          {stage === 'success' && selectedStaff && success && (
            <section className={styles.screen}>
              <div className={styles.successIcon}>✉</div>
              <h2>{staffFirstName} is all set.</h2>
              <p>Assigned to {success.assigned || success.assigned_events?.length || 0} show{(success.assigned || success.assigned_events?.length || 0) === 1 ? '' : 's'}. {notify && success.email_status === 'sent' ? 'One email sent with their full schedule.' : notify ? 'Email status saved.' : 'No email sent.'}</p>
              <div className={styles.successCard}>
                {selectedDays.length > 0 && (
                  <div className={styles.successRule}>↻ Recurring shift created: {staffFirstName} works {copy.short} every {selectedDayNames(createdDays.length ? createdDays : selectedDays).join(' + ')}</div>
                )}
                {(success.assigned_events || []).map(event => (
                  <div key={event.id} className={styles.successRow}>
                    <span>✓</span>
                    <p><strong>{event.name}</strong> · {fmtDate(event.date)}</p>
                  </div>
                ))}
                <small>Automatic reminders go out {reminderDayPhrase(reminderDays)} before each show.</small>
              </div>
              <div className={styles.successActions}>
                <button type="button" className={styles.anotherButton} onClick={resetForAnother}>Assign another {copy.noun} person</button>
                <button type="button" className={styles.doneButton} onClick={onClose}>Done</button>
              </div>
            </section>
          )}
        </div>
      )}
    </>
  )
}
