import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { getActiveRoles } from '@/lib/roleConfig'
import { filterActiveRoles } from '@/lib/roles'
import { ensureAssignmentSubRoleSchema } from '@/lib/assignmentSchema'
import { eventRoleLabel, logAssignmentActivity } from '@/lib/eventWorkspace'

function shiftDate(dateStr: string, days: number) {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

// Copies last week's assignments onto this week's matching open slots
// (same weekday + same role). Never replaces or duplicates existing assignments.
export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const weekStart = typeof body.week_start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.week_start)
    ? body.week_start
    : null
  if (!weekStart) return NextResponse.json({ error: 'Choose a week' }, { status: 400 })

  try {
    await ensureAssignmentSubRoleSchema()
    const activeRoles = await getActiveRoles(session.venueId)
    const weekEnd = shiftDate(weekStart, 7)
    const prevStart = shiftDate(weekStart, -7)

    const prevAssignments = await query<{
      staff_id: number
      staff_name: string
      staff_status: string
      sub_role: string | null
      role: string
      dow: number
    }>(
      `SELECT a.staff_id, a.role, a.sub_role, s.name AS staff_name, COALESCE(s.status, 'active') AS staff_status,
              EXTRACT(DOW FROM e.date::date)::int AS dow
       FROM assignments a
       JOIN events e ON e.id = a.event_id
       JOIN staff s ON s.id = a.staff_id
       WHERE a.venue_id = $1
         AND e.date::date >= $2::date
         AND e.date::date < $3::date`,
      [session.venueId, prevStart, weekStart]
    )
    const byDowRole = new Map<string, typeof prevAssignments>()
    for (const item of prevAssignments) {
      if (item.staff_status !== 'active') continue
      const key = `${item.dow}:${item.role}`
      const list = byDowRole.get(key) || []
      list.push(item)
      byDowRole.set(key, list)
    }

    const targetEvents = await query<{
      id: number
      name: string
      date: string
      staffing_roles: string[] | null
      default_shift_roles: string[]
      dow: number
    }>(
      `SELECT e.id, e.name, e.date::text, e.staffing_roles, v.default_shift_roles,
              EXTRACT(DOW FROM e.date::date)::int AS dow
       FROM events e
       JOIN venues v ON v.id = e.venue_id
       WHERE e.venue_id = $1
         AND e.date::date >= $2::date
         AND e.date::date < $3::date
         AND COALESCE(e.hidden_from_staffing, false) = false
         AND COALESCE(e.google_sync_status, 'current') <> 'google_cancelled'
       ORDER BY e.date ASC`,
      [session.venueId, weekStart, weekEnd]
    )

    let copied = 0
    for (const event of targetEvents) {
      const roles = filterActiveRoles(event.staffing_roles ?? event.default_shift_roles ?? [], activeRoles)
      for (const role of roles) {
        const sources = byDowRole.get(`${event.dow}:${role}`) || []
        if (!sources.length) continue
        if (role !== 'bar_staff') {
          const [existing] = await query<{ id: number }>(
            'SELECT id FROM assignments WHERE event_id=$1 AND venue_id=$2 AND role=$3 LIMIT 1',
            [event.id, session.venueId, role]
          )
          if (existing) continue
        }
        for (const source of sources) {
          const [declined] = await query<{ id: number }>(
            `SELECT id FROM shift_requests
             WHERE venue_id=$1 AND shift_id=$2 AND staff_id=$3 AND role=$4 AND status='declined' LIMIT 1`,
            [session.venueId, event.id, source.staff_id, role]
          )
          if (declined) continue
          const [inserted] = await query<{ id: number }>(
            `INSERT INTO assignments (event_id, staff_id, venue_id, role, sub_role, notification_sent, reminder_sent_at)
             VALUES ($1, $2, $3, $4, $5, false, NULL)
             ON CONFLICT DO NOTHING
             RETURNING id`,
            [event.id, source.staff_id, session.venueId, role, role === 'bar_staff' ? source.sub_role : null]
          )
          if (!inserted) continue
          copied += 1
          await logAssignmentActivity({
            venueId: session.venueId,
            eventId: event.id,
            role,
            activityType: 'assignment_added',
            staffId: source.staff_id,
            message: `${source.staff_name} assigned as ${eventRoleLabel(role)} — copied from last week.`,
            metadata: { assignment_id: inserted.id, assignment_source: 'copy_last_week' },
          })
          if (role !== 'bar_staff') break
        }
      }
    }

    return NextResponse.json({ ok: true, copied, events_checked: targetEvents.length })
  } catch (e) {
    console.error('Copy last week failed:', e)
    return NextResponse.json({ error: 'Could not copy last week' }, { status: 500 })
  }
}
