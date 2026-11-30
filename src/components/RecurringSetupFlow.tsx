'use client'

import { useMemo, useState } from 'react'
import { Staff } from '@/lib/types'
import styles from './RecurringSetupFlow.module.css'

export type RecurringRole = 'bar_staff' | 'door_staff' | 'security'
export type RecurringReturnTo = 'schedule' | 'staff' | 'standing-assignments' | 'events'

export type RecurringSetupResult = {
  staffId: number
  staffName: string
  role: RecurringRole
  days: number[]
  assignedCount: number
}

export type RecurringAssignedShow = {
  id: number
  name: string
  date: string
  time: string | null
}

export type PostAssignmentRecurringContext = {
  staffId: number
  role: RecurringRole
  patternDay: number
  assignedEvents: RecurringAssignedShow[]
  emailStatus?: 'sent' | 'off' | 'failed'
  reminderDays?: number
}

type FlowStep = 'intro' | 'postIntro' | 'who' | 'role' | 'days' | 'time' | 'summary' | 'skip'

type Props = {
  staff: Staff[]
  role?: RecurringRole
  staffId?: number
  initialDay?: number
  returnTo: RecurringReturnTo
  postAssignment?: PostAssignmentRecurringContext
  onClose?: () => void
  onComplete?: (result: RecurringSetupResult) => void | Promise<void>
}

const ROLES: Array<{ value: RecurringRole; label: string; noun: string; detail: string }> = [
  { value: 'bar_staff', label: 'Bar Staff', noun: 'bar', detail: 'Bartending, bar back, service' },
  { value: 'door_staff', label: 'Door Staff', noun: 'door', detail: 'Entry, wristbands, guest list' },
  { value: 'security', label: 'Security', noun: 'security', detail: 'Crowd safety, venue security' },
]

const DAYS = [
  { value: 0, short: 'SUN', label: 'Sunday' },
  { value: 1, short: 'MON', label: 'Monday' },
  { value: 2, short: 'TUE', label: 'Tuesday' },
  { value: 3, short: 'WED', label: 'Wednesday' },
  { value: 4, short: 'THU', label: 'Thursday' },
  { value: 5, short: 'FRI', label: 'Friday' },
  { value: 6, short: 'SAT', label: 'Saturday' },
]

function normalizeRole(role: string): RecurringRole | null {
  const value = String(role || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_')
  if (value === 'bar' || value === 'bar_staff') return 'bar_staff'
  if (value === 'door' || value === 'door_staff') return 'door_staff'
  if (value === 'security') return 'security'
  return null
}

function roleLabel(role: RecurringRole) {
  return ROLES.find(item => item.value === role)?.label || role
}

function roleNoun(role: RecurringRole) {
  return ROLES.find(item => item.value === role)?.noun || roleLabel(role).toLowerCase()
}

function rolePromptLabel(role: RecurringRole) {
  if (role === 'bar_staff') return 'Bar'
  if (role === 'door_staff') return 'Door'
  return 'Security'
}

function roleIcon(role: RecurringRole) {
  if (role === 'bar_staff') return 'B'
  if (role === 'door_staff') return 'D'
  return 'S'
}

function dayListLabel(days: number[]) {
  const labels = days
    .slice()
    .sort((a, b) => a - b)
    .map(day => DAYS.find(item => item.value === day)?.label || `Day ${day}`)
  if (labels.length <= 1) return labels[0] || ''
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`
  return `${labels.slice(0, -1).join(', ')}, and ${labels[labels.length - 1]}`
}

function compactDayListLabel(days: number[]) {
  const labels = days
    .slice()
    .sort((a, b) => a - b)
    .map(day => DAYS.find(item => item.value === day)?.label || `Day ${day}`)
  if (labels.length <= 1) return labels[0] || ''
  return labels.join(', ')
}

function todayValue() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function venuePrefix() {
  if (typeof window === 'undefined') return ''
  const path = window.location.pathname.split('/').filter(Boolean)
  if (!path.length) return ''
  if (['staff', 'schedule', 'events', 'settings', 'artist-memory', 'band-notes', 'standing-assignments', 'onboarding'].includes(path[0])) return ''
  return `/${path[0]}`
}

function returnPath(returnTo: RecurringReturnTo) {
  return `${venuePrefix()}/${returnTo}`
}

function formatTime(value: string) {
  if (!value) return ''
  const [hourValue, minuteValue] = value.split(':')
  const hour = Number(hourValue)
  if (!Number.isFinite(hour)) return value
  return `${hour > 12 ? hour - 12 : hour || 12}:${minuteValue || '00'} ${hour >= 12 ? 'PM' : 'AM'}`
}

function fmtAssignedDate(dateStr: string) {
  const date = new Date(dateStr.split('T')[0] + 'T12:00:00')
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
}

export default function RecurringSetupFlow({ staff, role, staffId, initialDay, returnTo, postAssignment, onClose, onComplete }: Props) {
  const initialStaffId = postAssignment?.staffId ?? staffId
  const initialStaff = initialStaffId ? staff.find(member => member.id === initialStaffId) || null : null
  const initialRole = postAssignment?.role || role || normalizeRole(initialStaff?.role || '') || 'bar_staff'
  const initialDays = postAssignment ? [postAssignment.patternDay] : initialDay !== undefined ? [initialDay] : []
  const isPostAssignment = Boolean(postAssignment)
  const startsWithIntro = Boolean(initialStaff) && !isPostAssignment
  const startingStep: FlowStep = isPostAssignment ? 'postIntro' : startsWithIntro ? 'intro' : 'who'
  const [step, setStep] = useState<FlowStep>(startingStep)
  const [path, setPath] = useState<FlowStep[]>([startingStep])
  const [selectedStaffId, setSelectedStaffId] = useState<number | null>(initialStaff?.id || null)
  const [selectedRole, setSelectedRole] = useState<RecurringRole>(initialRole)
  const [days, setDays] = useState<number[]>(initialDays)
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [untilClose, setUntilClose] = useState(true)
  const [skipForever, setSkipForever] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [summary, setSummary] = useState<RecurringSetupResult | null>(null)

  const selectedStaff = selectedStaffId ? staff.find(member => member.id === selectedStaffId) || null : null
  const roleStaff = useMemo(() => {
    return staff.filter(member => normalizeRole(member.role) === selectedRole)
  }, [staff, selectedRole])
  const totalSteps = isPostAssignment ? 3 : startsWithIntro ? 5 : 4
  const visibleStepIndex = isPostAssignment
    ? step === 'postIntro' ? 1 : step === 'days' ? 2 : 3
    : step === 'intro' ? 1 : step === 'who' ? 1 : step === 'role' ? 2 : step === 'days' ? (role ? 2 : 3) : step === 'time' ? (role ? 3 : 4) : totalSteps
  const progress = step === 'summary' || step === 'skip'
    ? 100
    : Math.max(18, Math.min(88, (visibleStepIndex / totalSteps) * 100))
  const initialDayLabel = initialDay !== undefined ? DAYS.find(day => day.value === initialDay)?.label : null
  const introTitle = selectedStaff && initialDayLabel
    ? `Does ${selectedStaff.name} work ${rolePromptLabel(selectedRole)} every ${initialDayLabel}?`
    : `Does ${selectedStaff?.name || 'this person'} work the same night every week?`

  function go(next: FlowStep) {
    setError('')
    setStep(next)
    setPath(current => [...current, next])
  }

  function back() {
    setPath(current => {
      if (current.length <= 1) return current
      const nextPath = current.slice(0, -1)
      setStep(nextPath[nextPath.length - 1])
      return nextPath
    })
  }

  function nextAfterIntro() {
    if (role) go('days')
    else go('role')
  }

  function nextAfterWho() {
    if (role) go('days')
    else go('role')
  }

  function toggleDay(day: number) {
    setDays(current => current.includes(day) ? current.filter(item => item !== day) : [...current, day])
  }

  async function rememberPrompt(skip = false) {
    if (!selectedStaff || !startsWithIntro) return
    await fetch(`/api/staff/${selectedStaff.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        standing_prompted_role: selectedRole,
        ...(skip ? { skip_standing_prompt: true } : {}),
      }),
    })
  }

  async function skipFlow() {
    setSaving(true)
    setError('')
    try {
      await rememberPrompt(skipForever)
      go('skip')
    } catch {
      setError('Could not save that preference.')
    } finally {
      setSaving(false)
    }
  }

  async function saveSchedule(useShowTimes = false) {
    if (!selectedStaff) {
      setError('Choose a staff member first.')
      return
    }
    if (!days.length) {
      setError('Choose one or more nights.')
      return
    }
    setSaving(true)
    setError('')
    try {
      for (const day of days) {
        const res = await fetch('/api/standing-assignments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            staff_id: selectedStaff.id,
            role: selectedRole,
            day_of_week: day,
            shift_start_time: useShowTimes ? null : startTime || null,
            shift_end_time: useShowTimes || untilClose ? null : endTime || null,
            active_from: todayValue(),
            active_until: null,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'Could not save regular nights')
      }

      const applyRes = await fetch('/api/standing-assignments/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staff_id: selectedStaff.id,
          role: selectedRole,
          days,
        }),
      })
      const applyData = await applyRes.json().catch(() => ({})) as { assigned?: number; error?: string }
      if (!applyRes.ok) throw new Error(applyData.error || 'Recurring schedule saved, but upcoming shows were not filled')
      await rememberPrompt(false)
      const result = {
        staffId: selectedStaff.id,
        staffName: selectedStaff.name,
        role: selectedRole,
        days,
        assignedCount: Number(applyData.assigned || 0),
      }
      if (result.assignedCount > 0) {
        try {
          sessionStorage.setItem('rrs:standing-assignment-banner', JSON.stringify({
            id: `${result.staffId}:${result.role}:${result.days.join(',')}:${Date.now()}`,
            staffName: result.staffName,
            assignedCount: result.assignedCount,
            dayText: dayListLabel(result.days),
          }))
        } catch {
          // Saved rules matter; the banner is optional.
        }
      }
      setSummary(result)
      go('summary')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save regular nights.')
    } finally {
      setSaving(false)
    }
  }

  async function savePostAssignmentSchedule(selectedDays = days) {
    if (!postAssignment || !selectedStaff) return
    const cleanDays = Array.from(new Set(selectedDays)).filter(day => Number.isInteger(day))
    if (!cleanDays.length) {
      setError('Choose one or more nights.')
      return
    }
    setSaving(true)
    setError('')
    try {
      for (const day of cleanDays) {
        const res = await fetch('/api/standing-assignments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            staff_id: selectedStaff.id,
            role: selectedRole,
            day_of_week: day,
            shift_start_time: null,
            shift_end_time: null,
            active_from: todayValue(),
            active_until: null,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(data.error || 'Could not save regular nights')
      }

      const applyRes = await fetch('/api/standing-assignments/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staff_id: selectedStaff.id,
          role: selectedRole,
          days: cleanDays,
        }),
      })
      const applyData = await applyRes.json().catch(() => ({})) as { assigned?: number; error?: string }
      if (!applyRes.ok) throw new Error(applyData.error || 'Recurring schedule saved, but upcoming shows were not filled')
      await rememberPrompt(false)
      const result = {
        staffId: selectedStaff.id,
        staffName: selectedStaff.name,
        role: selectedRole,
        days: cleanDays,
        assignedCount: Number(applyData.assigned || 0),
      }
      setSummary(result)
      go('summary')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save regular nights.')
    } finally {
      setSaving(false)
    }
  }

  async function finish() {
    if (summary && onComplete) {
      await onComplete(summary)
      return
    }
    window.location.href = returnPath(returnTo)
  }

  function closeOrReturn() {
    if (onClose) onClose()
    else window.location.href = returnPath(returnTo)
  }

  function setupAnother() {
    setSelectedStaffId(null)
    setDays(initialDays)
    setStartTime('')
    setEndTime('')
    setUntilClose(true)
    setSummary(null)
    setPath(['who'])
    setStep('who')
  }

  const postEmailCopy = postAssignment?.emailStatus === 'sent'
    ? 'One email is on its way.'
    : postAssignment?.emailStatus === 'failed'
      ? 'The assignment was saved, but email failed.'
      : postAssignment?.emailStatus === 'off'
        ? 'No email was sent.'
        : 'One email is on its way.'
  const postPatternDayLabel = postAssignment ? DAYS.find(day => day.value === postAssignment.patternDay)?.label || `Day ${postAssignment.patternDay}` : ''
  const postAssignedCount = postAssignment?.assignedEvents.length || 0
  const postReminderDays = postAssignment?.reminderDays || 2

  return (
    <div className={styles.shell} role="dialog" aria-modal="true" aria-label="Set up a recurring schedule">
      <div className={styles.progressTrack} />
      <div className={styles.progressBar} style={{ width: `${progress}%` }} />
      <div className={styles.stepCounter}>
        {step === 'summary' || step === 'skip' ? `${totalSteps.toString().padStart(2, '0')} / ${totalSteps.toString().padStart(2, '0')}` : `${visibleStepIndex.toString().padStart(2, '0')} / ${totalSteps.toString().padStart(2, '0')}`}
      </div>
      <button type="button" className={`${styles.backButton} ${path.length <= 1 ? styles.hidden : ''}`} onClick={back}>‹</button>
      <button type="button" className={styles.closeButton} onClick={closeOrReturn}>Close</button>

      {step === 'postIntro' && postAssignment && selectedStaff && (
        <section className={styles.screen}>
          <div className={styles.confirmBanner}>
            <span>✓</span>
            <p><strong>{selectedStaff.name} assigned to {postAssignedCount} {postPatternDayLabel} show{postAssignedCount === 1 ? '' : 's'}.</strong> {postEmailCopy}</p>
          </div>
          <span className={styles.eyebrow}>{roleLabel(selectedRole)} · Regular schedule</span>
          <h2>Does {selectedStaff.name} work {rolePromptLabel(selectedRole)} every {postPatternDayLabel}?</h2>
          <p>If so, RR Schedule can fill him in automatically going forward - no manual assignment needed.</p>
          <button type="button" className={styles.primary} disabled={saving} onClick={() => savePostAssignmentSchedule([postAssignment.patternDay])}>
            {saving ? 'Saving...' : `Yes, every ${postPatternDayLabel}`}
          </button>
          <button type="button" className={styles.secondaryAction} onClick={() => go('days')}>Choose specific days</button>
          <button type="button" className={styles.skip} disabled={saving} onClick={closeOrReturn}>No - skip this</button>
        </section>
      )}

      {step === 'intro' && selectedStaff && (
        <section className={styles.screen}>
          <div className={styles.confirmBanner}>
            <span>{selectedStaff.name.slice(0, 1).toUpperCase()}</span>
            <p><strong>{selectedStaff.name}</strong> was added to your staff ✓</p>
          </div>
          <span className={styles.eyebrow}>{roleLabel(selectedRole)} · Regular schedule</span>
          <h2>{introTitle}</h2>
          <p>If they have a regular schedule, RR Schedule can fill them in automatically so you do not have to assign them manually.</p>
          <button type="button" className={styles.primary} onClick={nextAfterIntro}>Yes, set up regular nights</button>
          <button type="button" className={styles.skip} disabled={saving} onClick={skipFlow}>
            {saving ? 'Saving...' : 'No regular schedule - skip this'}
          </button>
          <label className={styles.quietCheck}>
            <input type="checkbox" checked={skipForever} onChange={event => setSkipForever(event.target.checked)} />
            <span>Don&apos;t ask me this for {selectedStaff.name} again</span>
          </label>
        </section>
      )}

      {step === 'who' && (
        <section className={styles.screen}>
          <span className={styles.eyebrow}>{roleLabel(selectedRole)} · Regular schedule</span>
          <h2>Who works your {roleNoun(selectedRole)} regularly?</h2>
          <p>Pick someone from your staff. They&apos;ll auto-fill {roleNoun(selectedRole)} shifts on the nights you choose.</p>
          <div className={styles.staffList}>
            {roleStaff.length ? roleStaff.map(member => (
              <button
                type="button"
                key={member.id}
                className={`${styles.staffOption} ${selectedStaffId === member.id ? styles.selected : ''}`}
                onClick={() => setSelectedStaffId(member.id)}
              >
                <span className={styles.avatar}>{member.name.slice(0, 1).toUpperCase()}</span>
                <span><strong>{member.name}</strong><em>{roleLabel(selectedRole)} · {member.status === 'active' ? 'Active' : 'Profile not activated yet'}</em></span>
                <b>✓</b>
              </button>
            )) : (
              <div className={styles.emptyState}>No {roleLabel(selectedRole).toLowerCase()} staff yet. Add this person from the Staff page first.</div>
            )}
          </div>
          <button type="button" className={styles.primary} disabled={!selectedStaffId} onClick={nextAfterWho}>Continue</button>
          <button type="button" className={styles.skip} onClick={closeOrReturn}>Skip - assign manually this time</button>
        </section>
      )}

      {step === 'role' && (
        <section className={styles.screen}>
          <span className={styles.eyebrow}>Regular schedule</span>
          <h2>What does {selectedStaff?.name || 'this person'} usually do?</h2>
          <p>Pick the role this regular schedule should fill.</p>
          <div className={styles.roleOptions}>
            {ROLES.map(item => (
              <button
                type="button"
                key={item.value}
                className={`${styles.roleOption} ${selectedRole === item.value ? styles.roleSelected : ''}`}
                onClick={() => setSelectedRole(item.value)}
              >
                <span className={`${styles.roleIcon} ${styles[item.value]}`}>{roleIcon(item.value)}</span>
                <span><strong>{item.label}</strong><em>{item.detail}</em></span>
                <b>✓</b>
              </button>
            ))}
          </div>
          <button type="button" className={styles.primary} onClick={() => go('days')}>Continue</button>
          <button type="button" className={styles.skip} disabled={saving} onClick={skipFlow}>Skip this</button>
        </section>
      )}

      {step === 'days' && (
        <section className={styles.screen}>
          <span className={styles.eyebrow}>{roleLabel(selectedRole)} · Regular schedule</span>
          <h2>Which nights does {selectedStaff?.name || 'this person'} work {roleNoun(selectedRole)}?</h2>
          <p>Pick one or more nights. They&apos;ll be added automatically to every matching show.</p>
          <div className={styles.dayGrid}>
            {DAYS.map(day => (
              <button
                type="button"
                key={day.value}
                className={`${styles.dayButton} ${days.includes(day.value) ? styles.daySelected : ''}`}
                onClick={() => toggleDay(day.value)}
              >
                {day.short}
              </button>
            ))}
          </div>
          {isPostAssignment ? (
            <>
              <button type="button" className={styles.primary} disabled={!days.length || saving} onClick={() => savePostAssignmentSchedule()}>
                {saving ? 'Saving...' : `Save ${selectedStaff?.name || 'their'} schedule`}
              </button>
              <button type="button" className={styles.skip} disabled={saving} onClick={closeOrReturn}>Skip for now</button>
            </>
          ) : (
            <>
              <button type="button" className={styles.primary} disabled={!days.length} onClick={() => go('time')}>Continue</button>
              <button type="button" className={styles.skip} disabled={saving} onClick={() => saveSchedule(true)}>
                Skip - use show times instead
              </button>
            </>
          )}
        </section>
      )}

      {step === 'time' && (
        <section className={styles.screen}>
          <span className={styles.eyebrow}>{roleLabel(selectedRole)} · Regular schedule</span>
          <h2>What time does {selectedStaff?.name || 'this person'} usually work?</h2>
          <p>Optional. If you skip this, RR Schedule uses each show&apos;s actual time.</p>
          <div className={styles.timeRow}>
            <label>
              <span>Starts</span>
              <input type="time" value={startTime} onChange={event => setStartTime(event.target.value)} />
            </label>
            <label>
              <span>Ends</span>
              <input
                type="time"
                value={endTime}
                onFocus={() => setUntilClose(false)}
                onChange={event => {
                  setUntilClose(false)
                  setEndTime(event.target.value)
                }}
              />
            </label>
          </div>
          <button
            type="button"
            className={`${styles.closeChip} ${untilClose ? styles.closeChipSelected : ''}`}
            onClick={() => setUntilClose(current => !current)}
          >
            Until close
          </button>
          <p className={styles.hint}>If the show time differs, the show&apos;s actual time wins.</p>
          <button type="button" className={styles.primary} disabled={saving} onClick={() => saveSchedule(false)}>
            {saving ? 'Saving...' : 'Save schedule'}
          </button>
          <button type="button" className={styles.skip} disabled={saving} onClick={() => saveSchedule(true)}>
            Skip - use show times instead
          </button>
        </section>
      )}

      {step === 'summary' && summary && (
        <section className={styles.screen}>
          <span className={styles.eyebrow}>All set</span>
          <h2>{isPostAssignment ? `${summary.staffName}'s schedule is set.` : `${summary.staffName}'s schedule is saved.`}</h2>
          <p>{isPostAssignment
            ? `He'll auto-fill ${rolePromptLabel(summary.role)} shifts on these nights going forward.`
            : `They'll auto-fill ${roleNoun(summary.role)} shifts on these nights going forward.`}</p>
          <div className={styles.summaryCard}>
            <div><span>{summary.staffName.slice(0, 1).toUpperCase()}</span><p><strong>{summary.staffName}</strong> · {roleLabel(summary.role)} · every {compactDayListLabel(summary.days)}</p></div>
            {!isPostAssignment && <div><span>🕐</span><p>{startTime ? <><strong>{formatTime(startTime)}</strong>{untilClose ? ' until close' : endTime ? ` - ${formatTime(endTime)}` : ''}</> : 'Use each show time'}</p></div>}
            {isPostAssignment && postAssignment ? (
              <>
                <ul className={styles.assignedList}>
                  {postAssignment.assignedEvents
                    .slice()
                    .sort((a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`))
                    .map(event => (
                      <li key={event.id}>
                        <span>✓</span>
                        <strong>{event.name}</strong>
                        <em>{fmtAssignedDate(event.date)}</em>
                      </li>
                    ))}
                </ul>
                <small>Automatic reminders will go out {postReminderDays} day{postReminderDays === 1 ? '' : 's'} before each show</small>
              </>
            ) : (
              <small>✓ Added to {summary.assignedCount} upcoming show{summary.assignedCount === 1 ? '' : 's'}</small>
            )}
          </div>
          <button type="button" className={styles.primary} onClick={finish}>
            {isPostAssignment
              ? 'Done'
              : returnTo === 'schedule' || returnTo === 'events'
              ? 'Done - go back to the show'
              : returnTo === 'standing-assignments'
                ? 'Done - go back to Recurring Shifts'
                : 'Done - go back to Staff'}
          </button>
          <button type="button" className={styles.skip} onClick={setupAnother}>Set up another {roleNoun(selectedRole)} person</button>
        </section>
      )}

      {step === 'skip' && (
        <section className={styles.screen}>
          <div className={styles.doneMark}>✓</div>
          <h2>No problem.</h2>
          <p>You can set up recurring shifts anytime from Recurring Shifts.</p>
          <button type="button" className={styles.primary} onClick={closeOrReturn}>
            Go back
          </button>
        </section>
      )}

      {error && <div className={styles.error}>{error}</div>}
    </div>
  )
}
