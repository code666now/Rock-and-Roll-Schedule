import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { googleOAuthConfigured } from '@/lib/googleCalendar'
import { ensureGoogleEventChangesSchema } from '@/lib/googleChangeReviews'

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureGoogleEventChangesSchema()
  const [connection] = await query<{
    google_account_email: string | null
    selected_calendar_id: string | null
    selected_calendar_summary: string | null
    token_expires_at: string | null
    last_synced_at: string | null
    last_change_checked_at: string | null
    last_change_check_status: string | null
    last_change_check_message: string | null
    pending_change_count: number
    import_mode: string | null
  }>(
    `SELECT
       c.google_account_email,
       c.selected_calendar_id,
       c.selected_calendar_summary,
       c.token_expires_at,
       c.last_change_checked_at::text,
       c.last_change_check_status,
       c.last_change_check_message,
       c.import_mode,
       (
         SELECT MAX(g.updated_at)::text
         FROM google_imported_events g
         WHERE g.venue_id=$1
       ) AS last_synced_at,
       (
         SELECT COUNT(*)::int
         FROM google_event_changes gc
         WHERE gc.venue_id=$1
           AND gc.status='pending'
       ) AS pending_change_count
     FROM google_calendar_connections c
     WHERE c.venue_id=$1`,
    [session.venueId]
  )
  const [venue] = await query<{ event_source: string | null }>(
    'SELECT event_source FROM venues WHERE id=$1',
    [session.venueId]
  )
  const syncedMonths = connection?.selected_calendar_id
    ? await query<{ month_value: string; synced_at: string }>(
      `SELECT month_value, synced_at::text
       FROM google_synced_months
       WHERE venue_id=$1 AND google_calendar_id=$2
       ORDER BY month_value DESC`,
      [session.venueId, connection.selected_calendar_id]
    )
    : []

  return NextResponse.json({
    enabled: true,
    plan: 'FULL_PRODUCT',
    configured: googleOAuthConfigured(),
    connected: Boolean(connection),
    connection: connection || null,
    event_source: venue?.event_source || null,
    synced_months: syncedMonths,
  })
}
