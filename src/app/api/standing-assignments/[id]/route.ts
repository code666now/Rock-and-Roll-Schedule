import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { ensureStandingAssignmentsSchema, normalizeStandingAssignmentRole } from '@/lib/standingAssignments'

function cleanDate(value: unknown) {
  if (value === '' || value === null || value === undefined) return null
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : undefined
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

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const id = Number(params.id)
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid recurring shift' }, { status: 400 })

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
  if (dayOfWeek === null) return NextResponse.json({ error: 'Choose a day of week' }, { status: 400 })
  if (!shiftStartTime || !shiftEndTime) return NextResponse.json({ error: 'Choose shift start and end times' }, { status: 400 })
  if (activeFrom === undefined || activeUntil === undefined) {
    return NextResponse.json({ error: 'Dates must use YYYY-MM-DD format' }, { status: 400 })
  }
  if (activeFrom && activeUntil && activeFrom > activeUntil) {
    return NextResponse.json({ error: 'End date must be after start date' }, { status: 400 })
  }

  await ensureStandingAssignmentsSchema()
  const [staff] = await query<{ id: number; role: string; status: string }>(
    'SELECT id, role, status FROM staff WHERE id=$1 AND venue_id=$2',
    [staffId, session.venueId]
  )
  if (!staff) return NextResponse.json({ error: 'Staff member not found' }, { status: 404 })
  if (staff.status !== 'active') return NextResponse.json({ error: 'Staff member is not active' }, { status: 400 })
  if (staff.role !== role) return NextResponse.json({ error: 'Staff member does not match that role' }, { status: 400 })

  const [rule] = await query(
    `UPDATE standing_assignments
        SET staff_id=$1, role=$2, day_of_week=$3, shift_start_time=$4::time, shift_end_time=$5::time,
            active_from=$6::date, active_until=$7::date
      WHERE id=$8 AND venue_id=$9
      RETURNING id, venue_id, staff_id, role, day_of_week, shift_start_time::text, shift_end_time::text,
                active_from::text, active_until::text, created_by, created_at`,
    [staffId, role, dayOfWeek, shiftStartTime, shiftEndTime, activeFrom, activeUntil, id, session.venueId]
  )
  if (!rule) return NextResponse.json({ error: 'Recurring shift not found' }, { status: 404 })
  return NextResponse.json(rule)
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const id = Number(params.id)
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid recurring shift' }, { status: 400 })

  await ensureStandingAssignmentsSchema()
  const deleted = await query(
    'DELETE FROM standing_assignments WHERE id=$1 AND venue_id=$2 RETURNING id',
    [id, session.venueId]
  )
  if (!deleted.length) return NextResponse.json({ error: 'Recurring shift not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
