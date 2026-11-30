import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { classifyGoogleEvent } from '@/lib/googleCalendar'

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [connection] = await query<{ selected_calendar_id: string | null }>(
    'SELECT selected_calendar_id FROM google_calendar_connections WHERE venue_id=$1',
    [session.venueId]
  )

  if (!connection?.selected_calendar_id) {
    return NextResponse.json([])
  }

  const events = await query<{
    id: number
    google_calendar_id: string
    google_event_id: string
    title: string
    description: string | null
    location: string | null
    google_status: string | null
    start_at: string | null
    end_at: string | null
    all_day: boolean
    import_status: string
    rrs_event_id: number | null
    updated_at: string
  }>(
    `SELECT id, google_calendar_id, google_event_id, title, description, location,
            google_status, start_at, end_at, all_day, import_status, rrs_event_id, updated_at
     FROM google_imported_events
     WHERE venue_id=$1
       AND google_calendar_id=$2
     ORDER BY start_at ASC NULLS LAST, title ASC
     LIMIT 250`,
    [session.venueId, connection.selected_calendar_id]
  )
  return NextResponse.json(events.map(event => ({
    ...event,
    classification: classifyGoogleEvent(event),
  })))
}

export async function DELETE(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const deleted = await query<{ id: number }>(
    `DELETE FROM google_imported_events
     WHERE venue_id=$1
       AND import_status <> 'imported'
       AND rrs_event_id IS NULL
     RETURNING id`,
    [session.venueId]
  )

  return NextResponse.json({ ok: true, deleted: deleted.length })
}
