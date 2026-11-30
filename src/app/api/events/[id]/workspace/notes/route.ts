import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { assertEventAccess, logEventActivity } from '@/lib/eventWorkspace'
import type { EventNote } from '@/lib/types'

function clean(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const eventId = Number(params.id)
  if (!Number.isInteger(eventId)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })

  const allowed = await assertEventAccess(eventId, session.venueId)
  if (!allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const notes = await query<EventNote>(
    `SELECT *
     FROM event_notes
     WHERE event_id=$1 AND venue_id=$2
     ORDER BY created_at DESC`,
    [eventId, session.venueId]
  )

  return NextResponse.json(notes)
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const eventId = Number(params.id)
  if (!Number.isInteger(eventId)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })

  const allowed = await assertEventAccess(eventId, session.venueId)
  if (!allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = await req.json()
  const noteBody = clean(body.body)
  const visibility = clean(body.visibility) === 'internal' ? 'internal' : 'shared'
  if (!noteBody) return NextResponse.json({ error: 'Note is required' }, { status: 400 })

  const [note] = await query<EventNote>(
    `INSERT INTO event_notes (venue_id, event_id, author_type, body, visibility)
     VALUES ($1, $2, 'admin', $3, $4)
     RETURNING *`,
    [session.venueId, eventId, noteBody, visibility]
  )

  await logEventActivity({
    venueId: session.venueId,
    eventId,
    activityType: 'note_added',
    message: 'Shared event note added',
    metadata: { note_id: note.id, visibility },
  })

  return NextResponse.json(note, { status: 201 })
}
