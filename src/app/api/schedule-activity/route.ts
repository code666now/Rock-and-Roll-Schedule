import { NextRequest, NextResponse } from 'next/server'
import { getSession } from '@/lib/auth'
import { query } from '@/lib/db'
import { ensureEventWorkspaceSchema } from '@/lib/eventWorkspace'

type ScheduleActivityRow = {
  id: number
  activity_type: string
  message: string
  created_at: string
}

export async function GET(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  await ensureEventWorkspaceSchema()
  const rows = await query<ScheduleActivityRow>(
    `SELECT id, activity_type,
            regexp_replace(message, '^System:\\s*', '') AS message,
            created_at::text
     FROM event_activity
     WHERE venue_id=$1
       AND activity_type = ANY($2::text[])
       AND NOT (
         activity_type='assignment_added'
         AND metadata->>'assignment_source'='standing_assignment'
       )
     ORDER BY created_at DESC
     LIMIT 12`,
    [
      session.venueId,
      [
        'standing_assignment_bulk_applied',
        'assignment_added',
        'assignment_changed',
        'assignment_removed',
        'shift_claimed',
        'coverage_resolved',
      ],
    ]
  )

  return NextResponse.json(rows, { headers: { 'Cache-Control': 'no-store' } })
}
