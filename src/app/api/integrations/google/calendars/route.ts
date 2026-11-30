import { NextRequest, NextResponse } from 'next/server'
import { pool, query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { googleApi, GoogleCalendarListItem } from '@/lib/googleCalendar'
import { ensureGoogleEventChangesSchema } from '@/lib/googleChangeReviews'

type CalendarListResponse = {
  items?: GoogleCalendarListItem[]
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  try {
    const data = await googleApi<CalendarListResponse>(
      session.venueId,
      'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader'
    )
    const [connection] = await query<{ selected_calendar_id: string | null }>(
      'SELECT selected_calendar_id FROM google_calendar_connections WHERE venue_id=$1',
      [session.venueId]
    )
    return NextResponse.json({
      calendars: data.items || [],
      selected_calendar_id: connection?.selected_calendar_id || null,
    })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Failed to load calendars' }, { status: 400 })
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { calendar_id, calendar_summary } = await req.json()
  if (!calendar_id) return NextResponse.json({ error: 'Select a calendar' }, { status: 400 })

  const data = await googleApi<CalendarListResponse>(
    session.venueId,
    'https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader'
  )
  const selectedCalendar = (data.items || []).find(calendar => calendar.id === calendar_id)
  if (!selectedCalendar) {
    return NextResponse.json({
      error: 'Google could not find that calendar. Choose your venue calendar again.',
    }, { status: 400 })
  }

  await ensureGoogleEventChangesSchema()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const [previousConnection] = (await client.query<{ selected_calendar_id: string | null }>(
      'SELECT selected_calendar_id FROM google_calendar_connections WHERE venue_id=$1 FOR UPDATE',
      [session.venueId]
    )).rows
    const calendarChanged = Boolean(previousConnection?.selected_calendar_id && previousConnection.selected_calendar_id !== selectedCalendar.id)

    let removedEvents = 0
    let keptAssignedEvents = 0
    let clearedImportedRows = 0
    let clearedChangeRows = 0
    let clearedSyncedMonths = 0

    if (calendarChanged) {
      const removed = await client.query<{ id: number }>(
        `WITH stale_events AS (
           SELECT e.id
           FROM events e
           WHERE e.venue_id=$1
             AND e.source='google_calendar'
             AND e.google_calendar_id IS NOT NULL
             AND e.google_calendar_id <> $2
             AND NOT EXISTS (
               SELECT 1 FROM assignments a
               WHERE a.venue_id=$1 AND a.event_id=e.id
             )
         )
         DELETE FROM events e
         USING stale_events s
         WHERE e.id=s.id
         RETURNING e.id`,
        [session.venueId, selectedCalendar.id]
      )
      removedEvents = removed.rowCount || 0

      const kept = await client.query<{ id: number }>(
        `UPDATE events e
         SET source='manual',
             google_calendar_id=NULL,
             google_event_id=NULL,
             google_event_etag=NULL,
             google_sync_status='current',
             google_sync_status_updated_at=NOW()
         WHERE e.venue_id=$1
           AND e.source='google_calendar'
           AND e.google_calendar_id IS NOT NULL
           AND e.google_calendar_id <> $2
           AND EXISTS (
             SELECT 1 FROM assignments a
             WHERE a.venue_id=$1 AND a.event_id=e.id
           )
         RETURNING e.id`,
        [session.venueId, selectedCalendar.id]
      )
      keptAssignedEvents = kept.rowCount || 0

      const imported = await client.query<{ id: number }>(
        `DELETE FROM google_imported_events
         WHERE venue_id=$1
           AND google_calendar_id <> $2
         RETURNING id`,
        [session.venueId, selectedCalendar.id]
      )
      clearedImportedRows = imported.rowCount || 0

      const changes = await client.query<{ id: number }>(
        `DELETE FROM google_event_changes
         WHERE venue_id=$1
           AND google_calendar_id <> $2
         RETURNING id`,
        [session.venueId, selectedCalendar.id]
      )
      clearedChangeRows = changes.rowCount || 0

      const syncedMonths = await client.query<{ month_value: string }>(
        `DELETE FROM google_synced_months
         WHERE venue_id=$1
           AND google_calendar_id <> $2
         RETURNING month_value`,
        [session.venueId, selectedCalendar.id]
      )
      clearedSyncedMonths = syncedMonths.rowCount || 0
    } else {
      const pendingRows = await client.query<{ id: number }>(
        `DELETE FROM google_imported_events
         WHERE venue_id=$1
           AND google_calendar_id <> $2
           AND import_status <> 'imported'
           AND rrs_event_id IS NULL
         RETURNING id`,
        [session.venueId, selectedCalendar.id]
      )
      clearedImportedRows = pendingRows.rowCount || 0
    }

    await client.query(
      `UPDATE google_calendar_connections
       SET selected_calendar_id=$1, selected_calendar_summary=$2, updated_at=NOW()
       WHERE venue_id=$3`,
      [selectedCalendar.id, selectedCalendar.summary || calendar_summary || selectedCalendar.id, session.venueId]
    )
    await client.query('COMMIT')
    return NextResponse.json({
      ok: true,
      selected_calendar_id: selectedCalendar.id,
      calendar_changed: calendarChanged,
      cleanup: {
        removed_events: removedEvents,
        kept_assigned_events: keptAssignedEvents,
        cleared_imported_rows: clearedImportedRows,
        cleared_change_rows: clearedChangeRows,
        cleared_synced_months: clearedSyncedMonths,
      },
    })
  } catch (error) {
    await client.query('ROLLBACK')
    console.error('Google calendar selection cleanup failed:', error)
    return NextResponse.json({ error: 'Could not switch Google calendar cleanly' }, { status: 500 })
  } finally {
    client.release()
  }
}
