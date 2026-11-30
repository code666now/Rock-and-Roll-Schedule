import { NextRequest, NextResponse } from 'next/server'
import { query } from '@/lib/db'
import { getSession } from '@/lib/auth'
import { ensureGoogleEventChangesSchema } from '@/lib/googleChangeReviews'

export async function PATCH(req: NextRequest) {
  const session = await getSession(req)
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => ({})) as { import_mode?: string }
  const importMode = body.import_mode === 'quick' ? 'quick' : body.import_mode === 'review' ? 'review' : null
  if (!importMode) return NextResponse.json({ error: 'Choose an import mode.' }, { status: 400 })

  await ensureGoogleEventChangesSchema()
  const result = await query<{ id: number }>(
    `UPDATE google_calendar_connections
     SET import_mode=$1, updated_at=NOW()
     WHERE venue_id=$2
     RETURNING id`,
    [importMode, session.venueId]
  )
  if (!result.length) {
    return NextResponse.json({ error: 'Connect Google Calendar first.' }, { status: 400 })
  }

  return NextResponse.json({ ok: true, import_mode: importMode })
}
