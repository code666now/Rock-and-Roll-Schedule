import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { ensureStandingAssignmentsSchema, STANDING_ASSIGNMENT_ROLES } from '@/lib/standingAssignments'
import { getActiveRoles } from '@/lib/roleConfig'
import { filterActiveRoles } from '@/lib/roles'

const ROLE_META = STANDING_ASSIGNMENT_ROLES.map(role => ({
  ...role,
  icon: role.value === 'bar_staff' ? 'B' : role.value === 'door_staff' ? 'D' : 'S',
}))

type MatrixRole = typeof STANDING_ASSIGNMENT_ROLES[number]['value']

type MatrixEvent = {
  id: number
  name: string
  date: string
  time: string | null
  staffing_roles: string[] | null
  default_shift_roles: string[]
}

type MatrixRule = {
  id: number
  staff_id: number
  staff_name: string
  staff_email: string | null
  staff_role: string
  staff_sub_role: string | null
  role: MatrixRole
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
  role: MatrixRole
  sub_role: string | null
}

type DeclinedShift = {
  event_id: number
  staff_id: number
  role: MatrixRole
}

type MatrixEntry = {
  event_id: number
  event_name: string
  event_time: string | null
  staff_name: string
  state: 'filled' | 'adjusted' | 'skipped'
  label: string
  detail: string
}

function toDateOnly(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dateOnly(value: string | Date) {
  return value instanceof Date ? toDateOnly(value) : value.split('T')[0]
}

function parseDate(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date()
  return new Date(`${value}T12:00:00`)
}

function weekStartFor(value: string | null) {
  const date = parseDate(value)
  const day = date.getDay()
  const offset = day === 0 ? -6 : 1 - day
  date.setDate(date.getDate() + offset)
  return date
}

function addDays(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function shortDayLabel(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
}

function eventTimeStart(value: string | null) {
  if (!value) return null
  const match = value.match(/^(\d{2}):(\d{2})/)
  return match ? `${match[1]}:${match[2]}` : null
}

function ruleAppliesOn(rule: MatrixRule, date: string) {
  if (rule.active_from && rule.active_from > date) return false
  if (rule.active_until && rule.active_until < date) return false
  return true
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureStandingAssignmentsSchema()
  const activeRoles = await getActiveRoles(session.venueId)
  const roleMeta = ROLE_META.filter(role => activeRoles.includes(role.value))

  const requestedWeek = req.nextUrl.searchParams.get('week')
  const weekStart = weekStartFor(requestedWeek)
  const weekStartValue = toDateOnly(weekStart)
  const weekEndExclusiveValue = toDateOnly(addDays(weekStart, 7))
  const weekEndValue = toDateOnly(addDays(weekStart, 6))
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = toDateOnly(addDays(weekStart, index))
    return {
      date,
      day_of_week: new Date(`${date}T12:00:00`).getDay(),
      label: shortDayLabel(date),
      events: [] as Array<{ id: number; name: string; time: string | null }>,
    }
  })

  const [events, rules, assignments, declined] = await Promise.all([
    query<MatrixEvent>(
      `SELECT e.id, e.name, e.date::text, e.time::text, e.staffing_roles, v.default_shift_roles
       FROM events e
       JOIN venues v ON v.id=e.venue_id
       WHERE e.venue_id=$1
         AND COALESCE(e.hidden_from_staffing, false)=false
         AND e.date >= $2::date
         AND e.date < $3::date
       ORDER BY e.date ASC, e.time ASC, e.id ASC`,
      [session.venueId, weekStartValue, weekEndExclusiveValue]
    ),
    query<MatrixRule>(
      `SELECT sa.id, sa.staff_id, s.name AS staff_name, s.email AS staff_email,
              s.role AS staff_role, s.sub_role AS staff_sub_role,
              sa.role, sa.day_of_week,
              sa.shift_start_time::text, sa.shift_end_time::text,
              sa.active_from::text, sa.active_until::text
       FROM standing_assignments sa
       JOIN staff s ON s.id=sa.staff_id AND s.venue_id=sa.venue_id
       WHERE sa.venue_id=$1
         AND sa.role = ANY($2::text[])
         AND (sa.active_from IS NULL OR sa.active_from <= $3::date)
         AND (sa.active_until IS NULL OR sa.active_until >= $4::date)
       ORDER BY sa.role ASC, sa.day_of_week ASC, sa.created_at ASC, sa.id ASC`,
      [session.venueId, roleMeta.map(role => role.value), weekEndValue, weekStartValue]
    ),
    query<MatrixAssignment>(
      `SELECT a.id, a.event_id, a.staff_id, s.name AS staff_name, a.role, a.sub_role
       FROM assignments a
       JOIN events e ON e.id=a.event_id AND e.venue_id=a.venue_id
       JOIN staff s ON s.id=a.staff_id AND s.venue_id=a.venue_id
       WHERE a.venue_id=$1
         AND a.role = ANY($2::text[])
         AND e.date >= $3::date
         AND e.date < $4::date`,
      [session.venueId, roleMeta.map(role => role.value), weekStartValue, weekEndExclusiveValue]
    ),
    query<DeclinedShift>(
      `SELECT sr.shift_id AS event_id, sr.staff_id, sr.role
       FROM shift_requests sr
       JOIN events e ON e.id=sr.shift_id AND e.venue_id=sr.venue_id
       WHERE sr.venue_id=$1
         AND sr.status='declined'
         AND sr.role = ANY($2::text[])
         AND e.date >= $3::date
         AND e.date < $4::date`,
      [session.venueId, roleMeta.map(role => role.value), weekStartValue, weekEndExclusiveValue]
    ),
  ])

  const eventsByDate = new Map<string, MatrixEvent[]>()
  for (const event of events) {
    const eventDate = dateOnly(event.date)
    eventsByDate.set(eventDate, [...(eventsByDate.get(eventDate) || []), { ...event, date: eventDate }])
    const day = days.find(item => item.date === eventDate)
    if (day) day.events.push({ id: event.id, name: event.name, time: event.time })
  }

  const assignmentByEventRole = new Map<string, MatrixAssignment>()
  for (const assignment of assignments) {
    assignmentByEventRole.set(`${assignment.event_id}:${assignment.role}`, assignment)
  }

  const declinedKeys = new Set(declined.map(item => `${item.event_id}:${item.staff_id}:${item.role}`))

  const rows = roleMeta.map(role => {
    const roleRules = rules.filter(rule => rule.role === role.value)
    return {
      role: role.value,
      label: role.label,
      icon: role.icon,
      rule_count: roleRules.length,
      cells: days.map(day => {
        const eventsForDay = eventsByDate.get(day.date) || []
        const dayRules = roleRules.filter(rule => rule.day_of_week === day.day_of_week && ruleAppliesOn(rule, day.date))
        const entries = eventsForDay.flatMap<MatrixEntry>(event => {
          const eventRoles = event.staffing_roles !== null && event.staffing_roles !== undefined
            ? filterActiveRoles(event.staffing_roles, activeRoles)
            : filterActiveRoles(event.default_shift_roles, activeRoles)
          if (!eventRoles.includes(role.value) || !dayRules.length) return []

          const assignment = assignmentByEventRole.get(`${event.id}:${role.value}`)
          const rule = dayRules.find(item => assignment && item.staff_id === assignment.staff_id) || dayRules[0]
          const unavailable = declinedKeys.has(`${event.id}:${rule.staff_id}:${role.value}`)
          if (unavailable && !assignment) {
            return [{
              event_id: event.id,
              event_name: event.name,
              event_time: event.time,
              staff_name: rule.staff_name,
              state: 'skipped' as const,
              label: `${rule.staff_name} unavailable`,
              detail: 'role left Open',
            }]
          }

          const ruleStart = eventTimeStart(rule.shift_start_time)
          const eventStart = eventTimeStart(event.time)
          const changedForShow = Boolean(assignment && assignment.staff_id !== rule.staff_id)
          const adjusted = Boolean(ruleStart && eventStart && ruleStart !== eventStart)
          return [{
            event_id: event.id,
            event_name: event.name,
            event_time: event.time,
            staff_name: assignment?.staff_name || rule.staff_name,
            state: adjusted ? 'adjusted' as const : 'filled' as const,
            label: adjusted ? 'event time' : changedForShow ? 'changed for show' : '',
            detail: changedForShow ? `${rule.staff_name}'s regular night was changed for this show` : '',
          }]
        })
        return { date: day.date, entries }
      }),
    }
  })

  return NextResponse.json({
    week_start: weekStartValue,
    week_end: weekEndValue,
    days,
    rules: rules.map(rule => ({
      id: rule.id,
      staff_id: rule.staff_id,
      staff_name: rule.staff_name,
      staff_email: rule.staff_email,
      staff_role: rule.staff_role,
      staff_sub_role: rule.staff_sub_role,
      role: rule.role,
      day_of_week: rule.day_of_week,
      shift_start_time: rule.shift_start_time,
      shift_end_time: rule.shift_end_time,
      active_from: rule.active_from,
      active_until: rule.active_until,
    })),
    assignments: assignments.map(assignment => ({
      id: assignment.id,
      event_id: assignment.event_id,
      staff_id: assignment.staff_id,
      staff_name: assignment.staff_name,
      role: assignment.role,
      sub_role: assignment.sub_role,
    })),
    roles: rows,
  }, { headers: { 'Cache-Control': 'no-store' } })
}
