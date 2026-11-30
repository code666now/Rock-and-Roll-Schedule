import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import {
  applyStandingAssignmentRulesToUpcomingEvents,
  ensureStandingAssignmentsSchema,
} from '@/lib/standingAssignments'
import { logAssignmentActivity } from '@/lib/eventWorkspace'

function todayValue() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

// POST { until: 'YYYY-MM-DD' } pauses the rule until that date and removes
// matching upcoming assignments inside the break window.
// POST { resume: true } clears a future pause and refills upcoming events.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const id = Number(params.id)
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'Invalid recurring shift' }, { status: 400 })

  const body = await req.json().catch(() => ({}))
  await ensureStandingAssignmentsSchema()

  const [rule] = await query<{
    id: number
    staff_id: number
    role: 'bar_staff' | 'door_staff' | 'security'
    day_of_week: number
    active_from: string | null
    staff_name: string
  }>(
    `SELECT sa.id, sa.staff_id, sa.role, sa.day_of_week, sa.active_from::text, s.name AS staff_name
     FROM standing_assignments sa
     JOIN staff s ON s.id = sa.staff_id AND s.venue_id = sa.venue_id
     WHERE sa.id = $1 AND sa.venue_id = $2`,
    [id, session.venueId]
  )
  if (!rule) return NextResponse.json({ error: 'Recurring shift not found' }, { status: 404 })

  const today = todayValue()

  if (body.resume === true) {
    await query('UPDATE standing_assignments SET active_from = NULL WHERE id = $1 AND venue_id = $2', [id, session.venueId])
    const applied = await applyStandingAssignmentRulesToUpcomingEvents({
      venueId: session.venueId,
      staffId: rule.staff_id,
      role: rule.role,
      days: [rule.day_of_week],
    })
    return NextResponse.json({ ok: true, resumed: true, assigned: applied.assigned, skipped: applied.skipped })
  }

  const until = typeof body.until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.until.trim())
    ? body.until.trim()
    : null
  if (!until) return NextResponse.json({ error: 'Choose the date the break ends' }, { status: 400 })
  if (until <= today) return NextResponse.json({ error: 'The break end date must be in the future' }, { status: 400 })

  await query('UPDATE standing_assignments SET active_from = $1::date WHERE id = $2 AND venue_id = $3', [until, id, session.venueId])

  // Remove this staff member's matching assignments inside the break window.
  const removed = await query<{ assignment_id: number; event_id: number; event_name: string }>(
    `DELETE FROM assignments a
     USING events e
     WHERE a.event_id = e.id
       AND a.venue_id = $1
       AND a.staff_id = $2
       AND a.role = $3
       AND e.date::date >= $4::date
       AND e.date::date < $5::date
       AND EXTRACT(DOW FROM e.date::date) = $6
     RETURNING a.id AS assignment_id, e.id AS event_id, e.name AS event_name`,
    [session.venueId, rule.staff_id, rule.role, today, until, rule.day_of_week]
  )

  for (const row of removed) {
    await logAssignmentActivity({
      venueId: session.venueId,
      eventId: row.event_id,
      role: rule.role,
      activityType: 'assignment_removed',
      staffId: rule.staff_id,
      message: `${rule.staff_name} removed — recurring shift paused until ${until}.`,
      metadata: {
        assignment_id: row.assignment_id,
        standing_assignment_id: rule.id,
        assignment_source: 'standing_assignment_pause',
      },
    })
  }

  return NextResponse.json({ ok: true, paused_until: until, removed: removed.length })
}
