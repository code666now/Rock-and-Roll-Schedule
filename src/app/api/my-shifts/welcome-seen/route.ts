import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getStaffSession } from '@/lib/staffInvite'
import { ensureStaffWelcomeColumn } from '@/lib/staffWelcome'

export async function POST(req: NextRequest) {
  const session = await getStaffSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    await ensureStaffWelcomeColumn()
    await query(
      'UPDATE staff SET welcome_seen_at = NOW() WHERE id = $1 AND venue_id = $2 AND welcome_seen_at IS NULL',
      [session.staffId, session.venueId]
    )
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error(e)
    return NextResponse.json({ error: 'Failed to save' }, { status: 500 })
  }
}
