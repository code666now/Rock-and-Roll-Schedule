import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { applyStandingAssignmentsForEvent, ensureStandingAssignmentsSchema } from '@/lib/standingAssignments'

// Applies every recurring shift to every event in the given month.
// Idempotent: existing assignments are never duplicated or replaced.
export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({}))
  const month = typeof body.month === 'string' && /^\d{4}-\d{2}$/.test(body.month) ? body.month : null
  if (!month) return NextResponse.json({ error: 'Choose a month' }, { status: 400 })

  try {
    await ensureStandingAssignmentsSchema()
    const [year, monthNumber] = month.split('-').map(Number)
    const start = `${month}-01`
    const endDate = new Date(year, monthNumber, 1)
    const end = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-01`

    const events = await query<{
      id: number
      date: string
      staffing_roles: string[] | null
      default_shift_roles: string[]
    }>(
      `SELECT e.id, e.date::text, e.staffing_roles, v.default_shift_roles
       FROM events e
       JOIN venues v ON v.id = e.venue_id
       WHERE e.venue_id = $1
         AND e.date >= $2::date
         AND e.date < $3::date
         AND e.date >= CURRENT_DATE
         AND COALESCE(e.hidden_from_staffing, false) = false
         AND COALESCE(e.google_sync_status, 'current') <> 'google_cancelled'
       ORDER BY e.date ASC`,
      [session.venueId, start, end]
    )

    let assigned = 0
    let skipped = 0
    for (const event of events) {
      const result = await applyStandingAssignmentsForEvent({
        venueId: session.venueId,
        eventId: event.id,
        eventDate: event.date,
        staffingRoles: event.staffing_roles ?? event.default_shift_roles ?? [],
      })
      assigned += result.assigned
      skipped += result.skipped
    }

    return NextResponse.json({ ok: true, assigned, skipped, events_checked: events.length })
  } catch (e) {
    console.error('Apply recurring shifts for month failed:', e)
    return NextResponse.json({ error: 'Could not apply recurring shifts' }, { status: 500 })
  }
}
