import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { getStaffSession } from '@/lib/staffInvite'
import { getPublicAppUrl } from '@/lib/appUrl'

function token() {
  return crypto.randomBytes(24).toString('base64url')
}

function originFor(req: NextRequest) {
  return getPublicAppUrl(req)
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSession(req)
  let venueId: number | null = session ? session.venueId : null

  if (venueId === null) {
    const staffSession = await getStaffSession(req)
    if (!staffSession) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const [assignment] = await query<{ id: number }>(
      'SELECT id FROM assignments WHERE event_id=$1 AND staff_id=$2 AND venue_id=$3 LIMIT 1',
      [params.id, staffSession.staffId, staffSession.venueId]
    )
    if (!assignment) {
      return NextResponse.json({ error: 'Not assigned to this event' }, { status: 403 })
    }
    venueId = staffSession.venueId
  }

  const [event] = await query<{ id: number; brief_token: string | null }>(
    `SELECT e.id, e.brief_token
     FROM events e
     WHERE e.id=$1 AND e.venue_id=$2`,
    [params.id, venueId]
  )
  if (!event) return NextResponse.json({ error: 'Event not found' }, { status: 404 })

  let briefToken = event.brief_token
  if (!briefToken) {
    const [updated] = await query<{ brief_token: string }>(
      'UPDATE events SET brief_token=$1 WHERE id=$2 AND venue_id=$3 RETURNING brief_token',
      [token(), params.id, venueId]
    )
    briefToken = updated.brief_token
  }

  return NextResponse.json({
    token: briefToken,
    url: `${originFor(req)}/brief/${briefToken}`,
  })
}
