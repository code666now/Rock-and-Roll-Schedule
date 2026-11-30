import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { ensureStandingAssignmentsSchema, normalizeStandingAssignmentRole } from '@/lib/standingAssignments'
import { getActiveRoles } from '@/lib/roleConfig'

function cleanDate(value: unknown) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null
}

function cleanDay(value: unknown) {
  const day = Number(value)
  return Number.isInteger(day) && day >= 0 && day <= 6 ? day : null
}

function cleanTime(value: unknown) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return /^\d{2}:\d{2}$/.test(trimmed) ? trimmed : null
}

function staffMatchesRole(staffRole: string | null | undefined, assignmentRole: string) {
  const normalized = String(staffRole || '').toLowerCase().trim().replace(/\s+/g, '_').replace(/-/g, '_')
  if (assignmentRole === 'bar_staff') return normalized === 'bar_staff' || normalized === 'bar'
  if (assignmentRole === 'door_staff') return normalized === 'door_staff' || normalized === 'door'
  return normalized === assignmentRole
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureStandingAssignmentsSchema()
  const rules = await query(
    `SELECT sa.id, sa.venue_id, sa.staff_id, sa.role, sa.day_of_week,
            sa.shift_start_time::text, sa.shift_end_time::text,
            sa.active_from::text, sa.active_until::text, sa.created_by, sa.created_at,
            s.name AS staff_name, s.email AS staff_email, s.role AS staff_role
     FROM standing_assignments sa
     JOIN staff s ON s.id=sa.staff_id AND s.venue_id=sa.venue_id
     WHERE sa.venue_id=$1
     ORDER BY s.name ASC, sa.day_of_week ASC, sa.role ASC`,
    [session.venueId]
  )
  return NextResponse.json(rules, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const staffId = Number(body.staff_id)
  const role = normalizeStandingAssignmentRole(body.role)
  const dayOfWeek = cleanDay(body.day_of_week)
  const shiftStartTime = cleanTime(body.shift_start_time)
  const shiftEndTime = cleanTime(body.shift_end_time)
  const activeFrom = cleanDate(body.active_from)
  const activeUntil = cleanDate(body.active_until)

  if (!Number.isInteger(staffId)) return NextResponse.json({ error: 'Choose a staff member' }, { status: 400 })
  if (!role) return NextResponse.json({ error: 'Recurring shifts support Bar, Door, and Security only' }, { status: 400 })
  const activeRoles = await getActiveRoles(session.venueId)
  if (!activeRoles.includes(role)) return NextResponse.json({ error: 'That role is not active for this venue' }, { status: 400 })
  if (dayOfWeek === null) return NextResponse.json({ error: 'Choose a day of week' }, { status: 400 })
  if (activeFrom && activeUntil && activeFrom > activeUntil) {
    return NextResponse.json({ error: 'End date must be after start date' }, { status: 400 })
  }

  await ensureStandingAssignmentsSchema()
  const [staff] = await query<{ id: number; role: string; status: string }>(
    'SELECT id, role, status FROM staff WHERE id=$1 AND venue_id=$2',
    [staffId, session.venueId]
  )
  if (!staff) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  if (!staffMatchesRole(staff.role, role)) return NextResponse.json({ error: 'Staff member does not match that role' }, { status: 400 })

  const [rule] = await query(
    `INSERT INTO standing_assignments
       (venue_id, staff_id, role, day_of_week, shift_start_time, shift_end_time, active_from, active_until, created_by)
     VALUES ($1, $2, $3, $4, $5::time, $6::time, $7::date, $8::date, NULL)
     RETURNING id, venue_id, staff_id, role, day_of_week, shift_start_time::text, shift_end_time::text,
               active_from::text, active_until::text, created_by, created_at`,
    [session.venueId, staffId, role, dayOfWeek, shiftStartTime, shiftEndTime, activeFrom, activeUntil]
  )

  return NextResponse.json(rule, { status: 201 })
}
