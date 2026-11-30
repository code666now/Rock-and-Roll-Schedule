'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Nav from '@/components/Nav'
import RecurringSetupFlow from '@/components/RecurringSetupFlow'
import { useConfirm } from '@/components/ConfirmDialog'
import { Staff } from '@/lib/types'
import styles from './standing-assignments.module.css'

type MatrixRoleValue = 'bar_staff' | 'door_staff' | 'security'

type MatrixEntry = {
  event_id: number
  event_name: string
  event_time: string | null
  staff_name: string
  state: 'filled' | 'adjusted' | 'skipped'
  label: string
  detail: string
}

type MatrixDay = {
  date: string
  day_of_week: number
  label: string
  events: Array<{ id: number; name: string; time: string | null }>
}

type MatrixRole = {
  role: MatrixRoleValue
  label: string
  icon: string
  rule_count: number
  cells: Array<{ date: string; entries: MatrixEntry[] }>
}

type MatrixRule = {
  id: number
  staff_id: number
  staff_name: string
  staff_email: string | null
  staff_role: string
  staff_sub_role: string | null
  role: MatrixRoleValue
  day_of_week: number
  shift_start_time: string | null
  shift_end_time: string | null
  active_from: string | null
  active_until: string | null
}

type MatrixAssignment = {
  id: number
  event_id: number
  staff_id: number
  staff_name: string
  role: MatrixRoleValue
  sub_role: string | null
}

type MatrixResponse = {
  week_start: string
  week_end: string
  days: MatrixDay[]
  rules: MatrixRule[]
  assignments: MatrixAssignment[]
  roles: MatrixRole[]
}

type DrawerTarget = {
  role: MatrixRole
  day: MatrixDay
  focusRuleId?: number
}

type EditForm = {
  staff_id: string
  role: MatrixRoleValue
  day_of_week: string
  shift_start_time: string
  shift_end_time: string
  active_from: string
  active_until: string
}

type ReplacementForm = {
  event_id: string
  staff_id: string
}

const WEEKDAYS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
]

function toDateOnly(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function weekStartFor(date: Date) {
  const next = new Date(date)
  const day = next.getDay()
  next.setDate(next.getDate() + (day === 0 ? -6 : 1 - day))
  return next
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function formatWeekRange(start: string, end: string) {
  const startDate = new Date(`${start}T12:00:00`)
  const endDate = new Date(`${end}T12:00:00`)
  const startText = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const endText = endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  return `${startText} - ${endText}`
}

function formatTime(value: string | null) {
  if (!value) return ''
  const [hourValue, minuteValue] = value.split(':')
  const hour = Number(hourValue)
  if (!Number.isFinite(hour)) return value
  return `${hour > 12 ? hour - 12 : hour || 12}:${minuteValue || '00'}${hour >= 12 ? 'pm' : 'am'}`
}

function dayName(value: number) {
  return WEEKDAYS.find(day => day.value === value)?.label || `Day ${value}`
}

function dateInputValue(value: string | null) {
  return value ? value.slice(0, 10) : ''
}

function timeInputValue(value: string | null) {
  return value ? value.slice(0, 5) : ''
}

function roleSubLabel(rule: MatrixRule) {
  if (rule.role === 'bar_staff' && rule.staff_sub_role) return rule.staff_sub_role
  if (rule.role === 'bar_staff') return 'Bar Staff'
  if (rule.role === 'door_staff') return 'Door Staff'
  return 'Security'
}

function normalizeSubRole(value: string | null | undefined) {
  const normalized = String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_')
  if (normalized === 'barback') return 'bar_back'
  if (normalized === 'bartender' || normalized === 'bar_back') return normalized
  return ''
}

function shiftLabel(rule: Pick<MatrixRule, 'shift_start_time' | 'shift_end_time'>) {
  const start = formatTime(rule.shift_start_time)
  const end = formatTime(rule.shift_end_time)
  if (!start && !end) return 'Use each show time'
  if (start && !end) return `${start} until close`
  if (start && end) return `${start} - ${end}`
  return `Until ${end}`
}

function ruleToForm(rule: MatrixRule): EditForm {
  return {
    staff_id: String(rule.staff_id),
    role: rule.role,
    day_of_week: String(rule.day_of_week),
    shift_start_time: timeInputValue(rule.shift_start_time),
    shift_end_time: timeInputValue(rule.shift_end_time),
    active_from: dateInputValue(rule.active_from),
    active_until: dateInputValue(rule.active_until),
  }
}

export default function StandingAssignmentsPage() {
  const confirmAction = useConfirm()
  const [weekStart, setWeekStart] = useState(() => toDateOnly(weekStartFor(new Date())))
  const [matrix, setMatrix] = useState<MatrixResponse | null>(null)
  const [staff, setStaff] = useState<Staff[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [flowOpen, setFlowOpen] = useState<{ role?: MatrixRoleValue; day?: number } | null>(null)
  const [drawerTarget, setDrawerTarget] = useState<DrawerTarget | null>(null)
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<EditForm | null>(null)
  const [savingRuleId, setSavingRuleId] = useState<number | null>(null)
  const [pauseRule, setPauseRule] = useState<MatrixRule | null>(null)
  const [pauseDate, setPauseDate] = useState('')
  const [drawerError, setDrawerError] = useState('')
  const [drawerMessage, setDrawerMessage] = useState('')
  const [replacementRule, setReplacementRule] = useState<MatrixRule | null>(null)
  const [replacementForm, setReplacementForm] = useState<ReplacementForm | null>(null)

  const loadMatrix = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [matrixRes, staffRes] = await Promise.all([
        fetch(`/api/standing-assignments/matrix?week=${weekStart}`, { cache: 'no-store' }),
        fetch('/api/staff', { cache: 'no-store' }),
      ])
      if (!matrixRes.ok) throw new Error('Failed to load recurring shifts')
      setMatrix(await matrixRes.json())
      setStaff(staffRes.ok ? await staffRes.json() : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recurring shifts')
    } finally {
      setLoading(false)
    }
  }, [weekStart])

  useEffect(() => {
    loadMatrix()
  }, [loadMatrix])

  const weekLabel = useMemo(() => {
    if (!matrix) return ''
    return formatWeekRange(matrix.week_start, matrix.week_end)
  }, [matrix])

  function moveWeek(days: number) {
    setWeekStart(current => toDateOnly(addDays(new Date(`${current}T12:00:00`), days)))
  }

  function goToday() {
    setWeekStart(toDateOnly(weekStartFor(new Date())))
  }

  const drawerRules = useMemo(() => {
    if (!matrix || !drawerTarget) return []
    return matrix.rules.filter(rule => rule.role === drawerTarget.role.role && rule.day_of_week === drawerTarget.day.day_of_week)
  }, [drawerTarget, matrix])

  const activeStaffForRole = useMemo(() => {
    if (!editForm) return []
    return staff.filter(member => member.role === editForm.role && (member.status === 'active' || String(member.id) === editForm.staff_id))
  }, [editForm, staff])

  function openDrawer(role: MatrixRole, day: MatrixDay, focusRuleId?: number) {
    setDrawerTarget({ role, day, focusRuleId })
    setEditingRuleId(null)
    setEditForm(null)
    setPauseRule(null)
    setPauseDate('')
    setDrawerError('')
    setDrawerMessage('')
    setReplacementRule(null)
    setReplacementForm(null)
  }

  function closeDrawer() {
    setDrawerTarget(null)
    setEditingRuleId(null)
    setEditForm(null)
    setPauseRule(null)
    setPauseDate('')
    setDrawerError('')
    setDrawerMessage('')
    setReplacementRule(null)
    setReplacementForm(null)
  }

  function startEditRule(rule: MatrixRule) {
    setEditingRuleId(rule.id)
    setEditForm(ruleToForm(rule))
    setPauseRule(null)
    setReplacementRule(null)
    setReplacementForm(null)
    setDrawerError('')
    setDrawerMessage('')
  }

  function staffMatchesDrawerRule(member: Staff, rule: MatrixRule) {
    if (member.role !== rule.role) return false
    if (rule.role === 'bar_staff') return normalizeSubRole(member.sub_role) === normalizeSubRole(rule.staff_sub_role)
    return true
  }

  function eligibleCoverStaff(rule: MatrixRule) {
    return staff.filter(member => member.id !== rule.staff_id && staffMatchesDrawerRule(member, rule))
  }

  function assignmentForRuleShow(rule: MatrixRule, eventId: number) {
    return matrix?.assignments.find(assignment =>
      assignment.event_id === eventId &&
      assignment.role === rule.role &&
      assignment.staff_id === rule.staff_id
    ) || null
  }

  function startReplaceRule(rule: MatrixRule) {
    const eventWithAssignment = drawerTarget?.day.events.find(event => assignmentForRuleShow(rule, event.id))
    const event = eventWithAssignment || drawerTarget?.day.events[0]
    const coverStaff = eligibleCoverStaff(rule)
    setReplacementRule(rule)
    setReplacementForm(event && coverStaff[0] ? { event_id: String(event.id), staff_id: String(coverStaff[0].id) } : { event_id: event ? String(event.id) : '', staff_id: '' })
    setEditingRuleId(null)
    setEditForm(null)
    setPauseRule(null)
    setPauseDate('')
    setDrawerError('')
    setDrawerMessage('')
  }

  async function replaceForShow() {
    if (!replacementRule || !replacementForm) return
    const eventId = Number(replacementForm.event_id)
    const staffId = Number(replacementForm.staff_id)
    const currentAssignment = assignmentForRuleShow(replacementRule, eventId)
    const cover = staff.find(member => member.id === staffId)
    const event = drawerTarget?.day.events.find(item => item.id === eventId)
    if (!eventId || !staffId || !currentAssignment || !cover) {
      setDrawerError('Choose a show with this person currently assigned and a replacement staff member.')
      return
    }
    setSavingRuleId(replacementRule.id)
    setDrawerError('')
    setDrawerMessage('')
    try {
      const res = await fetch('/api/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event_id: eventId,
          staff_id: staffId,
          role: replacementRule.role,
          sub_role: replacementRule.role === 'bar_staff' ? normalizeSubRole(replacementRule.staff_sub_role) : null,
          replace_assignment_id: currentAssignment.id,
          notify: false,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not replace this show')
      await loadMatrix()
      setDrawerMessage(`${cover.name} is covering for ${replacementRule.staff_name}${event ? ` on ${event.name}` : ''}. The recurring shift stays unchanged.`)
      setReplacementRule(null)
      setReplacementForm(null)
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Could not replace this show')
    } finally {
      setSavingRuleId(null)
    }
  }

  async function saveRule(ruleId: number) {
    if (!editForm) return
    setSavingRuleId(ruleId)
    setDrawerError('')
    try {
      const res = await fetch(`/api/standing-assignments/${ruleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staff_id: Number(editForm.staff_id),
          role: editForm.role,
          day_of_week: Number(editForm.day_of_week),
          shift_start_time: editForm.shift_start_time || null,
          shift_end_time: editForm.shift_end_time || null,
          active_from: editForm.active_from || null,
          active_until: editForm.active_until || null,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not update recurring shift')
      await loadMatrix()
      setEditingRuleId(null)
      setEditForm(null)
      setDrawerMessage('Recurring shift updated.')
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Could not update recurring shift')
    } finally {
      setSavingRuleId(null)
    }
  }

  async function removeRule(rule: MatrixRule) {
    const confirmed = await confirmAction({
      title: 'Remove this recurring shift?',
      body: `${rule.staff_name} will stop auto-filling ${drawerTarget?.role.label || 'this role'} on ${dayName(rule.day_of_week)}s.`,
      detail: 'Shifts already assigned stay unchanged.',
      confirmLabel: 'Remove recurring shift',
    })
    if (!confirmed) return
    setSavingRuleId(rule.id)
    setDrawerError('')
    try {
      const res = await fetch(`/api/standing-assignments/${rule.id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not remove recurring shift')
      await loadMatrix()
      setDrawerMessage('Recurring shift removed. Existing show assignments stayed unchanged.')
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Could not remove recurring shift')
    } finally {
      setSavingRuleId(null)
    }
  }

  async function pauseRecurringShift() {
    if (!pauseRule || !pauseDate) return
    const confirmed = await confirmAction({
      title: 'Pause recurring shift?',
      body: `${pauseRule.staff_name} will come back automatically on ${new Date(`${pauseDate}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}.`,
      detail: 'Matching future shifts during the break are removed. Staff are not notified automatically.',
      confirmLabel: 'Pause recurring shift',
      tone: 'primary',
    })
    if (!confirmed) return
    setSavingRuleId(pauseRule.id)
    setDrawerError('')
    try {
      const res = await fetch(`/api/standing-assignments/${pauseRule.id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ until: pauseDate }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not pause recurring shift')
      await loadMatrix()
      setPauseRule(null)
      setPauseDate('')
      setDrawerMessage(`${pauseRule.staff_name}'s recurring shift is paused until they come back.`)
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Could not pause recurring shift')
    } finally {
      setSavingRuleId(null)
    }
  }

  async function resumeRule(rule: MatrixRule) {
    const confirmed = await confirmAction({
      title: 'Resume recurring shift?',
      body: `${rule.staff_name} goes back on ${dayName(rule.day_of_week)}s right away.`,
      detail: 'Upcoming matching shows are refilled automatically. Staff are not notified until you send schedules.',
      confirmLabel: 'Resume recurring shift',
      tone: 'primary',
    })
    if (!confirmed) return
    setSavingRuleId(rule.id)
    setDrawerError('')
    try {
      const res = await fetch(`/api/standing-assignments/${rule.id}/pause`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resume: true }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'Could not resume recurring shift')
      await loadMatrix()
      setDrawerMessage(`${rule.staff_name}'s recurring shift is active again.`)
    } catch (err) {
      setDrawerError(err instanceof Error ? err.message : 'Could not resume recurring shift')
    } finally {
      setSavingRuleId(null)
    }
  }

  return (
    <div className="appShell">
      <Nav />
      <main className={styles.main}>
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Recurring shifts</p>
            <h1>Recurring Shifts</h1>
            <p className={styles.subtext}>
              Set who usually works each weekday. These shifts auto-fill future shows and can be changed for one show without changing the recurring shift.
            </p>
          </div>
          <div className={styles.weekControls}>
            <button type="button" onClick={() => moveWeek(-7)} aria-label="Previous week">‹</button>
            <button type="button" onClick={goToday}>Today</button>
            <button type="button" onClick={() => moveWeek(7)} aria-label="Next week">›</button>
            <button type="button" className={styles.newButton} onClick={() => setFlowOpen({})}>+ Add recurring shift</button>
          </div>
        </header>

        <section className={styles.matrixShell}>
          <div className={styles.matrixTopline}>
            <div>
              <span className={styles.label}>Current week</span>
              <strong>{weekLabel || 'Loading...'}</strong>
            </div>
            {loading && <span className={styles.loading}>Updating week...</span>}
          </div>

          {error && <div className={styles.error}>{error}</div>}

          {matrix && (
            <div className={styles.matrixScroller}>
              <div className={styles.matrixGrid}>
                <div className={`${styles.cornerCell} ${styles.headerCell}`}>Role</div>
                {matrix.days.map(day => (
                  <div key={day.date} className={`${styles.dayCell} ${styles.headerCell}`}>
                    <span>{day.label}</span>
                    <div className={styles.eventChips}>
                      {day.events.length ? day.events.map(event => (
                        <span key={event.id} className={styles.eventChip} title={event.name}>
                          {event.name}
                        </span>
                      )) : <em>No shows</em>}
                    </div>
                  </div>
                ))}

                {matrix.roles.map(role => (
                  <div key={role.role} className={styles.rowContents}>
                    <div className={styles.roleCell}>
                      <span className={styles.roleIcon}>{role.icon}</span>
                      <div>
                        <strong>{role.label}</strong>
                        <span>{role.rule_count} recurring shift{role.rule_count === 1 ? '' : 's'}</span>
                      </div>
                      <span className={`${styles.roleSwatch} ${styles[role.role]}`} aria-hidden="true" />
                    </div>
                    {role.cells.map(cell => {
                      const day = matrix.days.find(item => item.date === cell.date)
                      return (
                      <div
                        key={`${role.role}-${cell.date}`}
                        className={styles.bodyCell}
                        role="button"
                        tabIndex={0}
                        onClick={() => day && openDrawer(role, day)}
                        onKeyDown={event => {
                          if ((event.key === 'Enter' || event.key === ' ') && day) {
                            event.preventDefault()
                            openDrawer(role, day)
                          }
                        }}
                        aria-label={day ? `Manage ${day.label} ${role.label} recurring shifts` : `Manage ${role.label} recurring shifts`}
                      >
                        {day && (
                          <div className={styles.mobileCellHeader}>
                            <strong>{day.label}</strong>
                            <span>{day.events.length} show{day.events.length === 1 ? '' : 's'}</span>
                          </div>
                        )}
                        {cell.entries.length ? cell.entries.map(entry => (
                          <div
                            key={`${entry.event_id}-${entry.staff_name}`}
                            className={`${styles.assignmentCard} ${styles[entry.state]}`}
                            onClick={event => {
                              event.stopPropagation()
                              if (!day) return
                              const rule = matrix.rules.find(item => item.role === role.role && item.day_of_week === day.day_of_week && item.staff_name === entry.staff_name)
                              openDrawer(role, day, rule?.id)
                            }}
                          >
                            <div className={styles.assignmentTop}>
                              <strong>{entry.staff_name}</strong>
                              {entry.label && <span>{entry.label}</span>}
                            </div>
                            <p title={entry.event_name}>{entry.event_name}</p>
                            {entry.state === 'skipped' ? (
                              <small>⚠ {entry.staff_name} unavailable — role left Open</small>
                            ) : (
                              <small>{formatTime(entry.event_time) || 'Show time not set'}{entry.detail ? ` · ${entry.detail}` : ''}</small>
                            )}
                          </div>
                        )) : (
                          <span className={styles.emptyCell}>No recurring shift</span>
                        )}
                      </div>
                    )})}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className={styles.legend} aria-label="Matrix legend">
          <div><span className={styles.normalSwatch} /> Recurring shift applied</div>
          <div><span className={styles.adjustedSwatch} /> Event time wins when show hours differ</div>
          <div><span className={styles.skippedSwatch} /> Staff unavailable, role left Open</div>
        </section>

        <p className={styles.footnote}>
          Recurring shifts use the staff member&apos;s regular time unless the show time is different. If someone is unavailable for that date, RR Schedule leaves the role open so a manager can choose a replacement.
        </p>
        {drawerTarget && (
          <>
            <button type="button" className={styles.drawerScrim} onClick={closeDrawer} aria-label="Close recurring shift details" />
            <aside className={styles.detailDrawer} role="dialog" aria-modal="true" aria-label={`${drawerTarget.day.label} ${drawerTarget.role.label} recurring shifts`}>
              <div className={styles.drawerHeader}>
                <div>
                  <p className={styles.eyebrow}>{drawerTarget.role.label} · {drawerTarget.day.label}</p>
                  <h2>{dayName(drawerTarget.day.day_of_week)} {drawerTarget.role.label} Recurring Shifts</h2>
                  <span>Use Replace for this show when someone is sick or covering. Edit, pause, and remove change the recurring shift.</span>
                </div>
                <button type="button" onClick={closeDrawer} aria-label="Close drawer">×</button>
              </div>

              {drawerError && <div className={styles.error}>{drawerError}</div>}
              {drawerMessage && <div className={styles.success}>{drawerMessage}</div>}

              <div className={styles.drawerShows}>
                <strong>This week&apos;s shows</strong>
                {drawerTarget.day.events.length ? drawerTarget.day.events.map(event => (
                  <span key={event.id}>{event.name}{event.time ? ` · ${formatTime(event.time)}` : ''}</span>
                )) : <em>No shows this day</em>}
              </div>

              <div className={styles.ruleList}>
                {drawerRules.length ? drawerRules.map(rule => {
                  const isEditing = editingRuleId === rule.id && editForm
                  const isPaused = Boolean(rule.active_from && rule.active_from > drawerTarget.day.date)
                  return (
                    <article key={rule.id} className={`${styles.ruleCard} ${drawerTarget.focusRuleId === rule.id ? styles.ruleCardFocused : ''}`}>
                      {!isEditing ? (
                        <>
                          <div className={styles.ruleTop}>
                            <span className={styles.ruleAvatar}>{rule.staff_name.slice(0, 1).toUpperCase()}</span>
                            <div>
                              <strong>{rule.staff_name}</strong>
                              <em>{roleSubLabel(rule)} · {shiftLabel(rule)}</em>
                            </div>
                          </div>
                          {isPaused && <p className={styles.pauseNote}>Paused until {new Date(`${rule.active_from}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>}
                          <div className={styles.ruleActions}>
                            <button type="button" onClick={() => startEditRule(rule)}>Edit</button>
                            <button type="button" onClick={() => startReplaceRule(rule)}>Replace for show</button>
                            {isPaused ? (
                              <button type="button" onClick={() => resumeRule(rule)} disabled={savingRuleId === rule.id}>Resume</button>
                            ) : (
                              <button type="button" onClick={() => { setPauseRule(rule); setPauseDate('') }}>Pause / vacation</button>
                            )}
                            <button type="button" className={styles.dangerLink} onClick={() => removeRule(rule)} disabled={savingRuleId === rule.id}>Remove</button>
                          </div>
                          {pauseRule?.id === rule.id && (
                            <div className={styles.pauseBox}>
                              <label>
                                <span>Back on</span>
                                <input type="date" value={pauseDate} min={toDateOnly(new Date())} onChange={event => setPauseDate(event.target.value)} />
                              </label>
                              <div>
                                <button type="button" onClick={pauseRecurringShift} disabled={!pauseDate || savingRuleId === rule.id}>Pause shift</button>
                                <button type="button" onClick={() => { setPauseRule(null); setPauseDate('') }}>Cancel</button>
                              </div>
                            </div>
                          )}
                          {replacementRule?.id === rule.id && replacementForm && (
                            <div className={styles.replaceBox}>
                              <p>Change one show only. {rule.staff_name}&apos;s recurring shift stays the same next week.</p>
                              <label>
                                <span>Show</span>
                                <select
                                  value={replacementForm.event_id}
                                  onChange={event => setReplacementForm(current => current ? { ...current, event_id: event.target.value } : current)}
                                >
                                  {drawerTarget.day.events.map(event => (
                                    <option key={event.id} value={event.id}>
                                      {event.name}{event.time ? ` · ${formatTime(event.time)}` : ''}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label>
                                <span>Covering staff</span>
                                <select
                                  value={replacementForm.staff_id}
                                  onChange={event => setReplacementForm(current => current ? { ...current, staff_id: event.target.value } : current)}
                                >
                                  {eligibleCoverStaff(rule).map(member => (
                                    <option key={member.id} value={member.id}>{member.name}</option>
                                  ))}
                                </select>
                              </label>
                              {!assignmentForRuleShow(rule, Number(replacementForm.event_id)) && (
                                <em>This show was already changed for {rule.staff_name}.</em>
                              )}
                              {!eligibleCoverStaff(rule).length && (
                                <em>No matching {roleSubLabel(rule).toLowerCase()} staff found.</em>
                              )}
                              <div>
                                <button
                                  type="button"
                                  onClick={replaceForShow}
                                  disabled={!replacementForm.event_id || !replacementForm.staff_id || !assignmentForRuleShow(rule, Number(replacementForm.event_id)) || savingRuleId === rule.id}
                                >
                                  {savingRuleId === rule.id ? 'Replacing...' : 'Replace for this show'}
                                </button>
                                <button type="button" onClick={() => { setReplacementRule(null); setReplacementForm(null) }}>Cancel</button>
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <form className={styles.editForm} onSubmit={event => { event.preventDefault(); saveRule(rule.id) }}>
                          <label>
                            <span>Staff</span>
                            <select value={editForm.staff_id} onChange={event => setEditForm(current => current ? { ...current, staff_id: event.target.value } : current)}>
                              {activeStaffForRole.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
                            </select>
                          </label>
                          <label>
                            <span>Day</span>
                            <select value={editForm.day_of_week} onChange={event => setEditForm(current => current ? { ...current, day_of_week: event.target.value } : current)}>
                              {WEEKDAYS.map(day => <option key={day.value} value={day.value}>{day.label}</option>)}
                            </select>
                          </label>
                          <div className={styles.timeFields}>
                            <label>
                              <span>Starts</span>
                              <input type="time" value={editForm.shift_start_time} onChange={event => setEditForm(current => current ? { ...current, shift_start_time: event.target.value } : current)} />
                            </label>
                            <label>
                              <span>Ends</span>
                              <input type="time" value={editForm.shift_end_time} onChange={event => setEditForm(current => current ? { ...current, shift_end_time: event.target.value } : current)} />
                            </label>
                          </div>
                          <div className={styles.timeFields}>
                            <label>
                              <span>Active from</span>
                              <input type="date" value={editForm.active_from} onChange={event => setEditForm(current => current ? { ...current, active_from: event.target.value } : current)} />
                            </label>
                            <label>
                              <span>Active until</span>
                              <input type="date" value={editForm.active_until} onChange={event => setEditForm(current => current ? { ...current, active_until: event.target.value } : current)} />
                            </label>
                          </div>
                          <div className={styles.editActions}>
                            <button type="submit" disabled={savingRuleId === rule.id}>{savingRuleId === rule.id ? 'Saving...' : 'Save recurring shift'}</button>
                            <button type="button" onClick={() => { setEditingRuleId(null); setEditForm(null) }}>Cancel</button>
                          </div>
                        </form>
                      )}
                    </article>
                  )
                }) : (
                  <div className={styles.drawerEmpty}>
                    <strong>No recurring shifts for {drawerTarget.role.label} on {dayName(drawerTarget.day.day_of_week)}.</strong>
                    <span>Add someone who usually works this role on this day.</span>
                  </div>
                )}
              </div>

              <button type="button" className={styles.drawerPrimary} onClick={() => setFlowOpen({ role: drawerTarget.role.role, day: drawerTarget.day.day_of_week })}>
                + Add recurring shift for {dayName(drawerTarget.day.day_of_week)} {drawerTarget.role.label}
              </button>
            </aside>
          </>
        )}
        {flowOpen && (
          <RecurringSetupFlow
            staff={staff}
            role={flowOpen.role}
            initialDay={flowOpen.day}
            returnTo="standing-assignments"
            onClose={() => setFlowOpen(null)}
            onComplete={async () => {
              await loadMatrix()
              setFlowOpen(null)
            }}
          />
        )}
      </main>
    </div>
  )
}
