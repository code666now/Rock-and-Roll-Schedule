import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { assertEventAccess, logEventActivity } from '@/lib/eventWorkspace'
import type { EventAnnouncement } from '@/lib/types'

function clean(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeAudience(value: unknown) {
  const audience = clean(value)
  return ['internal', 'staff', 'all'].includes(audience) ? audience : 'internal'
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const eventId = Number(params.id)
  if (!Number.isInteger(eventId)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })

  const allowed = await assertEventAccess(eventId, session.venueId)
  if (!allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const announcements = await query<EventAnnouncement>(
    `SELECT *
     FROM event_announcements
     WHERE event_id=$1 AND venue_id=$2
     ORDER BY created_at DESC`,
    [eventId, session.venueId]
  )

  return NextResponse.json(announcements)
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const eventId = Number(params.id)
  if (!Number.isInteger(eventId)) return NextResponse.json({ error: 'Invalid event' }, { status: 400 })

  const allowed = await assertEventAccess(eventId, session.venueId)
  if (!allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = await req.json()
  const title = clean(body.title)
  const announcementBody = clean(body.body)
  const audience = normalizeAudience(body.audience)
  if (!announcementBody) return NextResponse.json({ error: 'Announcement is required' }, { status: 400 })

  const [announcement] = await query<EventAnnouncement>(
    `INSERT INTO event_announcements (venue_id, event_id, author_type, title, body, audience)
     VALUES ($1, $2, 'admin', $3, $4, $5)
     RETURNING *`,
    [session.venueId, eventId, title || null, announcementBody, audience]
  )

  await logEventActivity({
    venueId: session.venueId,
    eventId,
    activityType: 'announcement_posted',
    message: title ? `Announcement posted: ${title}` : 'Announcement posted',
    metadata: { announcement_id: announcement.id, audience },
  })

  return NextResponse.json(announcement, { status: 201 })
}
