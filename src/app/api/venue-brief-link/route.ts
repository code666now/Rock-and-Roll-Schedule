import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { getStaffSession } from '@/lib/staffInvite'
import { getPublicAppUrl } from '@/lib/appUrl'
import { ensureVenueBriefColumn } from '@/lib/venueBrief'

function token() {
  return crypto.randomBytes(24).toString('base64url')
}

function originFor(req: NextRequest) {
  return getPublicAppUrl(req)
}

export async function POST(req: NextRequest) {
  await ensureVenueBriefColumn()
  const session = await getSession(req)
  let venueId: number | null = session ? session.venueId : null

  if (venueId === null) {
    const staffSession = await getStaffSession(req)
    if (!staffSession) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    venueId = staffSession.venueId
  }

  const [venue] = await query<{ id: number; brief_token: string | null }>(
    'SELECT id, brief_token FROM venues WHERE id=$1',
    [venueId]
  )
  if (!venue) return NextResponse.json({ error: 'Venue not found' }, { status: 404 })

  let briefToken = venue.brief_token
  if (!briefToken) {
    const [updated] = await query<{ brief_token: string }>(
      'UPDATE venues SET brief_token=$1 WHERE id=$2 RETURNING brief_token',
      [token(), venueId]
    )
    briefToken = updated.brief_token
  }

  return NextResponse.json({
    token: briefToken,
    url: `${originFor(req)}/venue-brief/${briefToken}`,
  })
}
