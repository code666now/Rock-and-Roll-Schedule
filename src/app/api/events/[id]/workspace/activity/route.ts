import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { assertEventAccess } from '@/lib/eventWorkspace'
import type { EventActivity } from '@/lib/types'

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const eventId = Number(params.id)
  if (!Number.isInteger(eventId)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })

  const allowed = await assertEventAccess(eventId, session.venueId)
  if (!allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const activity = await query<EventActivity>(
    `SELECT *
     FROM event_activity
     WHERE event_id=$1 AND venue_id=$2
     ORDER BY created_at DESC
     LIMIT 50`,
    [eventId, session.venueId]
  )

  return NextResponse.json(activity)
}
