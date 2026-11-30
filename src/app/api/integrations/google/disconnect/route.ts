import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { getGoogleConnection } from '@/lib/googleCalendar'
import { decryptToken } from '@/lib/secureTokens'

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const connection = await getGoogleConnection(session.venueId)
  const accessToken = decryptToken(connection?.access_token_encrypted)
  if (accessToken) {
    fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(accessToken), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }).catch(() => {})
  }

  await query('DELETE FROM google_calendar_connections WHERE venue_id=$1', [session.venueId])
  await query(
    `UPDATE google_imported_events
     SET import_status='ignored', updated_at=NOW()
     WHERE venue_id=$1 AND import_status='pending'`,
    [session.venueId]
  )
  return NextResponse.json({ ok: true })
}
