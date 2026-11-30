import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { ensureGoogleEventChangesSchema } from '@/lib/googleChangeReviews'

function monthWindow(month: string | null) {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) return null
  return {
    start: `${month}-01`,
    end: new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1).toISOString().slice(0, 10),
  }
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureGoogleEventChangesSchema()
  const month = monthWindow(req.nextUrl.searchParams.get('month'))
  const params: unknown[] = [session.venueId]
  let monthFilter = ''
  if (month) {
    params.push(month.start, month.end)
    monthFilter = `AND COALESCE((google_snapshot->>'event_date'), e.date::text) >= $2
                   AND COALESCE((google_snapshot->>'event_date'), e.date::text) < $3`
  }

  const changes = await query(
    `SELECT
       c.id,
       c.event_id,
       c.google_calendar_id,
       c.google_event_id,
       c.change_type,
       c.summary,
       c.status,
       c.local_snapshot,
       c.google_snapshot,
       c.diffs,
       c.resolution,
       c.notified_count,
       c.detected_at,
       c.resolved_at,
       c.updated_at,
       e.name AS event_name,
       e.date::text AS event_date,
       e.time::text AS event_time,
       e.google_sync_status,
       COUNT(a.id)::int AS assigned_count
     FROM google_event_changes c
     LEFT JOIN events e ON e.id=c.event_id AND e.venue_id=c.venue_id
     LEFT JOIN assignments a ON a.event_id=c.event_id AND a.venue_id=c.venue_id AND a.staff_id IS NOT NULL
     WHERE c.venue_id=$1
       ${monthFilter}
     GROUP BY c.id, e.id
     ORDER BY
       CASE c.status WHEN 'pending' THEN 0 ELSE 1 END,
       COALESCE((c.google_snapshot->>'event_date'), e.date::text) ASC NULLS LAST,
       c.detected_at DESC
     LIMIT 250`,
    params
  )

  return NextResponse.json(changes)
}
