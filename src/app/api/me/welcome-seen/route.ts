import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { ensureVenueWelcomeColumn } from '@/lib/venueWelcome'

export async function POST(req: NextRequest) {
  const session = await getSession(req)
  if (!session || session.isAdmin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureVenueWelcomeColumn()
    await query(
      'UPDATE venues SET welcome_seen_at = NOW() WHERE id = $1 AND welcome_seen_at IS NULL',
      [session.venueId]
    )
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 })
  }
}
